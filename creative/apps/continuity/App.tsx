import { transfer } from 'comlink'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isConvexQuad, type Quad } from '../../../lib/creative-engine/transform'
import { createWorkerSlot } from '../../../lib/workers/slot'
import { useIntake, useLatestTask, useShortcuts } from '../../shared/hooks'
import { openPicture, slug, toCanvas, toPng, type OpenedPicture } from '../../shared/picture'
import { printHtml, saveFile, zipFiles } from '../../shared/save'
import { Shell, viewportKeys } from '../../shared/Shell'
import { traceOptions } from '../../shared/SizeFields'
import { Check, Key, NumberField, percent, Section, Segmented, Select, Slider } from '../../shared/ui'
import { samplePrint, useExport } from '../../shared/usePicture'
import { Viewport, type StagePointer, type View, type ViewportHandle } from '../../shared/viewport'
import { DEFAULT_TOLERANCES, measureBase, MIN_VALID, NO_MOVE, parseSetup, placedCorners, setupJson, UNIT_CORNERS, withLimits, type Alignment, type BaseStats, type Region, type Tolerances } from './continuity'
import type { ContinuityApi } from './continuity.worker'
import { CAVEAT, headline, regionsCsv, reportHtml, signed } from './exports'
import { overlayColors, paintOverlay, type OverlayName } from './overlay'

const worker = createWorkerSlot<ContinuityApi>(() => new Worker(new URL('./continuity.worker.ts', import.meta.url), { type: 'module' }))
type ViewName = 'side' | 'wipe' | 'blend' | 'flicker' | OverlayName
const VIEWS: Array<{ value: ViewName; label: string }> = [
  { value: 'side', label: 'Side by side' }, { value: 'wipe', label: 'Wipe' }, { value: 'blend', label: 'Blend' }, { value: 'flicker', label: 'Flicker' },
  { value: 'brightness', label: 'Brightness' }, { value: 'direction', label: 'Lighter or darker' }, { value: 'color', label: 'Color' }, { value: 'zebra', label: 'Zebra' },
]
const isOverlay = (v: ViewName): v is OverlayName => v === 'brightness' || v === 'direction' || v === 'color' || v === 'zebra'
const describe = (v: OverlayName, t: Tolerances, full: number) => ({
  brightness: `Red is a difference in brightness, solid at ${full} L* or more.`,
  color: `Red is a difference in color, brightness included, solid at ${full} ΔE or more.`,
  direction: `Orange is lighter in the comparison, blue is darker, solid at ${full} L* or more.`,
  zebra: `Stripes mark more than ${t.lightness} L*: orange where the comparison is lighter, blue where it is darker.`,
})[v] + ' Gray hatching was not compared.'
const GAP = 0.02

type Which = 'reference' | 'comparison'

export function App() {
  const [frames, setFrames] = useState<Record<Which, OpenedPicture | null>>({ reference: null, comparison: null })
  const [opening, setOpening] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [alignment, setAlignment] = useState<Alignment>(NO_MOVE)
  const [regions, setRegions] = useState<Region[]>([])
  const [tolerances, setTolerances] = useState<Tolerances>(DEFAULT_TOLERANCES)
  const [selected, setSelected] = useState<number | null>(null)
  const [view, setView] = useState<ViewName>('direction')
  const [tool, setTool] = useState<'look' | 'region' | 'corners'>('look')
  const [side, setSide] = useState(1024)
  const [full, setFull] = useState(15)
  const [wipe, setWipe] = useState(0.5)
  const [blend, setBlend] = useState(0.5)
  const [rate, setRate] = useState(1)
  const [showB, setShowB] = useState(false)
  const [refineNote, setRefineNote] = useState<string | null>(null)
  const [refining, setRefining] = useState(false)
  const viewport = useRef<ViewportHandle>(null)
  const target = useRef<Which | null>(null)
  const token = useRef(0)
  const { exporting, run } = useExport(setFailure)
  const { reference, comparison } = frames

  /** The first file fills whichever frame is empty, reference first; a second one fills the other. */
  const open = useCallback(async (files: Array<{ name: string; blob: Blob | Promise<Blob> }>) => {
    const mine = ++token.current
    setFailure(null)
    const wanted = target.current
    target.current = null
    try {
      const next: Array<[Which, OpenedPicture]> = []
      for (const [i, f] of files.slice(0, 2).entries()) {
        setOpening(f.name)
        const which: Which = files.length > 1 ? (i === 0 ? 'reference' : 'comparison') : wanted ?? (framesNow.current.reference ? 'comparison' : 'reference')
        const picture = await openPicture(await f.blob, f.name)
        if (mine !== token.current) return
        next.push([which, picture])
      }
      for (const [which, p] of next) {
        const copy = { ...p.buffer, data: p.buffer.data.slice() }
        await worker.get().open(which, transfer(copy, [copy.data.buffer]))
      }
      setRefineNote(null)
      setFrames((all) => ({ ...all, ...Object.fromEntries(next) }))
    } catch (e) {
      if (mine === token.current) setFailure(e instanceof Error ? e.message : String(e))
    } finally {
      if (mine === token.current) setOpening(null)
    }
  }, [])
  const framesNow = useRef(frames)
  framesNow.current = frames
  const { dropping, pick } = useIntake((files) => {
    const setup = files.find((f) => f.name.endsWith('.json'))
    if (setup) void loadSetup(setup)
    else void open(files.map((f) => ({ name: f.name, blob: f })))
  }, true)
  const pickFor = (which: Which) => () => { target.current = which; pick() }

  const loadSetup = async (file: Blob) => {
    try {
      const s = parseSetup(await file.text())
      setAlignment(s.alignment)
      setRegions(s.regions)
      setTolerances(s.tolerances)
      setSelected(null)
      setFailure(null)
    } catch (e) {
      setFailure(e instanceof Error ? e.message : String(e))
    }
  }

  const input = useMemo(() => (reference && comparison ? { reference, comparison, side, alignment } : null), [reference, comparison, side, alignment])
  const source = useMemo(() => [reference, comparison], [reference, comparison])
  const task = useLatestTask((i: NonNullable<typeof input>) => worker.get().compare(i.side, i.alignment), input, source, 30)
  const result = task.done?.output ?? null
  const fresh = !task.busy && task.done?.input === input
  const whole = useMemo(() => (result ? withLimits(result.base, result.reference, result.aligned, tolerances) : null), [result, tolerances])
  // Renaming an area or moving a limit must not measure everything again.
  const bases = useMemo(() => new Map<string, BaseStats>(), [result]) // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo(() => (result ? regions.map((region) => {
    const key = [region.x, region.y, region.width, region.height].join()
    const base = bases.get(key) ?? measureBase(result.reference, result.aligned, region)
    bases.set(key, base)
    return { region, stats: withLimits(base, result.reference, result.aligned, tolerances, region) }
  }) : []), [result, bases, regions, tolerances])

  const a = useMemo(() => (result ? toCanvas(result.reference) : reference ? toCanvas(reference.buffer) : null), [result, reference])
  const b = useMemo(() => (result ? toCanvas(result.aligned.picture) : null), [result])
  const overlay = useMemo(() => (result && isOverlay(view) ? toCanvas(paintOverlay(result.reference, result.aligned, view, tolerances, full)) : null), [result, view, tolerances, full])

  useEffect(() => {
    if (view !== 'flicker' || !result) return
    const timer = setInterval(() => setShowB((v) => !v), 500 / rate)
    return () => clearInterval(timer)
  }, [view, rate, result])

  // Content units: the reference frame is 1000 wide.
  const W = 1000
  const H = reference ? (W * reference.buffer.height) / reference.buffer.width : 562
  const isSide = view === 'side'
  const second = W * (1 + GAP)

  const [draft, setDraft] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const grabbed = useRef<number | null>(null)
  const corners = alignment.mode === 'corners' ? alignment.corners : null
  const unit = (p: StagePointer) => ({ x: ((isSide && p.x > W ? p.x - second : p.x) / W), y: p.y / H })
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  const onPointer = (p: StagePointer): boolean | void => {
    const at = unit(p)
    if (tool === 'corners' && corners) {
      if (p.phase === 'down') {
        const near = corners.map((c) => Math.hypot((c.x - at.x) * W, (c.y - at.y) * H))
        const i = near.indexOf(Math.min(...near))
        grabbed.current = near[i] < 14 * p.slack ? i : null
        return grabbed.current !== null
      }
      if (p.phase === 'move' && grabbed.current !== null) {
        const next = corners.map((c, i) => (i === grabbed.current ? { x: Math.min(3, Math.max(-2, at.x)), y: Math.min(3, Math.max(-2, at.y)) } : c)) as unknown as Quad
        if (isConvexQuad(next)) setAlignment((s) => ({ ...s, corners: next }))
      }
      return
    }
    if (tool === 'region') {
      if (p.phase === 'down') {
        setDraft({ x0: clamp(at.x), y0: clamp(at.y), x1: clamp(at.x), y1: clamp(at.y) })
        return true
      }
      if (p.phase === 'move') setDraft((d) => d && { ...d, x1: clamp(at.x), y1: clamp(at.y) })
      if (p.phase === 'up') {
        setDraft(null)
        if (!draft) return
        const r = { x: Math.min(draft.x0, draft.x1), y: Math.min(draft.y0, draft.y1), width: Math.abs(draft.x1 - draft.x0), height: Math.abs(draft.y1 - draft.y0) }
        if (r.width * W < 6 * p.slack || r.height * H < 6 * p.slack) return
        const id = Math.max(0, ...regions.map((x) => x.id)) + 1
        setRegions((all) => [...all, { id, name: `Region ${id}`, ...r }])
        setSelected(id)
      }
      return
    }
    if (view === 'wipe' && (p.phase === 'down' || p.phase === 'move')) {
      if (p.phase === 'down' && Math.abs(p.x - wipe * W) > 16 * p.slack) return
      setWipe(clamp(at.x))
      return true
    }
    if (p.phase === 'down') {
      const hit = [...regions].reverse().find((r) => at.x >= r.x && at.x <= r.x + r.width && at.y >= r.y && at.y <= r.y + r.height)
      setSelected(hit?.id ?? null)
    }
  }

  const draw = (ctx: CanvasRenderingContext2D, v: View) => {
    if (!a) return
    const px = 1 / v.scale
    if (isSide || !b) {
      ctx.drawImage(a, 0, 0, W, H)
      if (b) ctx.drawImage(b, second, 0, W, H)
    } else if (overlay) ctx.drawImage(overlay, 0, 0, W, H)
    else if (view === 'flicker') ctx.drawImage(showB ? b : a, 0, 0, W, H)
    else {
      ctx.drawImage(a, 0, 0, W, H)
      ctx.save()
      if (view === 'wipe') {
        ctx.beginPath()
        ctx.rect(wipe * W, 0, W, H)
        ctx.clip()
        ctx.clearRect(wipe * W, 0, W, H)
      } else ctx.globalAlpha = blend
      ctx.drawImage(b, 0, 0, W, H)
      ctx.restore()
      if (view === 'wipe') {
        ctx.fillStyle = '#fff'
        ctx.fillRect(wipe * W - 1.5 * px, 0, 3 * px, H)
        ctx.fillStyle = '#000'
        ctx.fillRect(wipe * W - 0.5 * px, 0, px, H)
        ctx.fillRect(wipe * W - 5 * px, H / 2 - 14 * px, 10 * px, 28 * px)
      }
    }
    for (const offset of isSide && b ? [0, second] : [0]) drawRegions(ctx, regions, W, H, offset, px, selected)
    if (draft) {
      ctx.strokeStyle = '#000'
      ctx.lineWidth = 1.5 * px
      ctx.strokeRect(draft.x0 * W, draft.y0 * H, (draft.x1 - draft.x0) * W, (draft.y1 - draft.y0) * H)
    }
    if (tool === 'corners' && corners) {
      const left = isSide ? second : 0
      ctx.beginPath()
      corners.forEach((c, i) => (i ? ctx.lineTo(left + c.x * W, c.y * H) : ctx.moveTo(left + c.x * W, c.y * H)))
      ctx.closePath()
      for (const [color, width] of [['#fff', 3.5], ['#000', 1.5]] as const) {
        ctx.strokeStyle = color
        ctx.lineWidth = width * px
        ctx.stroke()
      }
      for (const c of corners) {
        ctx.fillStyle = '#fff'
        ctx.fillRect(left + c.x * W - 6 * px, c.y * H - 6 * px, 12 * px, 12 * px)
        ctx.strokeRect(left + c.x * W - 6 * px, c.y * H - 6 * px, 12 * px, 12 * px)
      }
    }
  }

  const refine = async () => {
    if (!input || refining) return
    setRefining(true)
    setRefineNote(null)
    try {
      const from = alignment
      const r = await worker.get().refine({ ...from, mode: 'move' })
      // Something else was changed while it searched: that wins.
      if (framesNow.current.reference !== input.reference || framesNow.current.comparison !== input.comparison) return
      setAlignment((now) => (now === from ? r.alignment : now))
      setRefineNote(r.after > r.before + 0.001 ? `Pattern match went from ${percent(Math.max(0, r.before), 0)} to ${percent(Math.max(0, r.after), 0)}. Check it with Wipe or Flicker.` : 'No better fit nearby. Line it up roughly by hand, then try again.')
    } catch (e) {
      setFailure(e instanceof Error ? e.message : String(e))
    } finally {
      setRefining(false)
    }
  }

  const pictures = () => {
    const r = result!.reference
    const name: OverlayName = isOverlay(view) ? view : 'direction'
    const annotated = document.createElement('canvas')
    annotated.width = r.width
    annotated.height = r.height
    const ctx = annotated.getContext('2d')!
    ctx.drawImage(toCanvas(paintOverlay(r, result!.aligned, name, tolerances, full)), 0, 0)
    drawRegions(ctx, regions, r.width, r.height, 0, Math.max(1, r.width / 1000), null)
    const pair = document.createElement('canvas')
    const gap = Math.round(r.width * GAP)
    pair.width = r.width * 2 + gap
    pair.height = r.height
    const p = pair.getContext('2d')!
    p.fillStyle = '#fff'
    p.fillRect(0, 0, pair.width, pair.height)
    p.drawImage(a!, 0, 0)
    p.drawImage(b!, r.width + gap, 0)
    return { annotated, pair, text: describe(name, tolerances, full) }
  }
  const report = () => {
    const { annotated, pair, text } = pictures()
    const r = result!.reference
    return reportHtml({ reference: reference!.name, comparison: comparison!.name, whole: whole!, rows, tolerances, overlay: text, working: `${r.width} x ${r.height} px`, images: { sideBySide: pair.toDataURL('image/jpeg', 0.88), annotated: annotated.toDataURL('image/jpeg', 0.88) } })
  }
  const setup = () => setupJson({ alignment, regions, tolerances }, { reference: reference?.name, comparison: comparison?.name, comparedAt: result ? [result.reference.width, result.reference.height] : null, note: CAVEAT })
  const saveAll = () => run('Writing files', async () => {
    const { annotated, pair } = pictures()
    const base = `${slug(comparison!.name)}-continuity`
    const files = {
      'annotated.png': await toPng(annotated), 'side-by-side.png': await toPng(pair), 'regions.csv': regionsCsv([{ region: null, stats: whole! }, ...rows], tolerances),
      'setup.json': setup(), 'report.html': report(),
    }
    await saveFile(`${base}.zip`, await zipFiles(Object.fromEntries(Object.entries(files).map(([n, x]) => [`${base}/${n}`, x]))))
  })

  const move = (patch: Partial<Alignment>) => { setRefineNote(null); setAlignment((s) => ({ ...s, ...patch })) }
  const nudge = (dx: number, dy: number) => () => { if (reference && alignment.mode === 'move') move({ dx: alignment.dx + dx / reference.buffer.width, dy: alignment.dy + dy / reference.buffer.height }) }
  useShortcuts({
    ...viewportKeys(viewport), 'mod+o': pick, 'mod+s': () => { if (fresh && whole) void saveAll() },
    s: () => setView('side'), w: () => setView('wipe'), b: () => setView('blend'), f: () => setView('flicker'), d: () => setView('direction'), z: () => setView('zebra'), c: () => setView('color'),
    r: () => setTool(tool === 'region' ? 'look' : 'region'), escape: () => { setTool('look'); setDraft(null) },
    arrowleft: nudge(-1, 0), arrowright: nudge(1, 0), arrowup: nudge(0, -1), arrowdown: nudge(0, 1),
  })

  const px = (v: number, size: number) => Math.round(v * size * 10) / 10
  const w = reference?.buffer.width ?? 1
  const h = reference?.buffer.height ?? 1
  const chosen = rows.find((r) => r.region.id === selected)
  const toCorners = () => {
    const placed = alignment.mode === 'corners' ? alignment.corners : reference && comparison ? placedCorners(reference.buffer, comparison.buffer, alignment) : null
    move({ mode: 'corners', corners: placed ?? UNIT_CORNERS })
    setTool('corners')
  }

  return (
    <Shell
      name="Continuity" pitch="See and measure what changed between two frames" about="Continuity lines up a comparison frame with a reference, then shows where it is lighter, darker or a different color, with numbers for the areas you name."
      open={!!reference} view={view} views={VIEWS} onView={setView} pickLabel={reference ? 'Open' : 'Open two frames'} onPick={pick} sampleLabel="Use the sample pair" onSample={() => void samplePair().then(open)}
      opening={opening} dropping={dropping} failure={failure ?? task.error} onDismiss={() => setFailure(null)} viewport={viewport}
      status={opening ? `Opening ${opening}` : exporting ?? (refining ? 'Finding the best fit' : task.busy ? 'Updating' : !reference ? 'Ready' : comparison ? 'Up to date' : 'Open a comparison frame')} busy={!!opening || !!exporting || task.busy || refining}
      actions={<>
        <button className="btn line" onClick={() => run('Preparing page', async () => printHtml(report()))} disabled={!fresh || !whole || !!exporting}>Print report</button>
        <button className="btn solid" onClick={saveAll} disabled={!fresh || !whole || !!exporting} title="Save the pictures, table, report and setup (Cmd S)">Save all files</button>
      </>}
      facts={result && <><span>Compared at {result.reference.width} x {result.reference.height} px</span>{task.done && <span>{Math.round(task.done.ms)} ms</span>}</>}
      inspector={<>
        <Section title="Frames">
          {(['reference', 'comparison'] as const).map((which) => (
            <div className="field" key={which}>
              <span className="label">{which === 'reference' ? 'Reference' : 'Comparison'}</span>
              <button className="linkish name" onClick={pickFor(which)} title={frames[which]?.name}>{frames[which]?.name ?? 'Open a file'}</button>
            </div>
          ))}
          <Select label="Compare at" value={side} onChange={setSide} options={traceOptions(Math.max(w, h)).slice(0, 3)} title="Longest side of the comparison" />
          {result && result.aligned.enlarged > 1.05 && <p className="alert">The comparison is enlarged {result.aligned.enlarged.toFixed(1)} times to match, so fine detail will differ.</p>}
        </Section>

        {whole && (
          <Section title={headline(whole)}>
            {whole.validShare > 0 ? <Key rows={[
              ['Reference and comparison', `${whole.lightnessA.toFixed(1)} and ${whole.lightnessB.toFixed(1)} L*`],
              ['Average color difference', `${whole.meanDeltaE.toFixed(1)} ΔE`],
              [`Brightness off by over ${tolerances.lightness}`, percent(whole.overLightness)],
              [`Color off by over ${tolerances.color}`, percent(whole.overColor)],
              ['Frame compared', percent(whole.validShare)],
            ]} /> : <p>Reset the alignment, or move the comparison back over the reference.</p>}
          </Section>
        )}

        {comparison && (
          <Section title="Line up" aside={<button className="linkish" onClick={() => { move(NO_MOVE); setTool('look') }}>Reset</button>}>
            <Segmented label="Line up by" wide value={alignment.mode} onChange={(mode) => (mode === 'corners' ? toCorners() : (move({ mode }), setTool('look')))} options={[{ value: 'move', label: 'Move, scale, turn' }, { value: 'corners', label: 'Four corners' }]} />
            {alignment.mode === 'move' ? <>
              <NumberField label="Right" value={px(alignment.dx, w)} min={-w} max={w} step={1} unit="px" onChange={(v) => move({ dx: v / w })} />
              <NumberField label="Down" value={px(alignment.dy, h)} min={-h} max={h} step={1} unit="px" onChange={(v) => move({ dy: v / h })} />
              <NumberField label="Scale" value={Math.round(alignment.scale * 1e4) / 100} min={10} max={1000} step={0.1} unit="%" onChange={(v) => move({ scale: v / 100 })} />
              <NumberField label="Turn" value={Math.round(alignment.degrees * 100) / 100} min={-180} max={180} step={0.1} unit="°" onChange={(degrees) => move({ degrees })} />
              <button className="btn line wide" onClick={() => void refine()} disabled={refining}>Find the best fit nearby</button>
              {refineNote && <p>{refineNote}</p>}
            </> : <>
              <Check label="Show corner handles" checked={tool === 'corners'} onChange={(v) => setTool(v ? 'corners' : 'look')} />
              <p>Drag each corner of the comparison until the frames meet.</p>
            </>}
          </Section>
        )}

        {result && (
          <Section title="View">
            {view === 'blend' && <Slider label="Comparison" value={Math.round(blend * 100)} min={0} max={100} unit="%" onChange={(v) => setBlend(v / 100)} />}
            {view === 'flicker' && <Slider label="Times a second" value={rate} min={0.5} max={3} step={0.5} onChange={setRate} />}
            {view === 'wipe' && <Slider label="Divider" value={Math.round(wipe * 100)} min={0} max={100} unit="%" onChange={(v) => setWipe(v / 100)} />}
            {isOverlay(view) && <>
              {view !== 'zebra' && <Slider label="Solid color at" value={full} min={1} max={60} unit={view === 'color' ? 'ΔE' : 'L*'} onChange={setFull} />}
              <div className="legend" style={{ background: `linear-gradient(90deg, ${overlayColors[view].join(', ')})` }} />
              <p>{describe(view, tolerances, full)}</p>
            </>}
            <Slider label="Brightness limit" value={tolerances.lightness} min={0.5} max={30} step={0.5} unit="L*" onChange={(lightness) => setTolerances((t) => ({ ...t, lightness }))} />
            <Slider label="Color limit" value={tolerances.color} min={0.5} max={30} step={0.5} unit="ΔE" onChange={(color) => setTolerances((t) => ({ ...t, color }))} />
          </Section>
        )}

        {result && (
          <Section title="Areas" aside={regions.length ? 'Difference in L* and ΔE' : undefined}>
            <button className="btn line wide" aria-pressed={tool === 'region'} onClick={() => setTool(tool === 'region' ? 'look' : 'region')}>{tool === 'region' ? 'Drag over the picture, or stop' : 'Mark an area'}</button>
            {rows.length > 0 && <table className="table"><thead><tr><th>Area</th><th className="n">L*</th><th className="n">ΔE</th><th /></tr></thead><tbody>
              {rows.map(({ region, stats }) => (
                <tr key={region.id} className="pick" aria-selected={region.id === selected} onClick={() => setSelected(region.id)}>
                  <td><input type="text" className="num text" aria-label={`Name of ${region.name}`} maxLength={60} value={region.name} onChange={(e) => setRegions((all) => all.map((r) => (r.id === region.id ? { ...r, name: e.target.value } : r)))} /></td>
                  {stats.validShare < MIN_VALID ? <td className="n" colSpan={2}>outside</td> : <><td className="n">{signed(stats.meanDeltaL)}</td><td className="n">{stats.meanDeltaE.toFixed(1)}</td></>}
                  <td className="n"><button className="linkish" onClick={(e) => { e.stopPropagation(); setRegions((all) => all.filter((r) => r.id !== region.id)) }} aria-label={`Remove ${region.name}`}>Remove</button></td>
                </tr>
              ))}
            </tbody></table>}
            {chosen && chosen.stats.validShare >= MIN_VALID && <div style={{ marginTop: 8 }}><Key rows={[
              ['Reference and comparison', `${chosen.stats.lightnessA.toFixed(1)} and ${chosen.stats.lightnessB.toFixed(1)} L*`],
              ['Worst twentieth over', `${chosen.stats.p95AbsDeltaL.toFixed(1)} L*, ${chosen.stats.p95DeltaE.toFixed(1)} ΔE`],
              ['Displayed light, middle ratio', Number.isFinite(chosen.stats.lightRatio) ? `${(2 ** chosen.stats.lightRatio).toFixed(2)} to 1` : 'not measurable'],
              ['Left out of ratio, clipped or black', percent(chosen.stats.ratioSkipped, 0)],
            ]} /></div>}
          </Section>
        )}

        <Section title="Setup">
          <p>Areas, alignment and limits can be saved and used on the next pair. Drop a saved setup here to load it.</p>
          <div className="pair" style={{ display: 'flex', gap: 6 }}>
            <button className="btn line" disabled={!reference} onClick={() => run('Saving setup', () => saveFile('continuity-setup.json', setup()))}>Save setup</button>
            <label className="btn line file-button">Load setup<input type="file" accept=".json,application/json" className="sr" onChange={(e) => { const f = e.target.files?.[0]; if (f) void loadSetup(f); e.target.value = '' }} /></label>
          </div>
          <p>{CAVEAT}</p>
        </Section>
      </>}
    >
      <Viewport ref={viewport} width={isSide && comparison ? W * (2 + GAP) : W} height={H} draw={draw} fitKey={`${reference?.id}:${isSide && !!comparison}`} onPointer={reference ? onPointer : undefined}
        cursor={tool === 'region' ? 'crosshair' : view === 'wipe' ? 'ew-resize' : 'grab'} label={reference ? `${VIEWS.find((v) => v.value === view)!.label} view of ${reference.name}${comparison ? ` and ${comparison.name}` : ''}` : 'No frames open'} />
    </Shell>
  )
}

function drawRegions(ctx: CanvasRenderingContext2D, regions: Region[], W: number, H: number, left: number, px: number, selected: number | null) {
  ctx.font = `700 ${12 * px}px "Helvetica Neue", Helvetica, Arial, sans-serif`
  ctx.textBaseline = 'middle'
  for (const r of regions) {
    const x = left + r.x * W
    const y = r.y * H
    for (const [color, width] of [['#fff', r.id === selected ? 5 : 3], ['#000', r.id === selected ? 2.5 : 1]] as const) {
      ctx.strokeStyle = color
      ctx.lineWidth = width * px
      ctx.strokeRect(x, y, r.width * W, r.height * H)
    }
    const w = ctx.measureText(r.name).width + 10 * px
    ctx.fillStyle = '#000'
    ctx.fillRect(x, y, w, 18 * px)
    ctx.fillStyle = '#fff'
    ctx.fillText(r.name, x + 5 * px, y + 9.5 * px)
  }
}

/** The sample print against a second "take" of it: slightly moved, turned and darker, with one patch lit up. */
async function samplePair() {
  const image = await createImageBitmap(await samplePrint())
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const ctx = canvas.getContext('2d')!
  ctx.translate(14, -8)
  ctx.rotate(0.012)
  ctx.drawImage(image, 0, 0)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  // Only touch pixels that are there: the uncovered corner stays transparent.
  ctx.globalCompositeOperation = 'source-atop'
  ctx.fillStyle = 'rgb(20 20 40 / 0.16)'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = 'rgb(255 214 140 / 0.4)'
  ctx.fillRect(canvas.width * 0.12, canvas.height * 0.62, canvas.width * 0.2, canvas.height * 0.22)
  const png = new Blob([(await toPng(canvas)) as BlobPart], { type: 'image/png' })
  return [{ name: 'take-1.webp', blob: samplePrint() }, { name: 'take-2.png', blob: png }]
}
