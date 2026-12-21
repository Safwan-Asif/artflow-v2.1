import type { Project, User } from './domain'
import type { Save } from './Forms'
import { ProjectDetails } from './ProjectDetails'

export function Inspector({
  initialProof,
  visit,
  suppliers,
  p,
  projects,
  now,
  user,
  full,
  expand,
  close,
  save,
  remove,
}: {
  p: Project
  projects?: Project[]
  now: number
  user: User
  full: boolean
  expand: () => void
  close: () => void
  initialProof?: { item?: number; version?: number }
  visit: (id: string) => void
  suppliers: string[]
  save: Save
  remove?: (id: string) => Promise<void>
}) {
  return (
    <ProjectDetails
      p={p}
      projects={projects || [p]}
      now={now}
      user={user}
      suppliers={suppliers}
      initialProof={initialProof}
      variant={full ? 'full' : 'drawer'}
      expand={full ? undefined : expand}
      visit={visit}
      close={close}
      save={save}
      remove={remove}
    />
  )
}
