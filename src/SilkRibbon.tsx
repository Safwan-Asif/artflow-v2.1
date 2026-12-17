import { memo } from 'react'
import { hues } from './ui'

type RibbonProps = {
  id: string
  source: string
  target: string
  gold: boolean
  start: number
  end: number
  width: number
  peak: number
  startScale: number
  endScale: number
}

// Two joined cubic curves give the silk a soft fold. All strands share the
// centreline's tangent at the join and follow the same source and owner.
function shape({
  start,
  end,
  width,
  startScale,
  endScale,
  source,
  target,
}: RibbonProps) {
  // Keep the hit area stable when the highlight changes.
  const deepFold = target === 'Quality'
  const delta = end - start
  // Vary the folds by route, keeping them stable across data refreshes.
  const seed = (source.charCodeAt(0) * 7 + target.charCodeAt(1) * 13) % 19
  const drop =
    deepFold && delta > 0
      ? 72
      : deepFold
        ? 38
        : target === 'Design'
          ? delta < -150
            ? -24
            : 12
          : target === 'Production'
            ? delta > 0
              ? 52
              : 9
            : target === 'Marketing'
              ? delta > 90
                ? -29
                : 38
              : target === 'Arabic'
                ? -32
                : (seed - 9) * 2.7
  const mid = Math.max(
    14 + width * 0.53,
    Math.min(242 - width * 0.53, (start + end) / 2 + drop),
  )
  const split = deepFold ? 417 : 388 + seed * 12
  const tilt = delta * 0.28 - (deepFold ? 23 : 0)
  const curve = (fraction: number, reverse = false) => {
    const y0 = start + width * startScale * fraction
    const y1 = end + width * endScale * fraction
    const ym = mid + width * fraction
    const pull = width * fraction * 0.27
    const left = y0 + (seed - 9) * 1.1 + pull - (deepFold ? 14 : 0)
    const right = y1 - (seed - 9) * 0.92 + pull - (deepFold ? 5 : 0)
    const slope = tilt + pull
    return reverse
      ? `L1000 ${y1} C785 ${right} ${split + 145} ${ym + slope} ${split} ${ym} C${split - 145} ${ym - slope} 205 ${left} 0 ${y0}`
      : `M0 ${y0} C205 ${left} ${split - 145} ${ym - slope} ${split} ${ym} C${split + 145} ${ym + slope} 785 ${right} 1000 ${y1}`
  }
  return { curve, seed }
}

export function ribbonPath(props: RibbonProps) {
  const { curve } = shape(props)
  return curve(-0.5) + curve(0.5, true) + 'Z'
}

const origins: Record<string, string> = {
  Labels: '#61ffa6',
  Branding: '#7ae2ba',
  POSM: '#eb9aff',
  Misc: '#a795ff',
}
const ends: Record<string, string> = {
  Design: '#c7a3ff',
  Quality: '#8cccff',
  Arabic: '#87eed9',
  Production: '#66ffd3',
  Marketing: '#c6ff87',
  Supplier: '#b3a5fd',
  Procurement: '#b5cbff',
}

export const SilkRibbon = memo(function SilkRibbon(props: RibbonProps) {
  const { id, source, target, width, peak, gold } = props
  const { curve, seed } = shape(props)
  const from =
    source === 'Labels' && target === 'Arabic' ? '#9dfd67' : origins[source]
  const to = gold ? '#ffb731' : ends[target]
  const energy = width / peak
  const glint = gold
    ? 0.76
    : source === 'Misc'
      ? 0.2
      : source === 'POSM'
        ? 0.09 + seed * 0.011
        : source === 'Labels'
          ? 0.13 + seed * 0.025
          : 0.33 + seed * 0.018
  const count = Math.max(5, Math.min(32, Math.round(width * 0.85)))
  const body = ribbonPath(props)
  return (
    <g className={'silk' + (gold ? ' golden' : '')} pointerEvents="none">
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2="1000">
          <stop stopColor={from} stopOpacity=".50" />
          <stop offset=".12" stopColor={from} stopOpacity=".69" />
          <stop offset=".36" stopColor={from} stopOpacity=".29" />
          <stop
            offset=".54"
            stopColor={gold ? '#ffda91' : to}
            stopOpacity={gold ? 0.78 : 0.44}
          />
          <stop offset=".78" stopColor={to} stopOpacity={gold ? 0.99 : 0.67} />
          <stop offset=".96" stopColor={to} stopOpacity={gold ? 0.9 : 0.3} />
          <stop offset="1" stopColor={to} stopOpacity=".34" />
        </linearGradient>
        <linearGradient
          id={id + 'shine'}
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="1000"
        >
          <stop stopColor={from} stopOpacity=".04" />
          <stop
            offset={Math.max(0, glint - 0.18)}
            stopColor={from}
            stopOpacity=".15"
          />
          <stop
            offset={glint}
            stopColor={gold ? '#fffad8' : '#efffff'}
            stopOpacity="1"
          />
          <stop
            offset={glint + 0.1}
            stopColor={gold ? '#ffde98' : to}
            stopOpacity=".53"
          />
          <stop offset="1" stopColor={to} stopOpacity=".07" />
        </linearGradient>
        <linearGradient
          id={id + 'day'}
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="1000"
        >
          <stop stopColor={hues[source]} />
          <stop
            offset="1"
            stopColor={
              gold ? '#e49318' : target === 'Quality' ? '#4e91cb' : hues[target]
            }
          />
        </linearGradient>
      </defs>
      <path className="day-ribbon" d={body} fill={`url(#${id}day)`} />
      <g className="night-ribbon" opacity={0.55 + energy * 0.4}>
        <path
          d={curve(0)}
          className="silk-halo"
          stroke={`url(#${id})`}
          strokeWidth={Math.min(
            58,
            width + (source === 'POSM' || source === 'Misc' ? 16 : 9),
          )}
          fill="none"
        />
        <path d={body} fill={`url(#${id})`} />
        <path d={body} fill={`url(#${id}shine)`} opacity=".2" />
        <path
          d={curve(0.03)}
          fill="none"
          stroke={gold ? '#794112' : '#041f1c'}
          strokeOpacity=".21"
          strokeWidth={width * 0.34}
          className="fold-shadow"
        />
        <g fill="none">
          {Array.from({ length: count }, (_, index) => {
            const t = index / (count - 1)
            const edge = index === 0 || index === count - 1
            const gleam = 0.5 + 0.5 * Math.sin(index * 4.36 + seed)
            const fold =
              Math.pow(1 - t, 5) + 0.43 * Math.exp(-120 * (t - 0.67) ** 2)
            return (
              <path
                key={index}
                d={curve(t - 0.5)}
                stroke={edge ? '#fff' : `url(#${id}shine)`}
                strokeWidth={edge ? 1.27 : 0.3 + gleam * 0.64}
                strokeOpacity={
                  edge
                    ? index === 0
                      ? 1
                      : 0.64
                    : 0.04 + gleam * 0.42 + fold * 0.79
                }
              />
            )
          })}
          <path
            d={curve(-0.47)}
            stroke="#fffee9"
            strokeWidth={Math.min(width * 0.04, 1.1)}
            opacity=".75"
          />
          <path
            d={curve(-0.38)}
            stroke={`url(#${id}shine)`}
            strokeWidth={Math.min(4, width * 0.21)}
            opacity=".88"
          />
          <g className="silk-light">
            <path
              d={curve(-0.46)}
              pathLength={1}
              stroke="#fff"
              strokeWidth="1.1"
              strokeLinecap="round"
            />
            <path
              d={curve(-0.42)}
              pathLength={1}
              stroke="#ffffd1"
              strokeWidth="5"
              strokeLinecap="round"
              className="silk-flare"
            />
          </g>
          <path
            className="silk-flare"
            d={curve(-0.47)}
            stroke={`url(#${id}shine)`}
            strokeWidth="3"
          />
        </g>
      </g>
    </g>
  )
})
