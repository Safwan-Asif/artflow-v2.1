import { useState, useEffect } from 'react'
import { Sparkles } from 'lucide-react'
import type { User, Project } from './domain'
import { briefFacts, count, priorities } from './briefData'

function HealthScore({ score }: { score: number | null }) {
  const label =
    score === null
      ? 'No outstanding actions'
      : score + '% of open actions are within deadline'
  return (
    <div className="score" title={label} aria-label={label}>
      <div className="dial">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <defs>
            <linearGradient id="score-ink" x2="1" y2="1">
              <stop stopColor="var(--accent)" />
              <stop offset="1" stopColor="var(--approved)" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="43" stroke="var(--border)" />
          {!!score && (
            <>
              <circle
                cx="50"
                cy="50"
                r="43"
                transform="rotate(-90 50 50)"
                stroke="url(#score-ink)"
                strokeLinecap="round"
                pathLength="100"
                strokeDasharray={score + ' 100'}
              />
              <circle
                cx="50"
                cy="7"
                r="3"
                fill="white"
                stroke="none"
                transform={'rotate(' + score * 3.6 + ' 50 50)'}
              />
            </>
          )}
        </svg>
        {score === null ? '—' : score + '%'}
      </div>
      <div>
        Health score<b>{score === null ? 'No actions' : 'On time'}</b>
      </div>
    </div>
  )
}
export function Brief({
  user,
  now,
  projects,
  headers,
}: {
  user: User
  now: number
  projects: Project[]
  headers: () => Record<string, string>
}) {
  const facts = briefFacts(projects, now)
  const options = priorities(facts)
  const snapshot = JSON.stringify(facts)
  const eligible = user.role === 'Admin' && !user.demo && facts.pending > 0
  const slot = Math.floor(now / 300000)
  const [response, setResponse] = useState<{
    snapshot: string
    focus: number
    question: string
  } | null>(null)
  useEffect(() => {
    if (!eligible) return
    const controller = new AbortController()
    fetch('/api/daily-brief', { headers: headers(), signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (controller.signal.aborted) return
        const advice = data?.advice
        setResponse(
          advice && JSON.stringify(data.facts) === snapshot
            ? { ...advice, snapshot }
            : null,
        )
      })
      .catch(() => {
        if (!controller.signal.aborted) setResponse(null)
      })
    return () => controller.abort()
  }, [eligible, headers, snapshot, slot])
  const advice =
    eligible && response?.snapshot === snapshot && options[response.focus]
      ? response
      : null
  const priority = options[advice?.focus ?? 0]
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Qatar',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(now),
  )
  const first = user.demo
    ? user.role
    : user.name.trim().split(/\s+/)[0] || user.role
  return (
    <section className="daily" aria-label="Daily brief">
      <div>
        <h2>
          <Sparkles size={20} />
          <span>
            Good {hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'},{' '}
            <em>{first}.</em>
          </span>
          {user.demo || user.role === 'Guest' ? (
            <small>Demo</small>
          ) : (
            advice && <small>DeepSeek</small>
          )}
        </h2>
        <p>
          {!projects.length ? (
            'No workflows recorded yet. The approval flow will appear when Marketing starts the first project.'
          ) : !facts.projects ? (
            'No active projects. Closed and paused projects are excluded from the health score.'
          ) : (
            <>
              <strong>{count(facts.projects, 'active project')}</strong> ·{' '}
              <strong>{count(facts.pending, 'open action')}</strong> ·{' '}
              <strong className={facts.overdue ? 'late' : 'ready'}>
                {facts.overdue} overdue
              </strong>
              {priority && (
                <>
                  . {priority.fact} {advice?.question ?? priority.next}
                </>
              )}
            </>
          )}
        </p>
      </div>
      <HealthScore score={facts.health} />
    </section>
  )
}
