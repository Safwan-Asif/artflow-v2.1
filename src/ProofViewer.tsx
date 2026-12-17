import { useState } from 'react'
import { createPortal } from 'react-dom'
import { ZoomIn } from 'lucide-react'
import type { Project, Proof } from './domain'
import { Modal } from './ui'
import { SamplePack, samplePack } from './SamplePack'

export function ProofViewer({
  project,
  versions,
  index,
}: {
  project: Project
  versions: Proof[]
  index: number
}) {
  const [open, setOpen] = useState(false)
  const [zoom, setZoom] = useState(100)
  const proof = versions[index]
  const sample = proof && samplePack(project, proof)
  if (!sample && !(proof?.image && proof.file)) return null
  return (
    <div className="proofTools">
      <button onClick={() => setOpen(true)}>
        <ZoomIn size={15} />
        Zoom
      </button>
      {open &&
        createPortal(
          <Modal
            variant="proofViewer"
            title="Artwork preview"
            close={() => setOpen(false)}
          >
            <div className="row between wrap">
              <strong>{project.title}</strong>
              <small>
                v{index + 1} · {proof.type}
              </small>
            </div>
            <div className="viewport">
              <div
                className="proofCanvas"
                style={{ width: zoom + '%', height: zoom + '%' }}
              >
                {sample ? (
                  <SamplePack project={project} />
                ) : (
                  <img
                    src={'/api/files/' + proof.file}
                    alt={project.title + ' version ' + (index + 1)}
                  />
                )}
              </div>
            </div>
            <label className="row">
              Zoom{' '}
              <input
                aria-label="Zoom level"
                type="range"
                min="100"
                max="300"
                step="10"
                value={zoom}
                onChange={(e) => setZoom(+e.target.value)}
              />
              {zoom}%
            </label>
          </Modal>,
          document.body,
        )}
    </div>
  )
}
