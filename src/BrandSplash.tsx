import { useEffect, useState } from 'react'
import './brandSplash.css'

export type SplashPhase = 'loading' | 'dissolving' | 'done'

const COMPANY_LOGO = '/assets/aistudio/logo_6c4a89c9.png'
const COMPANY_LOGO_DARK = '/assets/aistudio/logo_qfi_white_text.png'

function useIsLightTheme(): boolean {
  const [light, setLight] = useState(
    () =>
      typeof document !== 'undefined' &&
      document.documentElement.dataset.theme === 'light',
  )
  useEffect(() => {
    const root = document.documentElement
    const sync = () => setLight(root.dataset.theme === 'light')
    sync()
    const obs = new MutationObserver(sync)
    obs.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [])
  return light
}

type BrandSplashProps = {
  phase: SplashPhase
  logo?: boolean
  stillFetching: boolean
  label?: string
}

export function PageLoader({ label = 'Loading view' }: { label?: string }) {
  return (
    <div
      className="bs-page-loader"
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <span className="bs-spinner" aria-hidden="true">
        <i className="bs-spinner-track" />
        <i className="bs-spinner-arc" />
        <i className="bs-spinner-inner" />
      </span>
    </div>
  )
}

export function BrandSplash({
  phase,
  stillFetching,
  label = 'Loading ARTFLOW workspace',
}: BrandSplashProps) {
  const light = useIsLightTheme()
  if (phase === 'done') return null

  return (
    <div
      className={`bs-overlay is-${phase}${stillFetching ? ' is-fetching' : ''}`}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <div className="bs-ambient" aria-hidden="true" />
      <div className="bs-lockup">
        <div className="bs-slot bs-slot-left">
          <div className="bs-qfi">
            <img
              src={light ? COMPANY_LOGO : COMPANY_LOGO_DARK}
              alt="Qatar Foods Industries"
              className="bs-qfi-img"
              decoding="sync"
              fetchPriority="high"
            />
          </div>
        </div>

        <span className="bs-divider" aria-hidden="true">
          <i className="bs-divider-line" />
          <i className="bs-divider-glow" />
        </span>

        <div className="bs-slot bs-slot-right">
          <div className="bs-artflow">
            <span className="bs-wordmark">ARTFLOW</span>
          </div>
        </div>
      </div>
    </div>
  )
}
