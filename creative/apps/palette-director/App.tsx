import { transfer } from 'comlink'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fitWithin } from '../../../lib/creative-engine/raster'
import { createWorkerSlot } from '../../../lib/workers/slot'
import { ColorInput } from '../../shared/ColorInput'
import { parseColorList } from '../../shared/colorList'
import { useIntake, useLatestTask, useShortcuts } from '../../shared/hooks'
import { openPicture, pngOf, slug, toCanvas, toPng, type OpenedPicture } from '../../shared/picture'
import { saveFile, zipFiles } from '../../shared/save'
import { Shell, viewportKeys } from '../../shared/Shell'
import { Check, Key, percent, plural, Section, Select, Slider } from '../../shared/ui'
import { samplePrint, SAMPLE_NAME, useExport } from '../../shared/usePicture'
import { Viewport, type View, type ViewportHandle } from '../../shared/viewport'
import { CLEAR_MISS, DEFAULTS, layoutSheet, MAX_COLORS, type DirectorReport, type DirectorSettings, type Weighting } from './director'
import type { DirectorApi } from './director.worker'
import { CAVEAT, paletteCss, paletteJson, paletteSvg, reportCsv } from './exports'

const worker = createWorkerSlot<DirectorApi>(() => new Worker(new URL('./director.worker.ts', import.meta.url), { type: 'module' }))
type ViewName = 'original' | 'shared' | 'own' | 'misses'
const VIEWS: Array<{ value: ViewName; label: string }> = [{ value: 'original', label: 'Originals' }, { value: 'shared', label: 'Shared palette' }, { value: 'own', label: 'Own palettes' }, { value: 'misses', label: 'Misses' }]
/** Longest side the palette is measured on. Repainted files are made from the full picture. */
const ANALYSIS_SIDE = 640
const MAX_PICTURES = 60
const SHEET = { width: 1200, gap: 16, caption: 24, band: 64 }

interface Item {
  id: number
  name: string
  fileWidth: number
  fileHeight: number
  width: number
  height: number
  image: HTMLCanvasElement
}

export function App() {
  const [items, setItems] = useState<Item[]>([])
  const [settings, setSettings] = useState<DirectorSettings>(DEFAULTS)
  const [view, setView] = useState<ViewName>('shared')
  const [selected, setSelected] = useState<number | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [shelfText, setShelfText] = useState('')
  const [useShelf, setUseShelf] = useState(false)
  const [repaints, setRepaints] = useState(true)
  const viewport = useRef<ViewportHandle>(null)
  const count = useRef(0)
  const set = useCallback((patch: Partial<DirectorSettings>) => setSettings((s) => ({ ...s, ...patch })), [])
  const { exporting, run } = useExport(setFailure)

  // Files are opened one after another; a bad one is reported and the rest still open.
  const queue = useRef(Promise.resolve())
  const addFiles = useCallback((files: Array<{ name: string; blob: Blob | Promise<Blob> }>) => {
    setFailure(null)
    queue.current = queue.current.then(async () => {
      const bad: string[] = []
      for (const [i, file] of files.entries()) {
        if (count.current >= MAX_PICTURES) {
          bad.push(`Only ${MAX_PICTURES} pictures fit in a set. ${files.length - i} were left out.`)
          break
        }
        setOpening(files.length > 1 ? `${file.name}, ${i + 1} of ${files.length}` : file.name)
        try {
          const p: OpenedPicture = await openPicture(await file.blob, file.name)
          const { width, height } = p.buffer
          const size = fitWithin(width, height, ANALYSIS_SIDE)
          const image = document.createElement('canvas')
          image.width = size.width
          image.height = size.height
          const ctx = image.getContext('2d')!
          ctx.imageSmoothingQuality = 'high'
          ctx.drawImage(toCanvas(p.buffer), 0, 0, size.width, size.height)
          await worker.get().add(p.id, transfer(p.buffer, [p.buffer.data.buffer as ArrayBuffer]), ANALYSIS_SIDE)
          count.current++
          setItems((all) => [...all, { id: p.id, name: p.name, fileWidth: p.fileWidth, fileHeight: p.fileHeight, width, height, image }])
        } catch (e) {
          bad.push(e instanceof Error ? e.message : String(e))
        }
      }
      setOpening(null)
      if (bad.length) setFailure(bad.join(' '))
    })
  }, [])
  const remove = (id: number) => {
    count.current--
    setItems((all) => all.filter((i) => i.id !== id))
    if (selected === id) setSelected(null)
    void worker.get().remove(id)
  }
  const openSample = () => addFiles([
    { name: SAMPLE_NAME, blob: samplePrint() },
    ...Object.entries(samples).map(([name, url]) => ({ name, blob: fetch(url).then((r) => r.blob()) })),
  ])
  const { dropping, pick } = useIntake((files) => addFiles(files.map((f) => ({ name: f.name, blob: f }))), true)

  const shelf = useMemo(() => parseColorList(shelfText), [shelfText])
  const ids = useMemo(() => items.map((i) => i.id), [items])
  const input = useMemo(() => (ids.length ? { ids, settings: { ...settings, shelf: useShelf && shelf.colors.length ? shelf.colors : null } } : null), [ids, settings, useShelf, shelf])
  const task = useLatestTask((i: NonNullable<typeof input>) => worker.get().analyze(i.ids, i.settings), input, null)
  const fresh = !task.busy && task.done?.input === input
  const report = input ? task.done?.output ?? null : null
  const pull = useLatestTask((i: NonNullable<typeof input>) => worker.get().pull(i.ids, i.settings), fresh && ids.length > 1 ? input : null, null, 250)
  const pulls = pull.done?.input === input ? pull.done!.output : null
  const byId = useMemo(() => new Map(report?.pictures.map((p, i) => [p.id, { report: p, index: i }])), [report])

  const paintKey = (p: { ownPalette: string[] }) => `${view}:${(view === 'own' ? p.ownPalette : report!.palette.map((c) => c.hex)).join()}`

  // Repaint in the background, a picture at a time; a newer palette abandons the older round.
  const [painted, setPainted] = useState<ReadonlyMap<number, { key: string; canvas: HTMLCanvasElement }>>(new Map())
  useEffect(() => {
    if (!report || view === 'original') return
    let current = true
    const shared = report.palette.map((c) => c.hex)
    void (async () => {
      for (const p of report.pictures) {
        const hexes = view === 'own' ? p.ownPalette : shared
        const key = paintKey(p)
        if (!hexes.length || painted.get(p.id)?.key === key) continue
        try {
          const buffer = await worker.get().paint(p.id, hexes, view === 'misses' ? CLEAR_MISS : null)
          if (!current) return
          const canvas = toCanvas(buffer)
          setPainted((m) => new Map(m).set(p.id, { key, canvas }))
        } catch {
          // The picture was removed meanwhile.
        }
      }
    })()
    return () => { current = false }
    // `painted` is only a cache here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report, view])

  const sheet = useMemo(() => layoutSheet(items.map((i) => i.width / i.height), SHEET.width, SHEET.gap, SHEET.caption), [items])
  const height = sheet.height + (sheet.height ? SHEET.band + SHEET.gap * 2 : 0)
  const drawSheet = (ctx: CanvasRenderingContext2D, mode: ViewName, px: number, choose: number | null) => {
    ctx.fillStyle = '#fff'
    ctx.fillRect(-SHEET.gap, -SHEET.gap, SHEET.width + SHEET.gap * 2, height + SHEET.gap)
    if (report) {
      let x = 0
      const spare = SHEET.width * 0.35
      for (const c of report.palette) {
        // Every color stays visible: a fixed part each, the rest by how much it is used.
        const w = spare / report.palette.length + (SHEET.width - spare) * c.usage
        ctx.fillStyle = c.hex
        ctx.fillRect(x, 0, w + 0.3, SHEET.band)
        x += w
      }
    }
    ctx.textBaseline = 'top'
    ctx.font = '16px "Helvetica Neue", Helvetica, Arial, sans-serif'
    items.forEach((item, i) => {
      const c = sheet.cells[i]
      const y = c.y + SHEET.band + SHEET.gap
      const r = byId.get(item.id)?.report
      const done = r && painted.get(item.id)?.key === paintKey(r) ? painted.get(item.id)!.canvas : null
      // Until its repaint is ready a picture is shown faded, never as another view's result.
      if (mode !== 'original' && !done) ctx.globalAlpha = 0.25
      ctx.drawImage(mode !== 'original' && done ? done : item.image, c.x, y, c.width, c.height)
      ctx.globalAlpha = 1
      if (item.id === choose) {
        ctx.lineWidth = 2 / px
        ctx.strokeStyle = '#000'
        ctx.strokeRect(c.x - 3 / px, y - 3 / px, c.width + 6 / px, c.height + 6 / px)
      }
      ctx.fillStyle = '#000'
      const miss = r ? (mode === 'own' ? r.own.mean : r.shared.mean).toFixed(1) : ''
      const room = c.width - (miss ? ctx.measureText(miss).width + 8 : 0)
      ctx.fillText(clip(ctx, item.name, room), c.x, y + c.height + 4)
      if (miss) ctx.fillText(miss, c.x + c.width - ctx.measureText(miss).width, y + c.height + 4)
    })
  }

  const lock = (hex: string, name: string, next: string) => fresh && setSettings((s) => {
    if (s.locked.some((c) => c.hex === next && next !== hex)) return s
    const at = s.locked.findIndex((c) => c.hex === hex)
    const entry = { hex: next, name }
    return { ...s, locked: at < 0 ? [...s.locked, entry] : s.locked.map((c, i) => (i === at ? entry : c)) }
  })

  const names = useMemo(() => new Map(items.map((i) => [i.id, i.name])), [items])
  const saveAll = () => run('Writing files', async () => {
    // Everything below comes from one fresh analysis, not from what happens to be on screen.
    const s = input!.settings
    const result: DirectorReport = await worker.get().analyze(input!.ids, s)
    const weights = ids.length > 1 ? await worker.get().pull(input!.ids, s) : null
    const files: Record<string, string | Uint8Array> = {
      'palette.json': paletteJson(result, names, weights, s), 'palette.css': paletteCss(result), 'palette.svg': paletteSvg(result, 'Shared'),
      'palette.png': await svgPng(paletteSvg(result, 'Shared')), 'report.csv': reportCsv(result, names, weights),
    }
    const hexes = result.palette.map((c) => c.hex)
    const canvases = new Map<number, HTMLCanvasElement>()
    const used = new Set<string>()
    for (const [i, item] of items.entries()) {
      canvases.set(item.id, toCanvas(await worker.get().paint(item.id, hexes, null)))
      if (repaints) {
        let name = slug(item.name)
        for (let k = 2; used.has(name); k++) name = `${slug(item.name)}-${k}`
        used.add(name)
        files[`repainted/${String(i + 1).padStart(2, '0')}-${name}.png`] = await pngOf(await worker.get().paintFull(item.id, hexes))
      }
    }
    files['contact-sheet.png'] = await sheetPng(items, sheet.cells, height, canvases, result)
    await saveFile('palette-director.zip', await zipFiles(Object.fromEntries(Object.entries(files).map(([n, b]) => [`palette-director/${n}`, b]))))
  })

  useShortcuts({
    ...viewportKeys(viewport), 'mod+o': pick, 'mod+s': () => { if (fresh) void saveAll() },
    o: () => setView('original'), s: () => setView('shared'), i: () => setView('own'), m: () => setView('misses'),
  })

  const chosen = selected === null ? null : items.find((i) => i.id === selected) ?? null
  const chosenReport = chosen && byId.get(chosen.id)
  const worst = report && [...report.pictures].sort((a, b) => b.shared.mean - a.shared.mean)[0]
  const strongest = pulls && pulls.length ? pulls.indexOf(Math.max(...pulls)) : -1

  return (
    <Shell
      name="Palette director" pitch="Find one palette for a set of pictures" about="Palette director picks colors that serve the whole set, shows what each picture gives up, and repaints them all to match."
      open={items.length > 0} view={view} views={VIEWS} onView={setView} pickLabel={items.length ? 'Add pictures' : 'Open pictures'} onPick={pick} sampleLabel="Use the sample set" onSample={openSample}
      opening={opening} dropping={dropping} failure={failure ?? task.error} onDismiss={() => setFailure(null)} viewport={viewport}
      status={opening ? `Opening ${opening}` : exporting ?? (task.busy ? 'Updating' : items.length ? 'Up to date' : 'Ready')} busy={!!opening || !!exporting || task.busy}
      actions={<button className="btn solid" onClick={saveAll} disabled={!fresh || !!exporting} title="Save the palette, report, contact sheet and repainted pictures (Cmd S)">Save all files</button>}
      facts={<>{items.length > 0 && <span>{plural(items.length, 'picture')}</span>}{task.done && items.length > 0 && <span>Chosen in {Math.round(task.done.ms)} ms</span>}{items.length > 0 && <span>Measured at {ANALYSIS_SIDE} px, repainted at full size</span>}</>}
      inspector={<>
        <Section title="Palette" aside={report ? `Average miss ${report.all.mean.toFixed(1)} ΔE` : undefined}>
          <Slider label="Colors" value={settings.size} min={Math.max(1, settings.locked.length)} max={MAX_COLORS} onChange={(size) => set({ size })} />
          {report && <table className="table inks"><thead><tr><th>Color</th><th>Name</th><th className="n">Used</th><th>Lock</th></tr></thead><tbody>
            {report.palette.map((c) => (
              <tr key={c.hex}>
                <td><ColorInput label={`Color of ${c.name}`} value={c.hex} onChange={(hex) => lock(c.hex, c.locked ? c.name : '', hex)} /></td>
                <td>{c.name}</td>
                <td className="n">{percent(c.usage)}</td>
                <td><label className="check"><input type="checkbox" aria-label={`Lock ${c.name}, ${c.hex}`} checked={settings.locked.some((l) => l.hex === c.hex)} onChange={(e) => (e.target.checked ? lock(c.hex, /^Color \d+$/.test(c.name) ? '' : c.name, c.hex) : setSettings((s) => ({ ...s, locked: s.locked.filter((l) => l.hex !== c.hex) })))} /></label></td>
              </tr>
            ))}
          </tbody></table>}
          {report && report.palette.length < settings.size && <p>Only {plural(report.palette.length, 'color')} {report.palette.length === 1 ? 'is' : 'are'} of any use here.</p>}
        </Section>

        {report && (
          <Section title="Pictures" aside="Average miss, ΔE">
            <Select label="Count by" value={settings.weighting} onChange={(weighting: Weighting) => set({ weighting })} options={[{ value: 'equal', label: 'Every picture the same' }, { value: 'area', label: 'Size in pixels' }, { value: 'manual', label: 'My own weights' }]} />
            <table className="table">
              <thead><tr><th>Picture</th>{settings.weighting === 'manual' && <th className="n">Weight</th>}<th className="n">Own</th><th className="n">Shared</th><th className="n" title="How much better the others would do if this picture had no say">Pull</th></tr></thead>
              <tbody>{items.map((item) => {
                const r = byId.get(item.id)
                return (
                  <tr key={item.id} className="pick" aria-selected={item.id === selected} onClick={() => setSelected(item.id)}>
                    <td className="name"><button className="linkish" title={item.name} onClick={() => setSelected(item.id)}>{item.name}</button></td>
                    {settings.weighting === 'manual' && <td className="n" onClick={(e) => e.stopPropagation()}><input className="num" type="number" min={0} max={100} step={0.5} aria-label={`Weight of ${item.name}`} value={settings.weights[item.id] ?? 1} onChange={(e) => set({ weights: { ...settings.weights, [item.id]: Math.min(100, Math.max(0, Number(e.target.value) || 0)) } })} /></td>}
                    <td className="n">{r?.report.own.mean.toFixed(1)}</td>
                    <td className="n">{r?.report.shared.mean.toFixed(1)}</td>
                    <td className="n">{r && pulls ? signed(pulls[r.index]) : ''}</td>
                  </tr>
                )
              })}</tbody>
            </table>
            {worst && items.length > 1 && <p>{names.get(worst.id)} is served worst.{strongest >= 0 && pulls![strongest] >= 0.5 ? ` ${items[strongest]?.id === worst.id ? 'It also' : items[strongest]?.name} pulls the palette hardest: without it the others would miss by ${pulls![strongest].toFixed(1)} less.` : ''}</p>}
            <p>Own is the best this many colors could do for that picture alone. Pull is what it costs the others.</p>
          </Section>
        )}

        {chosen && chosenReport && (
          <Section title={chosen.name}>
            <Key rows={[
              ['Half of it misses by less than', `${chosenReport.report.shared.median.toFixed(1)} ΔE`],
              ['Worst twentieth misses by over', `${chosenReport.report.shared.p95.toFixed(1)} ΔE`],
              [`Clearly off, over ${CLEAR_MISS} ΔE`, percent(chosenReport.report.shared.missShare)],
              ['Say in the palette', percent(chosenReport.report.weight)],
              ['File', `${chosen.fileWidth} x ${chosen.fileHeight} px`],
            ]} />
            <Bars label="Dark to light" values={chosenReport.report.lightness} />
            <Bars label="Gray to vivid" values={chosenReport.report.chroma} />
            {chosenReport.report.lost.length > 0 && <>
              <p>Colors it loses:</p>
              <ul className="lost">{chosenReport.report.lost.map((l) => <li key={l.hex}><span className="swatch" style={{ background: l.hex }} /> {l.hex}, {percent(l.share)} of it, {l.deltaE.toFixed(0)} ΔE away</li>)}</ul>
            </>}
            <button className="btn line wide" style={{ marginTop: 8 }} onClick={() => remove(chosen.id)}>Remove from the set</button>
          </Section>
        )}

        <Section title="My colors">
          <textarea aria-label="My colors, one per line" rows={3} spellCheck={false} placeholder={'Brick #9C4A33\nBone #E8E0D0'} value={shelfText} onChange={(e) => { setShelfText(e.target.value); if (!shelfText && e.target.value) setUseShelf(true) }} />
          <Check label={`Choose only from this list${shelf.colors.length ? ` of ${shelf.colors.length}` : ''}`} checked={useShelf} disabled={!shelf.colors.length} onChange={setUseShelf} />
          {shelf.bad.length > 0 && <p className="alert">No hex color in: {shelf.bad.slice(0, 3).join(', ')}</p>}
          <p>Without a list, colors are found in the pictures themselves.</p>
        </Section>

        <Section title="Files">
          <Check label="Include every picture repainted, full size" checked={repaints} onChange={setRepaints} />
          <p>{CAVEAT}</p>
        </Section>
      </>}
    >
      <Viewport ref={viewport} width={SHEET.width} height={Math.max(1, height)} draw={(ctx, v: View) => { if (items.length) drawSheet(ctx, view, v.scale, selected) }} fitKey={ids.join()} label={`Contact sheet, ${plural(items.length, 'picture')}`}
        onPointer={(p) => {
          const y = p.y - SHEET.band - SHEET.gap
          const at = sheet.cells.findIndex((c) => p.x >= c.x && p.x <= c.x + c.width && y >= c.y && y <= c.y + c.height)
          if (p.phase === 'down') setSelected(at < 0 ? null : items[at].id)
        }} />
    </Shell>
  )
}

const samples: Record<string, string> = {
  'landscape.png': new URL('../../../lib/paint/plan/fixtures/landscape.png', import.meta.url).href,
  'sunset.png': new URL('../../../lib/paint/plan/fixtures/sunset.png', import.meta.url).href,
  'still-life.png': new URL('../../../lib/paint/plan/fixtures/still-life-muted.png', import.meta.url).href,
  'interior.png': new URL('../../../lib/paint/plan/fixtures/interior-warm.png', import.meta.url).href,
  'fruit.png': new URL('../../../lib/paint/plan/fixtures/fruit-saturated.png', import.meta.url).href,
}

const signed = (v: number) => (Math.abs(v) < 0.05 ? '0.0' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`)

function clip(ctx: CanvasRenderingContext2D, text: string, room: number) {
  if (ctx.measureText(text).width <= room) return text
  let n = text.length
  while (n > 1 && ctx.measureText(`${text.slice(0, n)}…`).width > room) n--
  return `${text.slice(0, n)}…`
}

function Bars({ label, values }: { label: string; values: number[] }) {
  const max = Math.max(...values, 0.01)
  return (
    <div className="field bars"><span className="label">{label}</span>
      <svg viewBox="0 0 100 24" preserveAspectRatio="none" role="img" aria-label={`${label}: ${values.map((v) => percent(v, 0)).join(', ')}`}>
        {values.map((v, i) => <rect key={i} x={i * 10} width={9} y={24 - (v / max) * 24} height={(v / max) * 24} />)}
      </svg>
    </div>
  )
}

async function svgPng(svg: string): Promise<Uint8Array> {
  const image = new Image()
  image.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    await image.decode()
    const canvas = document.createElement('canvas')
    const k = 1600 / image.width
    canvas.width = 1600
    canvas.height = Math.round(image.height * k)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await toPng(canvas)
  } finally {
    URL.revokeObjectURL(image.src)
  }
}

/** The set twice, original beside shared palette, with the palette on top. */
async function sheetPng(items: Item[], cells: Array<{ x: number; y: number; width: number; height: number }>, height: number, repainted: Map<number, HTMLCanvasElement>, report: DirectorReport): Promise<Uint8Array> {
  const k = 1.5
  const m = 24
  const canvas = document.createElement('canvas')
  canvas.width = Math.round((SHEET.width * 2 + m * 3) * k)
  canvas.height = Math.round((height + m * 2) * k)
  const ctx = canvas.getContext('2d')!
  ctx.scale(k, k)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const full = SHEET.width * 2 + m
  report.palette.forEach((c, i) => {
    ctx.fillStyle = c.hex
    ctx.fillRect(m + (full / report.palette.length) * i, m, full / report.palette.length + 0.3, SHEET.band)
  })
  ctx.font = '16px "Helvetica Neue", Helvetica, Arial, sans-serif'
  ctx.textBaseline = 'top'
  items.forEach((item, i) => {
    const c = cells[i]
    const y = m + SHEET.band + SHEET.gap + c.y
    const r = report.pictures.find((p) => p.id === item.id)!
    for (const [side, image] of [item.image, repainted.get(item.id)!].entries()) {
      const x = m + side * (SHEET.width + m) + c.x
      ctx.drawImage(image, x, y, c.width, c.height)
      ctx.fillStyle = '#000'
      ctx.fillText(clip(ctx, side ? `Average miss ${r.shared.mean.toFixed(1)} ΔE` : item.name, c.width), x, y + c.height + 4)
    }
  })
  return toPng(canvas)
}
