import { displayVersion, type Project, type Proof } from './domain.ts'

export type Source = {
  id: string
  name: string
  thumbnail: boolean
  previous: boolean
  label: string
}
export function previewSources(
  project: Project,
  proof: Proof | undefined,
  projects: Map<string, Project>,
) {
  const sources: Source[] = []
  const seen = new Set<string>()
  const visited = new Set<string>()
  // For legacy link-only workflows without a parent, prefer the latest signed
  // artwork for the exact product and component, never another supplier's proof.
  function earlierArtwork(p: Project, component: string) {
    if (!p.sku.trim()) return
    return [...projects.values()]
      .filter(
        (other) =>
          other.id !== p.id &&
          other.company === p.company &&
          other.sku === p.sku &&
          other.brand === p.brand &&
          other.signed &&
          other.signed <= (p.received ?? p.registered) &&
          other.workflow?.workflowType === 'artwork' &&
          (!other.supplier || other.supplier === p.supplier) &&
          other.items.some((i) => i.name === component),
      )
      .sort((a, b) => b.signed! - a.signed!)[0]
  }
  function collect(p: Project, v: Proof | undefined, previous: boolean) {
    if (visited.has(p.id)) return
    visited.add(p.id)
    const w = p.workflow
    const item = p.items.find((i) => v && i.versions.includes(v)) ?? p.items[0]
    const versions = item?.versions ?? []
    const index = v ? versions.indexOf(v) : -1
    function add(
      id: string | undefined,
      name: string | undefined,
      version: Proof | undefined,
      old: boolean,
    ) {
      if (!id || seen.has(id)) return
      seen.add(id)
      const n = version ? versions.indexOf(version) : -1
      const label = version
        ? version.type + ' V' + displayVersion(p, n + 1)
        : 'Workflow attachment'
      sources.push({
        id,
        name: name || label,
        label,
        thumbnail: !!version?.thumbnail,
        previous: old,
      })
    }
    const primary = w?.attachmentId
    const linked = !!w?.attachmentLink && !v?.file
    const originals = (fallback = false) => {
      add(
        primary,
        w?.attachmentFileName,
        undefined,
        previous || linked || fallback,
      )
      for (const f of w?.additionalAttachments ?? [])
        add(f.id, f.name, undefined, previous || linked || fallback)
    }
    if (v?.file)
      add(
        v.file,
        v.file === primary ? w?.attachmentFileName : undefined,
        v,
        previous,
      )
    if (index <= 0) originals()
    for (let i = index - 1; i >= 0; i--) {
      const old = versions[i]
      add(
        old.file,
        old.file === primary ? w?.attachmentFileName : undefined,
        old,
        true,
      )
    }
    if (index > 0) originals(true)
    if (w?.previousId || w?.sharedFrom?.artworkId || linked) {
      const parent =
        projects.get(w?.previousId || w?.sharedFrom?.artworkId || '') ||
        (linked ? earlierArtwork(p, item?.name) : undefined)
      if (parent) {
        const source =
          parent.items.find((i) => i.name === item?.name) ?? parent.items[0]
        const startVer = Number(parent.workflow?.stageVersion?.match(/\d+/)?.[0]) || 1
        const pinned = w?.sharedFrom?.artworkVersion
        const versionIdx =
          pinned && source?.versions.length
            ? Math.max(0, Math.min(source.versions.length - 1, pinned - startVer))
            : Math.max(0, (source?.versions.length || 1) - 1)
        collect(parent, source?.versions[versionIdx], true)
      }
    }
  }
  collect(project, proof, false)
  return sources
}
