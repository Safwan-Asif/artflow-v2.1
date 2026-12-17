import { memo, useMemo } from 'react'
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
      ? 62
      : deepFold
        ? 32
        : target === 'Design'
          ? delta < -150
            ? -22
            : 12
          : target === 'Production'
            ? delta > 0
              ? 46
              : 8
            : target === 'Marketing'
              ? delta > 90
                ? -26
                : 34
              : target === 'Arabic'
                ? -28
                : (seed - 9) * 2.4
  const mid = Math.max(
    14 + width * 0.53,
    Math.min(242 - width * 0.53, (start + end) / 2 + drop),
  )
  const split = deepFold ? 424 : 396 + seed * 11
  const tilt = delta * 0.24 - (deepFold ? 18 : 0)
  const curve = (fraction: number, reverse = false, bleed = 0) => {
    const y0 = start + width * startScale * fraction
    const y1 = end + width * endScale * fraction
    const ym = mid + width * fraction
    const pull = width * fraction * 0.16
    const slope = tilt + pull
    const x0 = -bleed
    const x1 = 1000 + bleed
    if (reverse) {
      const capR = bleed ? `L${x1} ${y1} L1000 ${y1}` : `L1000 ${y1}`
      const capL = bleed ? `0 ${y0} L${x0} ${y0}` : `0 ${y0}`
      return `${capR} C825 ${y1} ${split + 150} ${ym + slope} ${split} ${ym} C${split - 150} ${ym - slope} 175 ${y0} ${capL}`
    }
    const leadL = bleed ? `M${x0} ${y0} L0 ${y0}` : `M0 ${y0}`
    const leadR = bleed ? `1000 ${y1} L${x1} ${y1}` : `1000 ${y1}`
    return `${leadL} C175 ${y0} ${split - 150} ${ym - slope} ${split} ${ym} C${split + 150} ${ym + slope} 825 ${y1} ${leadR}`
  }
  return { curve, seed }
}

export function ribbonPath(props: RibbonProps) {
  const { curve } = shape(props)
  return curve(-0.5) + curve(0.5, true) + 'Z'
}

const origins: Record<string, string> = {
  Analytics: '#52ffd0',
  Labels: '#61ffa6',
  Branding: '#7ae2ba',
  POSM: '#eb9aff',
  Misc: '#a795ff',
}
export const ribbonEnds: Record<string, string> = {
  Design: '#c7a3ff',
  Quality: '#8cccff',
  Arabic: '#87eed9',
  Production: '#66ffd3',
  Marketing: '#c6ff87',
  Supplier: '#b3a5fd',
  Procurement: '#b5cbff',
}

export const SilkRibbon = memo(function SilkRibbon(props: RibbonProps) {
  const {
    id,
    source,
    target,
    width,
    peak,
    gold,
    start,
    end,
    startScale,
    endScale,
  } = props
  const {
    body,
    centerCurve,
    foldCurve,
    rimOuter,
    rimInner,
    lightMain,
    lightFlare,
    strands,
    seed,
  } = useMemo(() => {
    const { curve, seed } = shape(props)
    const count = Math.max(5, Math.min(28, Math.round(width * 0.85)))
    const strands = Array.from({ length: count }, (_, index) => {
      const t = index / (count - 1)
      const edge = index === 0 || index === count - 1
      const gleam = 0.5 + 0.5 * Math.sin(index * 4.36 + seed)
      const fold = Math.pow(1 - t, 5) + 0.43 * Math.exp(-120 * (t - 0.67) ** 2)
      return {
        d: curve(t - 0.5, false, 4),
        edge,
        strokeWidth: edge ? 1.1 : 0.45 + gleam * 0.55,
        strokeOpacity: edge
          ? index === 0
            ? 0.78
            : 0.5
          : 0.08 + gleam * 0.34 + fold * 0.52,
      }
    })
    return {
      body: curve(-0.5, false, 4) + curve(0.5, true, 4) + 'Z',
      centerCurve: curve(0, false, 2),
      foldCurve: curve(0.03, false, 2),
      rimOuter: curve(-0.47, false, 3),
      rimInner: curve(-0.38, false, 3),
      lightMain: curve(-0.46, false, 2),
      lightFlare: curve(-0.42, false, 2),
      strands,
      seed,
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, target, gold, start, end, width, startScale, endScale])

  const from =
    source === 'Labels' && target === 'Arabic' ? '#9dfd67' : origins[source]
  const to = gold ? '#ffb731' : ribbonEnds[target]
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
  const haloWidth = Math.min(
    44,
    width + (source === 'POSM' || source === 'Misc' ? 10 : 6),
  )

  return (
    <g className={'silk' + (gold ? ' golden' : '')} pointerEvents="none">
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2="1000">
          <stop offset="0" stopColor={from} stopOpacity=".22" />
          <stop offset=".06" stopColor={from} stopOpacity=".74" />
          <stop offset=".34" stopColor={from} stopOpacity=".36" />
          <stop
            offset=".54"
            stopColor={gold ? '#ffda91' : to}
            stopOpacity={gold ? 0.8 : 0.48}
          />
          <stop offset=".78" stopColor={to} stopOpacity={gold ? 0.99 : 0.72} />
          <stop offset=".94" stopColor={to} stopOpacity={gold ? 0.88 : 0.64} />
          <stop offset="1" stopColor={to} stopOpacity=".22" />
        </linearGradient>
        <linearGradient
          id={id + 'shine'}
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="1000"
        >
          <stop stopColor={from} stopOpacity=".02" />
          <stop
            offset={Math.max(0.03, glint - 0.18)}
            stopColor={from}
            stopOpacity=".16"
          />
          <stop
            offset={glint}
            stopColor={gold ? '#fffad8' : '#efffff'}
            stopOpacity=".95"
          />
          <stop
            offset={Math.min(0.97, glint + 0.1)}
            stopColor={gold ? '#ffde98' : to}
            stopOpacity=".5"
          />
          <stop offset="1" stopColor={to} stopOpacity=".04" />
        </linearGradient>
        <linearGradient
          id={id + 'day'}
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="1000"
        >
          <stop offset="0" stopColor={hues[source] ?? from} stopOpacity=".38" />
          <stop offset=".07" stopColor={hues[source] ?? from} stopOpacity=".86" />
          <stop
            offset=".93"
            stopColor={
              gold ? '#e49318' : target === 'Quality' ? '#4e91cb' : hues[target]
            }
            stopOpacity=".86"
          />
          <stop
            offset="1"
            stopColor={
              gold ? '#e49318' : target === 'Quality' ? '#4e91cb' : hues[target]
            }
            stopOpacity=".38"
          />
        </linearGradient>
      </defs>
      <path className="day-ribbon" d={body} fill={`url(#${id}day)`} />
      <g className="night-ribbon" opacity={0.58 + energy * 0.38}>
        <path
          d={centerCurve}
          className="silk-halo"
          stroke={`url(#${id})`}
          strokeWidth={haloWidth}
          fill="none"
        />
        <path d={body} fill={`url(#${id})`} />
        <path d={body} fill={`url(#${id}shine)`} opacity=".2" />
        <path
          d={foldCurve}
          fill="none"
          stroke={gold ? '#794112' : '#041f1c'}
          strokeOpacity=".16"
          strokeWidth={width * 0.32}
          className="fold-shadow"
        />
        <g fill="none">
          {strands.map((s, index) => (
            <path
              key={index}
              d={s.d}
              stroke={s.edge ? '#fff' : `url(#${id}shine)`}
              strokeWidth={s.strokeWidth}
              strokeOpacity={s.strokeOpacity}
            />
          ))}
          <path
            d={rimOuter}
            stroke="#fffee9"
            strokeWidth={Math.min(width * 0.04, 1.1)}
            opacity=".75"
          />
          <path
            d={rimInner}
            stroke={`url(#${id}shine)`}
            strokeWidth={Math.min(4, width * 0.21)}
            opacity=".88"
          />
          <g className="silk-light">
            <path
              d={lightMain}
              pathLength={1}
              stroke="#fff"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
            <path
              d={lightFlare}
              pathLength={1}
              stroke="#ffffd1"
              strokeOpacity=".35"
              strokeWidth="4.5"
              strokeLinecap="round"
              className="silk-flare"
            />
          </g>
          <path
            className="silk-flare"
            d={rimOuter}
            stroke={`url(#${id}shine)`}
            strokeOpacity=".55"
            strokeWidth="2.4"
          />
        </g>
      </g>
    </g>
  )
})
