import { useState, useEffect } from 'react'
import { Sparkles } from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import type { User } from './domain'

function DemoScore() {
  const reduced = useReducedMotion()
  const [score, setScore] = useState(reduced ? 87 : 0)
  useEffect(() => {
    if (reduced) {
      setScore(87)
      return
    }
    let frame: number
    const start = performance.now()
    function tick(time: number) {
      const progress = Math.max(0, Math.min(1, (time - start) / 760))
      setScore(Math.round(87 * (1 - (1 - progress) ** 3)))
      if (progress < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [reduced])
  return (
    <div
      className="score"
      title="Illustrative score only. Live scoring is not connected."
      aria-label="Demo health score 87%, healthy"
    >
      <div className="dial">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <defs>
            <linearGradient id="score-ink" x2="1" y2="1">
              <stop stopColor="var(--accent)" />
              <stop offset="1" stopColor="var(--approved)" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="43" stroke="var(--border)" />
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
        </svg>
        {score}%
      </div>
      <div>
        Health score<b>Healthy</b>
      </div>
    </div>
  )
}
export function Brief({ user, now }: { user: User; now: number }) {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Qatar',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(now),
  )
  const first = user.demo ? 'Safwan' : user.name.trim().split(/\s+/)[0]
  return (
    <section className="daily" aria-label="Daily brief">
      <div>
        <h2>
          <Sparkles size={20} />
          <span>
            Good {hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'},{' '}
            <em>{first}.</em>
          </span>
          {!user.demo && <small>Demo</small>}
        </h2>
        <p>
          You have <strong>38 outstanding actions</strong> across{' '}
          <strong>24 active projects</strong>.{' '}
          <strong className="ready">5 projects</strong> are ready for sign-off.
          Follow up with Quality on{' '}
          <strong className="late">3 overdue approvals</strong>.
        </p>
      </div>
      <DemoScore />
    </section>
  )
}
