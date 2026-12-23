import { useMemo, useRef, useState } from 'react'
import { luminance8 } from '../../../lib/creative-engine/color'
import { encodeLinear, fitWithin } from '../../../lib/creative-engine/raster'
import { paintLabels, paletteColor } from '../../../lib/creative-engine/palette'
import type { DetailLevel, PixelBuffer } from '../../../lib/creative-engine/types'
import { ColorInput } from '../../shared/ColorInput'
import { useIntake, useLatestTask, useShortcuts } from '../../shared/hooks'
import { createPictureWorker } from '../../shared/pictureWorker'
import { slug, toCanvas, toPng } from '../../shared/picture'
import { printHtml, saveFile, zipFiles } from '../../shared/save'
import { Shell, viewportKeys } from '../../shared/Shell'
import { traceOptions } from '../../shared/SizeFields'
import { Check, Key, percent, plural, Section, Segmented, Select, Slider } from '../../shared/ui'
import { useExport, usePicture } from '../../shared/usePicture'
import { Viewport, type StagePointer, type View, type ViewportHandle } from '../../shared/viewport'
import type { ContrastApi } from './contrast.worker'
import { CAVEAT, edgesSvg, headline, pairsCsv, reportHtml, reportJson, segmentsPath } from './exports'
import { DEFAULT_LIMITS, DEFAULTS, hexDeltaE, hexRatio, palettePairs, suggestFix, totals, weakPairs, type InspectSettings, type Limits, type WeakPair } from './inspect'

const worker = createPictureWorker<ContrastApi>(() => new Worker(new URL('./contrast.worker.ts', import.meta.url), { type: 'module' }))
type ViewName = 'original' | 'areas' | 'gray' | 'edges'
const VIEWS: Array<{ value: ViewName; label: string }> = [{ value: 'original', label: 'Original' }, { value: 'gray', label: 'Grayscale' }, { value: 'areas', label: 'Areas' }, { value: 'edges', label: 'Edges only' }]
const WEAK = '#D61E14'
const LISTED = 40

export function App() {
  const [settings, setSettings] = useState<InspectSettings>(DEFAULTS)
  const [limits, setLimits] = useState<Limits>(DEFAULT_LIMITS)
  const [side, setSide] = useState(1024)
  const [view, setView] = useState<ViewName>('original')
  const [mark, setMark] = useState(true)
  const [group, setGroup] = useState<'places' | 'colors'>('places')
  const [selected, setSelected] = useState<string | null>(null)
  const [area, setArea] = useState<number | null>(null)
  const [colors, setColors] = useState<[string, string]>(['#767676', '#808080'])
  const [target, setTarget] = useState(1.5)
  const viewport = useRef<ViewportHandle>(null)
  const { picture, opening, failure, setFailure, open, openSample } = usePicture(() => { setSelected(null); setArea(null) })
  const { exporting, run } = useExport(setFailure)
  const { dropping, pick } = useIntake((files) => void open(files[0], files[0].name))

  const input = useMemo(() => (picture ? { picture, side, settings } : null), [picture, side, settings])
  const task = useLatestTask(async (i: NonNullable<typeof input>) => {
    const result = await (await worker.on(i.picture)).inspect(i.side, i.settings)
    setSelected(null)
    setArea(null)
    return result
  }, input, picture)
  const result = task.done?.output ?? null
  const fresh = !task.busy && task.done?.input === input
  const weak = useMemo(() => (result ? weakPairs(result, limits) : []), [result, limits])
  const sums = useMemo(() => (result ? totals(result, limits) : null), [result, limits])
  const groups = useMemo(() => (result ? palettePairs(result, limits).filter((g) => g.weakLength > 0) : []), [result, limits])

  const original = useMemo(() => (picture ? toCanvas(picture.buffer) : null), [picture])
  const gray = useMemo(() => (picture ? toCanvas(grayOf(picture.buffer)) : null), [picture])
  const areas = useMemo(() => (result ? toCanvas({ width: result.width, height: result.height, data: paintLabels(result.labels, result.palette.map(paletteColor)) }) : null), [result])
  const paths = useMemo(() => {
    if (!result) return null
    const listed = weak.flatMap((p) => p.weakSegments)
    return { all: new Path2D(segmentsPath(result.segments, result.segments.keys())), weak: new Path2D(segmentsPath(result.segments, listed)) }
  }, [result, weak])
  const keyOf = (p: { a: number; b: number }) => `${p.a}-${p.b}`
  const pair = weak.find((p) => keyOf(p) === selected) ?? result?.pairs.find((p) => keyOf(p) === selected) ?? null
  const pairPath = useMemo(() => (pair && result ? new Path2D(segmentsPath(result.segments, pair.segments)) : null), [pair, result])
  const neighbors = useMemo(() => (result && area !== null ? result.pairs.filter((p) => p.a === area || p.b === area).sort((p, q) => q.length - p.length) : []), [result, area])
  const areaMask = useMemo(() => (result && area !== null ? toCanvas(maskOf(result.regions.id, area, result.width, result.height)) : null), [result, area])

  const choose = (p: { a: number; b: number; colorA: string; colorB: string }) => {
    setSelected(keyOf(p))
    setColors([p.colorA, p.colorB])
    setTarget(limits.threshold)
  }

  const shape = picture ? fitWithin(picture.buffer.width, picture.buffer.height, side) : { width: 1, height: 1 }
  const onPointer = (p: StagePointer) => {
    if (p.phase !== 'down' || !result) return
    const x = (p.x * result.width) / shape.width
    const y = (p.y * result.height) / shape.height
    // The nearest marked edge wins over the area behind it.
    let near = 10 * p.slack
    let hit: WeakPair | null = null
    if (mark || view === 'edges') for (const w of weak) for (const s of w.weakSegments) {
      const path = result.segments[s].path
      for (let i = 0; i < path.length; i += 2) {
        const d = Math.hypot(path[i] - x, path[i + 1] - y)
        if (d < near) { near = d; hit = w }
      }
    }
    if (hit) {
      setArea(null)
      return choose(hit)
    }
    const inside = x >= 0 && y >= 0 && x < result.width && y < result.height
    const id = inside ? result.regions.id[Math.floor(y) * result.width + Math.floor(x)] : -1
    setSelected(null)
    setArea(id < 0 || id === area ? null : id)
  }

  const paintEdges = (ctx: CanvasRenderingContext2D, px: number, view: ViewName, badges: number) => {
    if (!paths) return
    ctx.lineJoin = ctx.lineCap = 'round'
    if (view === 'edges') {
      ctx.strokeStyle = '#999'
      ctx.lineWidth = 0.8 * px
      ctx.stroke(paths.all)
    }
    if (mark || view === 'edges') {
      if (view !== 'edges') {
        ctx.strokeStyle = '#fff'
        ctx.lineWidth = 4 * px
        ctx.stroke(paths.weak)
      }
      ctx.strokeStyle = WEAK
      ctx.lineWidth = 2 * px
      ctx.stroke(paths.weak)
      drawBadges(ctx, weak.slice(0, badges), px, pair ? keyOf(pair) : null)
    }
  }
  const draw = (ctx: CanvasRenderingContext2D, v: View) => {
    if (!original || !gray) return
    if (view === 'edges' || (view === 'areas' && areas)) {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, shape.width, shape.height)
    }
    if (view === 'original' || (view === 'areas' && !areas)) ctx.drawImage(original, 0, 0, shape.width, shape.height)
    if (view === 'gray') ctx.drawImage(gray, 0, 0, shape.width, shape.height)
    if (view === 'areas' && areas) ctx.drawImage(areas, 0, 0, shape.width, shape.height)
    if (!result) return
    ctx.scale(shape.width / result.width, shape.height / result.height)
    const px = result.width / shape.width / v.scale
    if (areaMask) ctx.drawImage(areaMask, 0, 0)
    paintEdges(ctx, px, view, 20)
    if (pairPath) for (const [color, width] of [['#fff', 8], ['#000', 5], ['#fff', 1.5]] as const) {
      ctx.strokeStyle = color
      ctx.lineWidth = width * px
      ctx.stroke(pairPath)
    }
  }

  const images = () => {
    const make = (base: HTMLCanvasElement, edges: boolean) => {
      const c = document.createElement('canvas')
      c.width = result!.width
      c.height = result!.height
      const ctx = c.getContext('2d')!
      ctx.drawImage(base, 0, 0, c.width, c.height)
      if (edges) {
        const px = Math.max(0.6, Math.max(c.width, c.height) / 1100)
        ctx.lineJoin = ctx.lineCap = 'round'
        for (const [color, width] of [['#fff', 4], [WEAK, 2]] as const) {
          ctx.strokeStyle = color
          ctx.lineWidth = width * px
          ctx.stroke(paths!.weak)
        }
        drawBadges(ctx, weak.slice(0, 24), px, null)
      }
      return c
    }
    return { annotated: make(original!, true), gray: make(gray!, false) }
  }
  const page = () => {
    const { annotated, gray: g } = images()
    const url = (c: HTMLCanvasElement) => {
      // JPEG has no transparency: put the picture on white first.
      const flat = document.createElement('canvas')
      flat.width = c.width
      flat.height = c.height
      const ctx = flat.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, c.width, c.height)
      ctx.drawImage(c, 0, 0)
      return flat.toDataURL('image/jpeg', 0.9)
    }
    return reportHtml(result!, weak, limits, picture!.name, { annotated: url(annotated), gray: url(g) })
  }
  const saveAll = () => run('Writing files', async () => {
    const base = `${slug(picture!.name)}-contrast`
    const { annotated, gray: g } = images()
    const files = {
      'annotated.png': await toPng(annotated), 'grayscale.png': await toPng(g), 'edges.svg': edgesSvg(result!, weak, `${picture!.name}, weak edges`),
      'pairs.csv': pairsCsv(result!, weak, limits), 'report.json': reportJson(result!, weak, limits, settings, picture!.name), 'report.html': page(),
    }
    await saveFile(`${base}.zip`, await zipFiles(Object.fromEntries(Object.entries(files).map(([n, x]) => [`${base}/${n}`, x]))))
  })

  const step = (by: number) => () => {
    if (!weak.length) return
    const at = weak.findIndex((p) => keyOf(p) === selected)
    choose(weak[at < 0 ? 0 : (at + by + weak.length) % weak.length])
    setArea(null)
  }
  useShortcuts({
    ...viewportKeys(viewport), 'mod+o': pick, 'mod+s': () => { if (fresh && result) void saveAll() },
    o: () => setView('original'), g: () => setView('gray'), a: () => setView('areas'), e: () => setView('edges'), m: () => setMark(!mark), '[': step(-1), ']': step(1),
    escape: () => { setSelected(null); setArea(null) },
  })

  const set = (patch: Partial<InspectSettings>) => setSettings((s) => ({ ...s, ...patch }))
  const limit = (patch: Partial<Limits>) => setLimits((s) => ({ ...s, ...patch }))
  const [a, b] = colors
  const ratio = hexRatio(a, b)
  const fixes = useMemo(() => suggestFix(a, b, target), [a, b, target])
  const longSide = picture ? Math.max(picture.buffer.width, picture.buffer.height) : 0
  const chip = (hex: string) => <span className="swatch" style={{ background: hex }} title={hex} />

  return (
    <Shell
      name="Contrast inspector" pitch="Find the edges that disappear" about="Contrast inspector finds where neighboring areas of a picture are too close in light and dark to read apart, and measures them where they touch."
      open={!!picture} view={view} views={VIEWS} onView={setView} file={picture?.name} onPick={pick} sampleLabel="Use the sample print" onSample={() => void openSample()}
      opening={opening} dropping={dropping} failure={failure ?? task.error} onDismiss={() => setFailure(null)} viewport={viewport}
      status={opening ? `Opening ${opening}` : exporting ?? (task.busy ? 'Measuring' : picture ? 'Up to date' : 'Ready')} busy={!!opening || !!exporting || task.busy}
      actions={<>
        <button className="btn line" onClick={() => run('Preparing page', async () => printHtml(page()))} disabled={!fresh || !result || !!exporting}>Print report</button>
        <button className="btn solid" onClick={saveAll} disabled={!fresh || !result || !!exporting} title="Save the pictures, outlines, table and report (Cmd S)">Save all files</button>
      </>}
      facts={result && <><span>Measured at {result.width} x {result.height} px</span><span>{plural(result.regions.count, 'area')}</span>{task.done && <span>{Math.round(task.done.ms)} ms</span>}</>}
      inspector={<>
        <Section title={sums ? headline(sums.weakShare, limits.threshold) : 'Limits'}>
          <Slider label="Weak under" value={limits.threshold} min={1.05} max={7} step={0.05} unit="to 1" onChange={(threshold) => { limit({ threshold }); setTarget(threshold) }} />
          <Slider label="Shortest edge" value={Math.round(limits.minLengthShare * 1000) / 10} min={0} max={50} step={0.5} unit="%" onChange={(v) => limit({ minLengthShare: v / 100 })} title="Hide pairs whose weak edge is shorter than this share of the picture's long side" />
          <Check label="Mark weak edges on the picture" checked={mark} onChange={setMark} />
          <Check label={sums ? `Count smooth fades as edges (${percent(sums.fadeShare, 0)} of lines)` : 'Count smooth fades as edges'} checked={limits.fades} onChange={(fades) => limit({ fades })} />
        </Section>

        {result && (
          <Section title="Weak edges" aside={group === 'places' ? plural(weak.length, 'pair') : plural(groups.length, 'color pair')}>
            <Segmented label="Group" wide value={group} onChange={setGroup} options={[{ value: 'places', label: 'By place' }, { value: 'colors', label: 'By color' }]} />
            {group === 'places' ? <>
              <Select label="Order" value={limits.order} onChange={(order) => limit({ order })} options={[{ value: 'length', label: 'Longest weak edge' }, { value: 'contrast', label: 'Lowest contrast' }]} />
              <table className="table"><thead><tr><th className="n">No.</th><th>Sides</th><th className="n">Contrast</th><th className="n">Weak edge</th></tr></thead><tbody>
                {weak.slice(0, LISTED).map((p) => (
                  <tr key={keyOf(p)} className="pick" aria-selected={keyOf(p) === selected} onClick={() => { setArea(null); choose(p) }}>
                    <td className="n"><button className="linkish">{p.rank}</button></td><td>{chip(p.colorA)}{chip(p.colorB)}</td><td className="n">{p.contrast.toFixed(2)}</td><td className="n">{Math.round(p.weakLength)} px</td>
                  </tr>
                ))}
              </tbody></table>
              {weak.length > LISTED && <p>{weak.length - LISTED} more are in the saved table. Raise the shortest edge to see fewer.</p>}
              {weak.length === 0 && <p>Nothing here is under the limit for long enough. Raise the limit or allow shorter edges.</p>}
            </> : <>
              <table className="table"><thead><tr><th>Colors</th><th className="n">Range</th><th className="n">Places</th><th className="n">Weak edge</th></tr></thead><tbody>
                {groups.slice(0, LISTED).map((g) => (
                  <tr key={g.a + g.b} className="pick" onClick={() => setColors([g.a, g.b])}>
                    <td>{chip(g.a)}{chip(g.b)}</td><td className="n">{g.minContrast.toFixed(1)} to {g.maxContrast.toFixed(1)}</td><td className="n">{g.places}</td><td className="n">{percent(g.weakLength / g.length, 0)}</td>
                  </tr>
                ))}
              </tbody></table>
              <p>Simplified colors, with the contrast measured on the picture wherever they touch.</p>
            </>}
          </Section>
        )}

        {result && area !== null && (
          <Section title="Chosen area" aside={percent(result.regions.area[area] / (result.width * result.height))}>
            <table className="table"><thead><tr><th>Touches</th><th className="n">Contrast</th><th className="n">Edge</th></tr></thead><tbody>
              {neighbors.slice(0, 12).map((p) => (
                <tr key={keyOf(p)} className="pick" aria-selected={keyOf(p) === selected} onClick={() => choose(p)}>
                  <td>{chip(p.a === area ? p.colorA : p.colorB)}{chip(p.a === area ? p.colorB : p.colorA)}</td><td className="n">{p.contrast.toFixed(2)}</td><td className="n">{Math.round(p.length)} px</td>
                </tr>
              ))}
            </tbody></table>
            {neighbors.length > 12 && <p>And {neighbors.length - 12} shorter edges.</p>}
          </Section>
        )}

        {picture && (
          <Section title={pair ? 'Chosen edge' : 'Compare two colors'}>
            <div className="field"><span className="label">One side</span><ColorInput label="First color" value={a} onChange={(hex) => { setSelected(null); setColors([hex, b]) }} /></div>
            <div className="field"><span className="label">Other side</span><ColorInput label="Second color" value={b} onChange={(hex) => { setSelected(null); setColors([a, hex]) }} /></div>
            <div className="duo" style={{ color: a, background: b }}><span style={{ background: a }} /></div>
            <Key rows={[
              ['Contrast', `${ratio.toFixed(2)} to 1`],
              ...(pair ? [['Along the edge', `${pair.minContrast.toFixed(2)} to ${pair.maxContrast.toFixed(2)}`] as [string, string], ['Length', `${Math.round(pair.length)} px`] as [string, string]] : []),
              ['Color difference', `${hexDeltaE(a, b).toFixed(0)} ΔE`],
            ]} />
            {ratio < limits.threshold && hexDeltaE(a, b) > 15 && <p>Close in light and dark, but the hues differ. It may read in color and vanish in black and white.</p>}
            {fixes.length > 0 && <>
              <p>To reach {target} to 1, change one side to:</p>
              {fixes.slice(0, 3).map((f) => (
                <div className="lost" key={f.side + f.direction}>
                  <button className="linkish" onClick={() => { setSelected(null); setColors(f.side === 'a' ? [f.hex, b] : [a, f.hex]) }}>{chip(f.hex)} {f.hex}, {f.side === 'a' ? 'one side' : 'other side'} {f.direction}</button>
                </div>
              ))}
            </>}
            {fixes.length === 0 && ratio < target && <p>Changing only one side cannot reach {target} to 1.</p>}
          </Section>
        )}

        <Section title="Finding areas">
          <Slider label="Colors" value={settings.colors} min={2} max={32} onChange={(v) => set({ colors: v })} />
          <Select label="Detail" value={settings.detail} onChange={(detail: DetailLevel) => set({ detail })} options={[{ value: 'crisp', label: 'Fine' }, { value: 'painterly', label: 'Medium' }, { value: 'broad', label: 'Broad' }]} />
          <Slider label="Smallest area" value={Math.round(settings.minAreaShare * 1e4) / 100} min={0} max={2} step={0.05} unit="%" onChange={(v) => set({ minAreaShare: v / 100 })} />
          <Select label="Measure at" value={side} onChange={setSide} options={traceOptions(longSide).slice(0, 3)} title="Longest side while measuring" />
          {sums && sums.simplifiedWrongShare > 0.005 && <p>The picture is simplified only to find areas. Judging by those simplified colors would get {percent(sums.simplifiedWrongShare, 0)} of the edges wrong, so contrast is measured on the original pixels.</p>}
          <p>{CAVEAT}</p>
        </Section>
      </>}
    >
      <Viewport ref={viewport} width={shape.width} height={shape.height} draw={draw} fitKey={`${picture?.id}:${side}`} onPointer={picture ? onPointer : undefined}
        label={picture ? `${VIEWS.find((v) => v.value === view)!.label} view of ${picture.name}, ${plural(weak.length, 'weak pair')}` : 'No picture open'} />
    </Shell>
  )
}

/** Numbered squares beside the weak edges. A number that would cover an earlier one is left out. */
function drawBadges(ctx: CanvasRenderingContext2D, pairs: WeakPair[], px: number, selected: string | null) {
  ctx.font = `700 ${11 * px}px "Helvetica Neue", Helvetica, Arial, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const placed: Array<{ x: number; y: number }> = []
  for (const p of pairs) {
    const { x, y } = p.anchor
    if (placed.some((q) => Math.abs(q.x - x) < 21 * px && Math.abs(q.y - y) < 17 * px)) continue
    placed.push({ x, y })
    const on = `${p.a}-${p.b}` === selected
    ctx.fillStyle = '#fff'
    ctx.fillRect(x - 10.5 * px, y - 8.5 * px, 21 * px, 17 * px)
    ctx.fillStyle = on ? '#000' : WEAK
    ctx.fillRect(x - 9.5 * px, y - 7.5 * px, 19 * px, 15 * px)
    ctx.fillStyle = '#fff'
    ctx.fillText(String(p.rank), x, y + 0.5 * px)
  }
}

/** Lightness only: a gray that has the same luminance as each color. */
function grayOf(p: PixelBuffer): PixelBuffer {
  const data = new Uint8ClampedArray(p.data)
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = encodeLinear(luminance8(data[i], data[i + 1], data[i + 2]))
  return { ...p, data }
}

/** Dims everything outside one area. */
function maskOf(id: Int32Array, area: number, width: number, height: number): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < id.length; i++) if (id[i] !== area) {
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 255
    data[i * 4 + 3] = 170
  }
  return { width, height, data }
}
