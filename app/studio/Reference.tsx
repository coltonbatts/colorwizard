import { useMemo, useState } from 'react'
import { coverage, dominant } from '@/lib/paint/living'
import type { Pigment } from '@/lib/spectral/types'
import s from './studio.module.css'
export default function Reference({
  activate,
  paints,
  catalog,
}: {
  activate: (id: string) => void
  paints: Pigment[]
  catalog: Pigment[]
}) {
  const [preview, setPreview] = useState(false)
  const [targets, setTargets] = useState<string[]>([])
  const [message, setMessage] = useState('')
  const report = useMemo(
    () =>
      targets.length && paints.length
        ? coverage(targets, paints, catalog)
        : null,
    [targets, paints, catalog],
  )
  return (
    <section>
      <h2>What can I paint?</h2>
      <p>
        Choose a reference to test its most common colors against your active
        tubes. Photos stay on this device.
      </p>
      <input
        type="file"
        aria-label="Reference image"
        accept="image/*"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          if (!file) return
          e.target.value = ''
          setMessage('Reading image…')
          setPreview(false)
          setTargets([])
          try {
            const img = await createImageBitmap(file)
            const c = document.createElement('canvas')
            c.width = 96
            c.height = 96
            const ctx = c.getContext('2d')!
            ctx.drawImage(img, 0, 0, 96, 96)
            img.close()
            const colors = dominant(ctx.getImageData(0, 0, 96, 96).data)
            setTargets(colors)
            setMessage(
              colors.length ? '' : 'Choose a photo with visible colors.',
            )
          } catch {
            setMessage('Could not read that image. Try a JPEG or PNG.')
          }
        }}
      />
      <p role="status">{message}</p>
      {report && (
        <>
          <h3>
            {report.matches.filter((m) => m.error < 0.025).length} of{' '}
            {targets.length} close matches with your paints
          </h3>
          <p>
            Each pair shows a reference color and a simulated mix. Pick a row to
            measure your real paint in Color Doctor.
          </p>
          {report.extra && (
            <aside className={s.proof}>
              <h2>Would {report.extra.p.name} help?</h2>
              <p>
                Adding it brings{' '}
                {report.extra.improved.filter((m) => m.error < 0.025).length} of{' '}
                {targets.length} colors within range and reduces the average
                OKLab gap by{' '}
                {Math.round(
                  (100 * report.extra.gain * targets.length) /
                    report.matches.reduce((sum, m) => sum + m.error, 0),
                )}
                %.
              </p>
              <button
                aria-pressed={preview}
                onClick={() => setPreview(!preview)}
              >
                {preview ? 'Show current paints' : 'Preview new recipes'}
              </button>
              <button
                onClick={() => {
                  if (report.extra) activate(report.extra.p.id)
                  setPreview(false)
                }}
              >
                Activate {report.extra.p.name}
              </button>
            </aside>
          )}
          <strong>
            {preview && report.extra
              ? 'Preview with ' + report.extra.p.name
              : 'Active palette'}{' '}
            · Reference → Mix
          </strong>
          {(preview && report.extra
            ? report.extra.improved
            : report.matches
          ).map((m) => (
            <a
              key={m.target}
              className={s.line}
              href={'/doctor?target=' + m.target.slice(1)}
              target="_blank"
              rel="noopener"
            >
              <span className={s.chip} style={{ background: m.target }} />
              <span className={s.chip} style={{ background: m.hex }} />
              <span>
                {m.recipe}
                <small>
                  {m.target} → {m.hex} ·{' '}
                  {m.error < 0.025 ? 'Close' : 'Approximation'}
                </small>
              </span>
              <b>↗</b>
            </a>
          ))}
          <p>
            {!report.extra
              ? 'No inactive tube makes a meaningful difference here. '
              : ''}
            Estimates use single tubes and five two-paint ratios. Close means an
            OKLab distance below 0.025. Each sampled color counts equally.
          </p>
        </>
      )}
    </section>
  )
}
