import { useId, useState, type CSSProperties } from 'react'
import {
  Send,
  Pencil,
  ShieldCheck,
  Settings,
  Package,
  CircleCheck,
  Network,
  Megaphone,
  Truck,
} from 'lucide-react'
import {
  pipelineMetric,
  pipelineModes,
  type PipelineMode,
  type Row,
} from './analytics.ts'
import { Panel, type Pick } from './AnalyticsCharts'
import './glassPipeline.css'

const tiles = [
  ['Initiated', Send, '#399aff'],
  ['Design', Pencil, '#24d8ff'],
  ['Quality', ShieldCheck, '#9171ff'],
  ['Arabic', null, '#d069ff'],
  ['Production', Settings, '#ffb638'],
  ['Procurement', Package, '#16e2cc'],
  ['Marketing', Megaphone, '#fb77bb'],
  ['Supplier', Truck, '#82dcff'],
  ['Final Sign-off', CircleCheck, '#2aff98'],
] as const
const captions = {
  Workload:
    'Workflows started · Pending actions by department · Signed workflows',
  Overdue: 'Overdue workflows · Late actions by department · Late sign-offs',
  'Avg. Time': 'Open workflow age · Completed review time · Time to sign-off',
  Rework:
    'Workflows with rejections · Rejections by department · Signed after rework',
}

// A single decorative wave, independent of the number of pending actions.
function Wave() {
  const id = useId()
  return (
    <svg
      className="gp-wave"
      viewBox="0 0 800 150"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id}>
          {[
            '#398fff',
            '#24ecff',
            '#9466ff',
            '#df62ff',
            '#ffb74c',
            '#28eac2',
            '#00ff98',
          ].map((color, i) => (
            <stop key={color} offset={i / 6} stopColor={color} />
          ))}
        </linearGradient>
      </defs>
      <g fill="none" stroke={'url(#' + id + ')'}>
        {Array.from({ length: 30 }, (_, i) => (
          <path
            key={i}
            opacity={i % 7 === 0 ? 0.8 : 0.32}
            d={`M-10 ${94 + i} C85 ${94 - i * 3} 100 ${-55 + i * 5} 210 ${61 + i}
        S340 ${125 - i * 4} 410 ${62 - i}
        S530 ${120 + i * 2} 615 ${76 + i} S720 ${-40 + i * 5} 820 ${68 - i}`}
          />
        ))}
      </g>
    </svg>
  )
}

export function GlassPipeline({
  rows,
  now,
  show,
  chosen,
}: {
  rows: Row[]
  now: number
  show: Pick
  chosen?: string
}) {
  const [mode, setMode] = useState<PipelineMode>('Workload')
  const visible = tiles.filter(
    ([name]) =>
      name === 'Initiated' ||
      name === 'Final Sign-off' ||
      (chosen ? name === chosen : name !== 'Marketing' && name !== 'Supplier'),
  )
  return (
    <Panel
      title="Workflow pipeline"
      span={6}
      icon={<Network />}
      tools={
        <div className="an-modes" aria-label="Pipeline metric" role="group">
          {pipelineModes.map((m) => (
            <button
              key={m}
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
            >
              {m}
            </button>
          ))}
        </div>
      }
    >
      <div className="gp">
        <small>{captions[mode]}</small>
        <div className="gp-scroll">
          <div className="gp-stage">
            <Wave />
            {visible.map(([name, Icon, color]) => {
              const { value, list, overdue } = pipelineMetric(
                rows,
                name,
                mode,
                now,
              )
              const label = name + ' · ' + mode + ' · ' + value
              return (
                <button
                  key={name}
                  className="gp-tile"
                  style={{ '--jewel': color } as CSSProperties}
                  title={label + ' · ' + list.length + ' workflows'}
                  aria-label={
                    label +
                    (mode === 'Workload' && overdue
                      ? ', ' + overdue + ' overdue'
                      : '')
                  }
                  disabled={!list.length}
                  onClick={() => show(label, list)}
                >
                  <span className="gp-face" />
                  {Icon ? (
                    <Icon strokeWidth={1.7} />
                  ) : (
                    <span className="gp-ar" lang="ar">
                      ض
                    </span>
                  )}
                  <span className="gp-name">{name}</span>
                  <strong key={mode}>{value}</strong>
                  {mode === 'Workload' && overdue > 0 && <em>{overdue}</em>}
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </Panel>
  )
}
