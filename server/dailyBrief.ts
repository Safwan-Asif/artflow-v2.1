import { briefFacts, priorities } from '../src/briefData.ts'
import type { Project } from '../src/domain.ts'

type Advice = { focus: number; question: string }
async function analyze(
  facts: ReturnType<typeof briefFacts>,
  key: string,
  model: string,
  send: typeof fetch,
): Promise<Advice | null> {
  const choices = priorities(facts).map(({ fact }, focus) => ({ focus, fact }))
  try {
    const res = await send('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 200,
        ...(model.startsWith('deepseek-v4')
          ? { thinking: { type: 'disabled' } }
          : {}),
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You advise an executive overseeing packaging artwork approvals. Analyze the supplied portfolio totals and queues. dueSoon means the next 24 hours. Pick the highest-impact focus from choices, considering overdue concentration, age and rework. Return JSON only with focus (the supplied integer index) and question (one concise follow-up question in English for the executive to ask Marketing about that focus). Ask about a recovery time, blocker or handoff. Use 90 characters or fewer. No numbers, names, unsupported assumptions, links or formatting. Do not repeat the selected fact.',
          },
          { role: 'user', content: JSON.stringify({ facts, choices }) },
        ],
      }),
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return null
    const result = await res.json()
    const { focus, question } = JSON.parse(result.choices[0].message.content)
    if (
      !Number.isInteger(focus) ||
      !choices[focus] ||
      typeof question !== 'string' ||
      !/^[A-Za-z][A-Za-z ,’'\-]{8,88}\?$/.test(question.trim())
    )
      return null
    return { focus, question: question.trim() }
  } catch {
    return null
  }
}

// One portfolio per app instance. Share concurrent requests and retry transient failures later.
export function createDailyBrief(send: typeof fetch = fetch) {
  let cache:
    { id: string; until: number; advice: Promise<Advice | null> } | undefined
  return async (projects: Project[], now: number) => {
    const facts = briefFacts(projects, now)
    const key = process.env.DEEPSEEK_API_KEY?.trim()
    const model = process.env.DEEPSEEK_BRIEF_MODEL?.trim() || 'deepseek-chat'
    if (!key || !facts.pending) return { facts, advice: null }
    const id = JSON.stringify([model, facts])
    if (!cache || cache.id !== id || cache.until <= now) {
      const entry = {
        id,
        until: now + 86400000,
        advice: analyze(facts, key, model, send),
      }
      cache = entry
      entry.advice.then((advice) => {
        if (!advice) entry.until = now + 300000
      })
    }
    return { facts, advice: await cache.advice }
  }
}
