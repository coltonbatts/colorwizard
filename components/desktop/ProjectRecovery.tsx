'use client'
import { useRef, useState } from 'react'
import {
  available,
  studyCount,
  collision,
  exportProjects,
  inspectProjects,
  restoreProjects,
  type Preview,
} from '@/lib/desktop/projectArchive'
import { label, type RecordsMap } from '@/lib/studioArchive'
import { waitForProjectSaves } from './TauriPersistence'

export default function ProjectRecovery({
  refresh,
}: {
  refresh: () => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [choices, choose] = useState<RecordsMap>({})
  const [busy, setBusy] = useState(false)
  const [message, say] = useState('')
  const [error, fail] = useState('')
  const studies = preview ? available(preview) : []
  const ready =
    preview &&
    studies.every((s) => !collision(preview, s) || choices[s.id]) &&
    preview.conflicts.every((k) => choices[k])
  async function run(task: () => Promise<void>) {
    setBusy(true)
    say('')
    fail('')
    try {
      await waitForProjectSaves()
      await task()
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()}>
        Backup &amp; recovery
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="recovery-heading"
        className="project-recovery"
        onCancel={(e) => {
          if (busy) e.preventDefault()
        }}
        onClose={() => {
          setPreview(null)
          say('')
          fail('')
        }}
      >
        <h2 id="recovery-heading">Desktop backup</h2>
        <p>
          Save all studies, linked pictures, palettes, pins, measurements, trays
          and shared desktop records. The file is unencrypted. Choose a new
          filename and store it privately. Activation stays on this device.
        </p>
        <fieldset disabled={busy}>
          <button
            type="button"
            onClick={() =>
              void run(async () => {
                setPreview(null)
                say(await exportProjects())
              })
            }
          >
            Save desktop backup…
          </button>
          <label>
            Restore a .cwstudio file
            <input
              type="file"
              accept=".cwstudio"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0]
                e.currentTarget.value = ''
                if (file)
                  void run(async () => {
                    setPreview(null)
                    choose({})
                    const next = await inspectProjects(file)
                    if (
                      !available(next).length &&
                      Object.keys(next.body.shared).every(
                        (k) => next.body.shared[k] === next.existing[k],
                      )
                    )
                      say('Already restored. No records changed.')
                    else setPreview(next)
                  })
              }}
            />
          </label>
          {preview && (
            <>
              <h3>Review before restoring</h3>
              <p>
                Existing studies stay intact. Same-name copies get a new name.
                Previously restored studies are skipped.
              </p>
              {studies.map((s) => (
                <label key={s.id}>
                  <strong>{s.name}</strong>
                  <span style={{ display: 'block' }}>
                    Pictures ·{' '}
                    {
                      [
                        s.settings.canvas?.referenceImage,
                        s.settings.canvas?.surfaceImage,
                      ].filter(Boolean).length
                    }{' '}
                    &nbsp; Pins · {s.pins.length} &nbsp; Palettes ·{' '}
                    {s.palettes.length} &nbsp; Tray colors ·{' '}
                    {JSON.parse(preview.body.trays[s.id]).length}
                  </span>
                  {collision(preview, s) && (
                    <select
                      aria-label={s.name}
                      value={choices[s.id] || ''}
                      onChange={(e) =>
                        choose({ ...choices, [s.id]: e.target.value })
                      }
                    >
                      <option value="">Same name — choose…</option>
                      <option value="keep">Skip this study</option>
                      <option value="copy">Restore as a copy</option>
                    </select>
                  )}
                </label>
              ))}
              {Object.keys(preview.body.shared).map((k) => (
                <label key={k}>
                  {label(k)}
                  {preview.conflicts.includes(k) ? (
                    <select
                      aria-label={label(k)}
                      value={choices[k] || ''}
                      onChange={(e) =>
                        choose({ ...choices, [k]: e.target.value })
                      }
                    >
                      <option value="">Choose…</option>
                      <option value="keep">Keep this device</option>
                      <option value="replace">
                        Replace entire section with backup
                      </option>
                    </select>
                  ) : preview.existing[k] ? (
                    ' · unchanged'
                  ) : (
                    ' · add'
                  )}
                </label>
              ))}
              <button
                type="button"
                disabled={!ready}
                onClick={() =>
                  void run(async () => {
                    const count = await restoreProjects(preview, choices)
                    setPreview(null)
                    say(
                      'Restored ' +
                        studyCount(count) +
                        '. Restart ColorWizard to reload shared settings.',
                    )
                    await refresh()
                  })
                }
              >
                Restore selected records
              </button>
            </>
          )}
          <button type="button" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </fieldset>
        <p role="status">{busy ? 'Checking records and artwork…' : message}</p>
        {error && <p role="alert">{error}</p>}
      </dialog>
    </>
  )
}
