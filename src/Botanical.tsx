// Decorative foliage for the navigation rail, separate from the corporate mark.
export function Botanical() {
  return (
    <svg className="botanical" viewBox="0 0 220 410" aria-hidden="true">
      <defs>
        <g id="blade">
          <path
            fill="#a9c137"
            d="M0 0 Q-9 -33 24 -68 Q16 -46 19 -36 Q18 -17 0 0"
          />
          <path d="M0 0 Q6 -37 24 -68 Q3 -35 0 0" fill="#ffffdc" />
        </g>
      </defs>
      <path
        d="M-5 341 Q95 184 220 165 Q143 187 85 305 L-8 428Z"
        fill="#b2cb43"
        fillOpacity=".24"
      />
      <path
        d="M-7 365 Q54 242 231 250 Q104 251 2 397"
        fill="#b2cb43"
        fillOpacity=".24"
      />
      <path
        d="M-4 330 Q24 273 117 134 L164 64 Q108 173 54 236 Q4 304 -4 342"
        fill="#8da723"
      />
      {[
        [45, 251, -33, 1.5],
        [46, 248, 46, 1.42],
        [75, 205, -28, 1.23],
        [79, 202, 42, 1.35],
        [102, 168, -19, 1.13],
        [105, 165, 37, 1.1],
        [127, 128, -13, 0.95],
        [129, 127, 29, 1],
        [150, 92, 3, 0.88],
        [151, 90, 25, 0.8],
        [163, 67, -7, 0.83],
      ].map(([x, y, a, s], i) => (
        <use
          key={i}
          href="#blade"
          transform={`translate(${x} ${y}) rotate(${a}) scale(${s})`}
        />
      ))}
      <path d="M30 293 Q178 126 235 116 Q159 144 30 293" fill="#a9c137" />
    </svg>
  )
}

// Let the browser rasterize one reusable alpha mask instead of painting
// hundreds of SVG elements per artwork thumbnail.
const petals = Array.from(
  { length: 34 },
  (_, i) =>
    `<path d="M148 109 Q122 68 149 10 Q184 77 152 109 Z" transform="rotate(${(i * 360) / 34} 150 150)" fill-opacity="${i % 2 ? 0.12 : 0.23}" stroke="black" stroke-width=".85"/>`,
).join('')
const seeds = Array.from(
  { length: 160 },
  (_, i) =>
    `<circle cx="${150 + Math.sqrt(i) * 3.35}" cy="150" r="1.5" transform="rotate(${i * 137.5} 150 150)"/>`,
).join('')
const mask = encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">${petals}${seeds}</svg>`,
)
const slotStyle = { maskImage: `url("data:image/svg+xml,${mask}")` }
export function ArtworkSlot() {
  return <span className="slot" style={slotStyle} aria-hidden="true" />
}
