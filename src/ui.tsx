import { SamplePack, samplePack } from './SamplePack'
import { useEffect, useRef, type ReactNode } from 'react'
import {
  Box,
  Presentation,
  Ellipsis,
  Pencil,
  Award,
  List,
  Maximize2,
  Languages,
  Factory,
  Truck,
  Layers,
  Tag,
  Megaphone,
  ShoppingCart,
  X,
  LayoutGrid,
  type LucideIcon,
} from 'lucide-react'
import { ArtworkSlot } from './Botanical'
import { motion } from 'motion/react'
import { type Project, type Proof } from './domain'
export const icons: Record<string, LucideIcon> = {
  'All projects': LayoutGrid,
  Labels: Tag,
  POSM: Presentation,
  Branding: Layers,
  Misc: Ellipsis,
  Design: Pencil,
  Quality: Award,
  Arabic: Languages,
  Production: Factory,
  Marketing: Megaphone,
  Supplier: Truck,
  Procurement: ShoppingCart,
}
export const hues: Record<string, string> = {
  Labels: 'var(--approved)',
  Branding: 'var(--lavender)',
  POSM: 'var(--arctic-blue)',
  Misc: 'var(--champagne)',
  Design: 'var(--lavender)',
  Quality: 'var(--champagne)',
  Arabic: 'var(--arctic-blue)',
  Production: 'var(--approved)',
  Marketing: 'var(--accent-primary)',
  Supplier: 'var(--supplier)',
  Procurement: 'var(--text-secondary)',
}
export function Badge({ name }: { name: string }) {
  const Icon = icons[name] || Box
  return (
    <span className="badge" style={{ color: hues[name] }}>
      {name === 'Arabic' ? <b lang="ar">ض</b> : <Icon size={16} />}
    </span>
  )
}
export function Tabs<T extends string>({
  options,
  value,
  set,
  id,
}: {
  options: readonly T[]
  value: string
  set: (n: T) => void
  id: string
}) {
  return (
    <div className="tabs" data-group={id}>
      {options.map((n) => (
        <button key={n} aria-pressed={n === value} onClick={() => set(n)}>
          {n === value && (
            <motion.i layoutId={id} transition={{ duration: 0.22 }} />
          )}
          {n === 'Board' ? (
            <LayoutGrid size={17} />
          ) : n === 'List' ? (
            <List size={17} />
          ) : null}
          <span>{n}</span>
        </button>
      ))}
    </div>
  )
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}
export function Artwork({
  project,
  proof,
  hero = false,
}: {
  project: Project
  proof?: Proof
  hero?: boolean
}) {
  const v = proof
  return (
    <div className={hero ? 'art hero' : 'art'}>
      {samplePack(project, v) ? (
        <SamplePack project={project} />
      ) : v?.image && (hero || v.thumbnail) ? (
        <img
          loading="lazy"
          src={'/api/files/' + v.file + (hero ? '' : '-thumb')}
          alt={project.title}
          onError={(e) => {
            e.currentTarget.alt = 'Preview unavailable'
          }}
        />
      ) : (
        <div
          className={'art-slot ' + project.category}
          title="Artwork not yet attached"
        >
          <ArtworkSlot />
          <Badge name={project.category} />
        </div>
      )}
    </div>
  )
}
export function Modal({
  children,
  close,
  title,
  variant = '',
  expand,
}: {
  children: ReactNode
  close: () => void
  title: string
  variant?: string
  expand?: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    const wide = matchMedia('(min-width:1260px)')
    const sync = () => {
      if (d.open) d.close()
      if (variant === 'drawer' && wide.matches) {
        d.show()
        d.focus({ preventScroll: true })
      } else d.showModal()
      d.querySelector<HTMLElement>('[data-focus]')?.focus()
    }
    const escape = (e: KeyboardEvent) => {
      if (
        variant === 'drawer' &&
        wide.matches &&
        e.key === 'Escape' &&
        !document.querySelector('dialog:modal')
      )
        d.dispatchEvent(new Event('cancel', { cancelable: true }))
    }
    sync()
    if (variant === 'drawer') wide.addEventListener('change', sync)
    window.addEventListener('keydown', escape)
    return () => {
      wide.removeEventListener('change', sync)
      window.removeEventListener('keydown', escape)
      d.close()
    }
  }, [variant])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      className={variant}
      onCancel={(e) => {
        e.stopPropagation()
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      {variant === 'spotlight' ? (
        children
      ) : (
        <section>
          {variant !== 'ios-sheet' && (
            <header className="row between">
              <h2>{title}</h2>
              {expand && (
                <button
                  title="Open full project"
                  aria-label="Expand inspector"
                  onClick={expand}
                >
                  <Maximize2 />
                </button>
              )}
              <button aria-label="Close" onClick={close}>
                <X />
              </button>
            </header>
          )}
          {children}
        </section>
      )}
    </dialog>
  )
}
export function Hint({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <div role="tooltip" className="hint">
      <strong>{title}</strong>
      {children}
    </div>
  )
}
