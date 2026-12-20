import { day, departments, stage, type Project } from './domain.ts'
import { categoryScope, dateInput, urgency } from './metrics.ts'

export function briefFacts(projects: Project[], now: number) {
  const { active, all } = categoryScope(projects)
  const late = all.filter((a) => urgency(a, now) === 'Overdue')
  const queues = departments
    .map((owner) => {
      const tasks = all.filter((a) => a.gate.owner === owner)
      return {
        owner,
        pending: tasks.length,
        overdue: tasks.filter((a) => a.gate.due < now).length,
        dueSoon: tasks.filter((a) => urgency(a, now) === 'Due soon').length,
      }
    })
    .filter((q) => q.pending)
  return {
    date: dateInput(now).slice(0, 10),
    projects: active.length,
    pending: all.length,
    overdue: late.length,
    dueSoon: all.filter((a) => urgency(a, now) === 'Due soon').length,
    oldestLateDays: late.reduce(
      (n, a) => Math.max(n, Math.floor((now - a.gate.due) / day)),
      0,
    ),
    signoff: active.filter((p) => stage(p) === 'Sign-off' && !p.signed).length,
    rework: active.filter((p) => stage(p) === 'Rework').length,
    health: all.length
      ? Math.floor((100 * (all.length - late.length)) / all.length)
      : null,
    queues,
  }
}
export type BriefFacts = ReturnType<typeof briefFacts>
export function count(n: number, noun: string) {
  return n + ' ' + noun + (n === 1 ? '' : 's')
}

export function priorities(f: BriefFacts) {
  const options: { fact: string; next: string }[] = []
  for (const q of f.queues
    .filter((q) => q.overdue)
    .sort((a, b) => b.overdue - a.overdue)) {
    options.push({
      fact: q.owner + ' has ' + count(q.overdue, 'overdue action') + '.',
      next: 'Ask for a recovery date for the oldest item.',
    })
  }
  if (f.rework)
    options.push({
      fact:
        count(f.rework, 'project') +
        (f.rework === 1 ? ' needs' : ' need') +
        ' rework.',
      next: 'Check who owns the revisions.',
    })
  if (f.dueSoon)
    options.push({
      fact:
        count(f.dueSoon, 'action') +
        (f.dueSoon === 1 ? ' is' : ' are') +
        ' due in the next 24 hours.',
      next: 'Confirm reviewers can meet the deadlines.',
    })
  if (f.signoff)
    options.push({
      fact:
        count(f.signoff, 'project') +
        (f.signoff === 1 ? ' awaits' : ' await') +
        ' sign-off.',
      next: 'Confirm the final review schedule.',
    })
  if (!options.length && f.pending)
    options.push({
      fact: 'No actions are due in the next 24 hours.',
      next: 'Review upcoming handoffs.',
    })
  return options
}
