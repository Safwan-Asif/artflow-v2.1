import { useId } from 'react'
import type { Project, Proof } from './domain'

// Only the in-memory examples have illustrated packaging.
export function samplePack(p: Project, v?: Proof) {
  return (
    /^DEMO-\d+$/.test(p.id) &&
    !v?.file &&
    (!v || v.sample) &&
    (/Oil/i.test(p.title) || p.title === 'Retail display stand')
  )
}
export function SamplePack({ project }: { project: Project }) {
  const id = useId()
  const green = project.title.startsWith('Sunflower') ? '#984919' : '#075338'
  const title = project.title.split(' ')[0].toUpperCase()
  const display = project.category === 'POSM'
  const count = display ? 3 : project.title === 'Oil assortment' ? 2 : 1
  return (
    <svg
      role="img"
      aria-label={'Sample packaging for ' + project.title}
      className="samplePack"
      viewBox="0 0 200 220"
    >
      <defs>
        <linearGradient id={id + 'oil'}>
          <stop stopColor="#a7580c" />
          <stop offset=".1" stopColor="#ffcd48" />
          <stop offset=".26" stopColor="#fff39b" />
          <stop offset=".45" stopColor="#f6b11e" />
          <stop offset=".77" stopColor="#ffdf60" />
          <stop offset="1" stopColor="#a85204" />
        </linearGradient>
        <linearGradient id={id + 'bg'} x2=".7" y2="1">
          <stop stopColor={display ? '#d8ead0' : '#fff8da'} />
          <stop offset="1" stopColor={display ? '#6da78b' : '#ebc372'} />
        </linearGradient>
        <g id={id + 'b'}>
          <path
            d="M81 35h38v12q0 6 15 16t15 26v98q0 12-12 12H63q-12 0-12-12V89q0-16 15-26t15-16Z"
            fill={'url(#' + id + 'oil)'}
            stroke="#c68e32"
            strokeWidth="2"
          />
          <rect x="78" y="18" width="44" height="21" rx="5" fill={green} />
          <path d="M79 33h42" stroke="#ffffff88" strokeWidth="2" />
          {[80, 87, 170, 178, 186].map((y) => (
            <path
              key={y}
              d={'M54 ' + y + 'q46 7 92 0'}
              fill="none"
              stroke="#fff8"
              strokeWidth="3"
            />
          ))}
          <rect x="51" y="94" width="98" height="71" fill="#fffde5" />
          <path d="M51 94h98v25q-49 16-98 0Z" fill={green} />
          <text
            x="100"
            y="114"
            fill="white"
            fontSize="13"
            textAnchor="middle"
            fontWeight="800"
          >
            {count > 1 ? 'HARVEST' : title}
          </text>
          <path d="M51 158q40-13 98 0v9H51Z" fill={green} />
          {title === 'CORN' ? (
            <g transform="rotate(24 100 142)">
              <ellipse cx="100" cy="142" rx="10" ry="17" fill="#de8711" />
              {Array.from({ length: 7 }, (_, row) => (
                <path
                  key={row}
                  d={'M93 ' + (130 + 4 * row) + 'h14'}
                  stroke={row % 2 ? '#ffce31' : '#ffe26b'}
                  strokeWidth="3"
                  strokeDasharray="2 2"
                  strokeLinecap="round"
                />
              ))}
              <path
                d="M100 162Q82 157 82 135Q92 139 100 162Q104 140 120 135Q116 155 100 162"
                fill="#599437"
              />
              <path
                d="M100 162L83 139M100 162L117 139"
                stroke="#bbdc6a"
                fill="none"
              />
            </g>
          ) : (
            <>
              <g fill="#ffbc0a">
                {Array.from({ length: 14 }, (_, i) => (
                  <ellipse
                    key={i}
                    cx="100"
                    cy="132"
                    rx="3.7"
                    ry="8"
                    transform={'rotate(' + (i * 360) / 14 + ' 100 143)'}
                  />
                ))}
              </g>
              <circle cx="100" cy="143" r="8" fill="#713614" />
            </>
          )}
          <path d="M59 86V180" stroke="#fff6" strokeWidth="4" />
        </g>
      </defs>
      <rect width="200" height="220" fill={'url(#' + id + 'bg)'} />
      <ellipse cx="102" cy="201" rx="73" ry="7" fill="#624119" opacity=".19" />
      {display && (
        <>
          <rect x="12" y="20" width="176" height="180" rx="9" fill={green} />
          <text
            x="100"
            y="55"
            textAnchor="middle"
            fontWeight="800"
            fontSize="18"
            fill="white"
          >
            HARVEST
          </text>
        </>
      )}
      {Array.from({ length: count }, (_, i) => {
        const scale = count === 1 ? 1 : count === 2 ? 0.8 : 0.58
        return (
          <use
            key={i}
            href={'#' + id + 'b'}
            transform={
              'translate(' +
              (100 - 100 * scale + (i - (count - 1) / 2) * scale * 97) +
              ' ' +
              (200 - 200 * scale) +
              ') scale(' +
              scale +
              ')'
            }
          />
        )
      })}
    </svg>
  )
}
