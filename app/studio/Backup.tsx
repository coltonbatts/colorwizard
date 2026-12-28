'use client'
import { useRef, useEffect, useState } from 'react'
import { canvasPictureKey, CANVAS_DRAFT_KEY } from '@/lib/paint/canvasSetup'
import { original, withImages } from '@/lib/archiveImages'
import {
  decodeArchive,
  dependencies,
  encodeArchive,
  inventory,
  label,
  limit,
  living,
  palettes,
  snapshot,
  writeVerified,
  type Archive,
  type RecordsMap,
} from '@/lib/studioArchive'
import { paletteSync } from '@/lib/store/usePaletteStore'
import { studioSync } from '@/lib/store/useStudio'
import s from './studio.module.css'
import { PIECES_KEY, parsePieces } from '@/lib/dmc/piece/storage'

function Artwork({
  src,
  name,
  id,
  records,
}: {
  src: string
  name: string
  id: string
  records: RecordsMap
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const image = new Image()
    image.onload = () => {
      const el = canvas.current
      if (!el) return
      const scale = Math.min(480 / image.width, 360 / image.height)
      el.width = Math.max(1, Math.round(image.width * scale))
      el.height = Math.max(1, Math.round(image.height * scale))
      const ctx = el.getContext('2d')
      if (!ctx) return
      ctx.drawImage(image, 0, 0, el.width, el.height)
      const piece =
        records[PIECES_KEY] &&
        parsePieces(records[PIECES_KEY]).pieces.find((p) => p.pictureKey === id)
      if (piece)
        for (const thread of piece.threads)
          for (const spot of thread.spots) {
            ctx.beginPath()
            ctx.arc(spot.x * el.width, spot.y * el.height, 6, 0, Math.PI * 2)
            ctx.fillStyle = thread.hex
            ctx.fill()
            ctx.strokeStyle = 'white'
            ctx.lineWidth = 2
            ctx.stroke()
          }
    }
    image.src = src
    return () => {
      image.onload = null
    }
  }, [src, records, id])
  return (
    <canvas
      ref={canvas}
      aria-label={'Restored preview of ' + name}
      style={{
        display: 'block',
        width: 240,
        maxWidth: '100%',
        borderRadius: 10,
        marginBottom: 8,
      }}
    />
  )
}

function ready() {
  if (
    [studioSync, paletteSync].some(
      (sync) => sync.usePhase.getState() !== 'ready',
    )
  )
    throw Error('Finish saving or resolving edits first.')
}
async function source(file: File) {
  if (file.size > limit) throw Error('Image exceeds 100 MB.')
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}
export default function Backup() {
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const [message, say] = useState('')
  const [current, setCurrent] = useState<RecordsMap>({})
  const [pictures, setPictures] = useState<RecordsMap>({})
  const [attached, attach] = useState<RecordsMap>({})
  const [preview, show] = useState<{
    file: Archive
    before: RecordsMap
  } | null>(null)
  const [choices, choose] = useState<RecordsMap>({})
  const refs = dependencies(current)
  const conflicts = preview
    ? Object.keys(preview.file.records).filter(
        (k) =>
          preview.before[k] !== undefined &&
          preview.before[k] !== preview.file.records[k],
      )
    : []
  const report = (e: unknown) =>
    fail(e instanceof Error ? e.message : 'Could not access browser storage.')
  async function load() {
    const records = snapshot(localStorage)
    setCurrent(records)
    const cached: RecordsMap = {}
    for (const key of dependencies(records).keys()) {
      const data = await original(key)
      if (data) cached[key] = data
    }
    setPictures(cached)
  }
  useEffect(() => {
    void load().catch(report)
  }, [])
  async function run(task: () => Promise<void>) {
    setBusy(true)
    fail('')
    say('')
    try {
      ready()
      await task()
    } catch (e) {
      report(e)
    } finally {
      setBusy(false)
    }
  }
  async function download() {
    const records = snapshot(localStorage)
    setCurrent(records)
    const artwork: RecordsMap = {}
    for (const [key, name] of dependencies(records)) {
      const src = attached[key] || (await original(key))
      if (!src) throw Error('Choose the original picture for ' + name + '.')
      artwork[key] = src
    }
    const text = await encodeArchive(records, artwork)
    await decodeArchive(text)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    a.download =
      'colorwizard-studio-' + new Date().toISOString().slice(0, 10) + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
    say(
      'Backup prepared · ' +
        inventory(records) +
        ' · ' +
        Object.keys(artwork).length +
        ' original pictures',
    )
  }
  async function inspect(input: File) {
    show(null)
    choose({})
    if (input.size > limit) throw Error('Backup exceeds 100 MB.')
    const file = await decodeArchive(await input.text())
    const before = snapshot(localStorage)
    if (
      Object.entries(file.records).every(([k, v]) => before[k] === v) &&
      Object.entries(file.artwork).every(([k, v]) => pictures[k] === v)
    ) {
      say('Everything in this backup is already here.')
      return
    }
    show({ file, before })
  }
  async function restore() {
    if (!preview) return
    const { file, before } = preview
    const planned = Object.fromEntries(
      Object.entries(file.records).filter(
        ([k, v]) => before[k] !== v && choices[k] !== 'keep',
      ),
    )
    const required = dependencies({ ...before, ...planned })
    const images = Object.fromEntries(
      Object.entries(file.artwork).filter(([key]) => required.has(key)),
    )
    await navigator.locks.request(living, () =>
      navigator.locks.request(palettes, async () => {
        await withImages(images, () => {
          ready()
          if (JSON.stringify(snapshot(localStorage)) !== JSON.stringify(before))
            throw Error(
              'Records changed. Select the file again to review the latest version.',
            )
          return writeVerified(localStorage, planned)
        })
      }),
    )
    studioSync.refresh()
    paletteSync.refresh()
    show(null)
    await load()
    say('Restore verified. Reopen other tabs to load the restored workbench.')
  }
  return (
    <section>
      <h2>Studio backup</h2>
      <p>
        Take your saved browser work to another device. The file includes notes
        and pictures. Keep it private. Desktop projects and device calibration
        stay on this device.
      </p>
      <fieldset disabled={busy} style={{ border: 0, padding: 0, minWidth: 0 }}>
        <div className={s.form}>
          <strong>Saved here</strong>
          <p>{inventory(current) || 'No saved records yet.'}</p>
          {[...refs].map(([key, name]) => (
            <div
              key={key}
              style={{ maxWidth: '100%', overflowWrap: 'anywhere' }}
            >
              {pictures[key] ? (
                <a
                  href={
                    '/?artwork=' +
                    key +
                    '&tool=' +
                    (current[CANVAS_DRAFT_KEY] &&
                    JSON.parse(current[CANVAS_DRAFT_KEY]).pictureKey === key
                      ? 'paint'
                      : 'thread')
                  }
                >
                  <Artwork
                    id={key}
                    src={pictures[key]}
                    name={name}
                    records={current}
                  />
                  Open {name} ↗
                </a>
              ) : (
                <label>
                  {name} ·{' '}
                  {attached[key]
                    ? 'Original verified'
                    : 'Choose original picture'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ''
                      if (file)
                        void run(async () => {
                          if ((await canvasPictureKey(file)) !== key)
                            throw Error(
                              'Choose the exact original for ' + name + '.',
                            )
                          const src = await source(file)
                          attach((old) => ({ ...old, [key]: src }))
                        })
                    }}
                  />
                </label>
              )}
            </div>
          ))}
          <button
            disabled={!Object.keys(current).length}
            onClick={() => void run(download)}
          >
            Download studio backup
          </button>
        </div>
        <h2>Restore from a file</h2>
        <p>
          Close other editing tabs first. Review the contents before restoring.
        </p>
        <div className={s.form}>
          <label>
            Studio or legacy library backup
            <input
              aria-label="Studio backup file"
              type="file"
              accept=".json"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void run(() => inspect(file))
              }}
            />
          </label>
          {preview && (
            <>
              <p>
                {inventory(preview.file.records)} ·{' '}
                {Object.keys(preview.file.artwork).length} original pictures
              </p>
              {preview.file.legacy && (
                <p>
                  Legacy file. Reopen the original pictures to see thread spots.
                  Use the library import to merge colors and pieces.
                </p>
              )}
              {conflicts.length > 0 && (
                <p>
                  Choose for each differing section. Replacing removes all
                  existing records in that section, including items missing from
                  the file. Download a backup first to keep a copy.
                </p>
              )}
              {conflicts.map((key) => (
                <label key={key}>
                  {label(key)}
                  <select
                    aria-label={label(key)}
                    value={choices[key] || ''}
                    onChange={(e) =>
                      choose({ ...choices, [key]: e.target.value })
                    }
                  >
                    <option value="">Choose…</option>
                    <option value="keep">Keep this device</option>
                    <option value="replace">Replace with backup</option>
                  </select>
                </label>
              ))}
              <button
                disabled={conflicts.some((k) => !choices[k])}
                onClick={() => void run(restore)}
              >
                Restore selected sections
              </button>
              <button onClick={() => show(null)}>Cancel</button>
            </>
          )}
        </div>
      </fieldset>
      <p role="status">{busy ? 'Checking studio…' : message}</p>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
