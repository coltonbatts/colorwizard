import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fitWithin } from '../../../lib/creative-engine/raster'
import { formatLength, fromMm, toMm } from '../../../lib/creative-engine/physical'
import type { LengthUnit } from '../../../lib/creative-engine/types'
import { useIntake, useLatestTask, useShortcuts } from '../../shared/hooks'
import { createPictureWorker } from '../../shared/pictureWorker'
import { openPicture, slug, stem, toCanvas, toPng, type OpenedPicture } from '../../shared/picture'
import { printHtml, saveFile, zipFiles } from '../../shared/save'
import { Check, Key, NumberField, percent, plural, Section, Segmented, Select, Slider } from '../../shared/ui'
import { Viewport, type View, type ViewportHandle } from '../../shared/viewport'
import { layerFile, type ExportInfo } from './exports'
import { drawExploded, drawOutlines, drawStack, layoutExploded, makePaths, toneBuffer, type ViewName } from './render'
import { DEFAULTS, pagePlacement, stackHeights, type StrataModel, type StrataSettings } from './strata'
import type { StrataApi } from './strata.worker'

const newWorker = () => new Worker(new URL('./strata.worker.ts', import.meta.url), { type: 'module' })
const builder = createPictureWorker<StrataApi>(newWorker)
const inspector = createPictureWorker<StrataApi>(newWorker)

const VIEWS: Array<{ value: ViewName; label: string }> = [
  { value: 'original', label: 'Original' }, { value: 'tones', label: 'Tones' }, { value: 'sheet', label: 'One sheet' },
  { value: 'outlines', label: 'Outlines' }, { value: 'stack', label: 'Stack' }, { value: 'exploded', label: 'Exploded' },
]
const SIDES = [512, 1024, 2048, 3072]

export function App() {
  const [picture, setPicture] = useState<OpenedPicture | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [settings, setSettings] = useState<StrataSettings>(DEFAULTS)
  const [locked, setLocked] = useState(true)
  const [side, setSide] = useState(1024)
  const [view, setView] = useState<ViewName>('stack')
  const [selected, setSelected] = useState(1)
  const [hidden, setHidden] = useState<ReadonlySet<number>>(new Set())
  const [tint, setTint] = useState<'gray' | 'color'>('gray')
  const [lift, setLift] = useState(12)
  const [spots, setSpots] = useState<{ key: string; boxes: Array<[number, number, number, number]> } | null>(null)
  const [showCleaned, setShowCleaned] = useState(false)
  const [exporting, setExporting] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const viewport = useRef<ViewportHandle>(null)
  const openToken = useRef(0)
  const set = useCallback((patch: Partial<StrataSettings>) => setSettings((s) => ({ ...s, ...patch })), [])

  const open = useCallback(async (file: Blob, name: string) => {
    const token = ++openToken.current
    setOpening(name)
    setFailure(null)
    try {
      const next = await openPicture(file, name)
      if (token !== openToken.current) return
      setSettings((s) => ({ ...s, heightMm: round2((s.widthMm * next.buffer.height) / next.buffer.width) }))
      setLocked(true)
      setHidden(new Set())
      setSpots(null)
      setSelected(1)
      setPicture(next)
    } catch (e) {
      if (token === openToken.current) setFailure(e instanceof Error ? e.message : String(e))
    } finally {
      if (token === openToken.current) setOpening(null)
    }
  }, [])
  const openSample = useCallback(async () => {
    const name = 'hokusai-umezawa.webp'
    const response = await fetch(new URL('../../../public/images/demo/hokusai-umezawa.webp', import.meta.url))
    await open(await response.blob(), name)
  }, [open])
  const { dropping, pick } = useIntake((files) => void open(files[0], files[0].name))

  // Only settings that change the shapes start a new build.
  const input = useMemo(() => (picture ? { picture, side, settings } : null), [picture, side, settings])
  const build = useLatestTask(async (i: NonNullable<typeof input>) => (await builder.on(i.picture)).build(i.side, i.settings), input, picture)
  const model = build.done?.output ?? null
  const fresh = !build.busy && build.done?.input === input

  // Checking is slower than building, so a newer setting stops it instead of waiting for it.
  const checkInput = fresh ? input : null
  const [checks, setChecks] = useState<{ input: typeof input; findings: Awaited<ReturnType<StrataApi['inspect']>> } | null>(null)
  useEffect(() => { setChecks(null) }, [picture])
  useEffect(() => {
    if (!checkInput) return
    let current = true
    let working = false
    const timer = setTimeout(async () => {
      working = true
      try {
        const findings = await (await inspector.on(checkInput.picture)).inspect(checkInput.side, checkInput.settings)
        if (current) setChecks({ input: checkInput, findings })
      } catch (e) {
        if (current) setFailure(e instanceof Error ? e.message : String(e))
      }
      working = false
    }, 150)
    return () => {
      current = false
      clearTimeout(timer)
      if (working) inspector.restart()
    }
  }, [checkInput])
  const findings = checks && checks.input === input ? checks.findings : null

  const paths = useMemo(() => (model ? makePaths(model) : null), [model])
  const original = useMemo(() => (picture ? toCanvas(picture.buffer) : null), [picture])
  const tones = useMemo(() => (model && view === 'tones' ? toCanvas(toneBuffer(model, tint, showCleaned)) : null), [model, view, tint, showCleaned])
  const built = build.done?.input.settings ?? settings
  const exploded = useMemo(() => (model ? layoutExploded(model, built, lift) : null), [model, built, lift])
  const count = model?.layers.length ?? 0
  const sheet = Math.min(selected, Math.max(1, count))
  const shown = useMemo(() => new Set(Array.from({ length: count + 1 }, (_, i) => i).filter((i) => !hidden.has(i))), [count, hidden])
  const toggle = (n: number) => setHidden((h) => {
    const next = new Set(h)
    if (!next.delete(n)) next.add(n)
    return next
  })

  const info: ExportInfo | null = picture && { pictureName: stem(picture.name), fileWidth: picture.fileWidth, fileHeight: picture.fileHeight }
  const makeFiles = async () => (await builder.on(picture!)).files(side, settings, info!)
  const run = async (what: string, job: () => Promise<unknown>) => {
    if (!picture || exporting) return
    setExporting(what)
    setFailure(null)
    try {
      await job()
    } catch (e) {
      setFailure(e instanceof Error ? e.message : String(e))
    } finally {
      setExporting(null)
    }
  }
  const saveAll = () => run('Writing files', async () => {
    const base = slug(picture!.name)
    const files: Record<string, string | Uint8Array> = await makeFiles()
    files['preview.png'] = await previewPng(files['composite.svg'] as string, pagePlacement(settings, 1, 1))
    const inFolder = Object.fromEntries(Object.entries(files).map(([name, body]) => [`${base}-strata/${name}`, body]))
    await saveFile(`${base}-strata.zip`, await zipFiles(inFolder))
  })
  const saveSheet = () => run('Writing sheet', async () => {
    const name = layerFile(sheet)
    await saveFile(`${slug(picture!.name)}-${name}`, (await makeFiles())[name])
  })
  const printReference = () => run('Preparing page', async () => printHtml((await makeFiles())['assembly-reference.html']))

  useShortcuts({
    'mod+o': pick, 'mod+s': saveAll, '0': () => viewport.current?.fit(), '1': () => viewport.current?.actualSize(),
    '=': () => viewport.current?.zoom(1.25), '+': () => viewport.current?.zoom(1.25), '-': () => viewport.current?.zoom(0.8),
    ...Object.fromEntries(VIEWS.map((v) => [{ original: 'o', tones: 't', sheet: 's', outlines: 'l', stack: 'k', exploded: 'e' }[v.value], () => setView(v.value)])),
    '[': () => setSelected(Math.max(1, sheet - 1)), ']': () => setSelected(Math.min(count, sheet + 1)),
  })

  const shape = picture ? fitWithin(picture.buffer.width, picture.buffer.height, side) : { width: 1, height: 1 }
  const isExploded = view === 'exploded' && exploded
  const content = isExploded ? exploded : shape
  const draw = (ctx: CanvasRenderingContext2D, v: View) => {
    if (!picture || !original) return
    if (isExploded && model && paths) return drawExploded(ctx, model, paths, exploded, shown, tint, v.scale)
    const w = shape.width
    const h = shape.height
    if (view === 'original' || !model || !paths) {
      ctx.drawImage(original, 0, 0, w, h)
    } else {
      // Outlines are in the pixels of the build they came from, which may be an older resolution.
      ctx.save()
      ctx.scale(w / model.width, h / model.height)
      const k = v.scale * (w / model.width)
      if (view === 'tones' && tones) {
        ctx.imageSmoothingEnabled = false
        ctx.drawImage(tones, 0, 0)
      } else if (view === 'sheet') {
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, model.width, model.height)
        ctx.fillStyle = '#000'
        ctx.fill(paths.sheets[sheet - 1], 'evenodd')
      } else if (view === 'outlines') {
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, model.width, model.height)
        drawOutlines(ctx, model, paths, shown, k, sheet)
      } else {
        if (settings.backing && shown.has(0)) {
          ctx.fillStyle = '#fff'
          ctx.fillRect(0, 0, model.width, model.height)
        }
        drawStack(ctx, model, paths, shown, tint)
      }
      if (spots) {
        ctx.strokeStyle = '#e0260a'
        ctx.lineWidth = 2 / k
        const pad = 5 / k
        for (const [x, y, bw, bh] of spots.boxes) ctx.strokeRect(x - pad, y - pad, bw + pad * 2, bh + pad * 2)
      }
      ctx.restore()
    }
  }

  const u = settings.unit
  const size = (key: 'widthMm' | 'heightMm') => (v: number) => {
    const mmValue = toMm(v, u)
    const ratio = picture ? picture.buffer.height / picture.buffer.width : settings.heightMm / settings.widthMm
    if (!locked) set({ [key]: mmValue })
    else if (key === 'widthMm') set({ widthMm: mmValue, heightMm: round2(mmValue * ratio) })
    else set({ heightMm: mmValue, widthMm: round2(mmValue / ratio) })
  }
  const len = (mm: number) => Number(fromMm(mm, u).toFixed(u === 'in' ? 3 : 2))
  const place = pagePlacement(settings, shape.width, shape.height)
  const stack = stackHeights(settings, count)
  const warnings = findings?.filter((f) => f.severity === 'warn').length ?? 0
  const upTo = picture ? Math.max(picture.buffer.width, picture.buffer.height) : 0

  return (
    <div className="app">
      <header className="toolbar">
        <h1>Strata</h1>
        <button className="btn" onClick={pick} title="Open a picture (Cmd O)">Open</button>
        {picture && <Segmented label="View" value={view} options={VIEWS} onChange={setView} />}
        {picture && <span className="file" title={picture.name}>{picture.name}</span>}
        <span className="gap" />
        {picture && <>
          <button className="btn" onClick={() => viewport.current?.zoom(0.8)} aria-label="Zoom out" title="Zoom out (-)">−</button>
          <button className="btn" onClick={() => viewport.current?.zoom(1.25)} aria-label="Zoom in" title="Zoom in (+)">+</button>
          <button className="btn" onClick={() => viewport.current?.fit()} title="Fit (0)">Fit</button>
          <button className="btn line" onClick={printReference} disabled={!model || !!exporting}>Print reference</button>
          <button className="btn solid" onClick={saveAll} disabled={!model || !!exporting} title="Save every sheet, the composite and the assembly notes (Cmd S)">Save all files</button>
        </>}
      </header>

      <main className={dropping ? 'stage dropping' : 'stage'} aria-busy={!!opening || build.busy}>
        <Viewport
          ref={viewport} width={content.width} height={content.height} draw={draw} label={picture ? `${VIEWS.find((v) => v.value === view)!.label} view of ${picture.name}` : 'No picture open'}
          fitKey={`${picture?.name ?? ''}:${isExploded ? `x${lift}:${count}` : side}:${openToken.current}`} onView={(v) => setZoom(v.scale)}
          ruler={picture && !isExploded ? { perUnit: fromMm(place.scaleX, u), perUnitY: fromMm(place.scaleY, u), unit: u } : undefined}
        />
        {!picture && (
          <div className="welcome"><div>
            <h2>{opening ? `Opening ${opening}` : 'Turn a picture into a stack of cut sheets'}</h2>
            <p>Strata splits a picture by lightness and draws each step as its own aligned SVG, sized in millimeters or inches. Drop a picture here, paste one, or open a file. Nothing leaves this computer.</p>
            <div className="row"><button className="btn solid" onClick={pick}>Open a picture</button><button className="btn line" onClick={() => void openSample()}>Use the sample print</button></div>
          </div></div>
        )}
        {(failure ?? build.error) && <div className="notice" role="alert"><span>{failure ?? build.error}</span><button className="btn" onClick={() => setFailure(null)}>Dismiss</button></div>}
      </main>

      <aside className="inspector" aria-label="Settings">
        <Section title="Sheets" aside={model ? `${stack.layers.length} cut, ${formatLength(stack.total, u)} high` : undefined}>
          <Slider label="Layers" value={settings.layers} min={2} max={24} onChange={(layers) => set({ layers })} />
          <Select label="Split tones" value={settings.method} onChange={(method) => set({ method })} options={[{ value: 'natural', label: 'At natural gaps' }, { value: 'even', label: 'In equal steps' }, { value: 'area', label: 'Into equal areas' }]} />
          <div className="field"><span className="label">On top</span><Segmented label="On top" wide value={settings.top} onChange={(top) => set({ top })} options={[{ value: 'light', label: 'Light tones' }, { value: 'dark', label: 'Dark tones' }]} /></div>
          <p>This stacks the picture’s tones. It does not measure depth.</p>
        </Section>

        <Section title="Shapes">
          <Slider label="Smoothing" value={settings.smoothing} min={0} max={30} onChange={(smoothing) => set({ smoothing })} title="Blur before splitting, in thousandths of the long side" />
          <Select label="Curves" value={settings.curves} onChange={(curves) => set({ curves })} options={[{ value: 'crisp', label: 'Follow the pixels' }, { value: 'painterly', label: 'Smooth' }, { value: 'broad', label: 'Smoothest' }]} />
          <Slider label="Simplify" value={settings.simplifyMm} min={0} max={1} step={0.02} unit="mm" onChange={(simplifyMm) => set({ simplifyMm })} title="How far a curve may stray to save points" />
          <Slider label="Merge under" value={settings.minAreaMm2} min={0} max={100} unit="mm²" onChange={(minAreaMm2) => set({ minAreaMm2 })} title="Small patches join the tone around them. 0 keeps everything." />
          {model && settings.minAreaMm2 > 0 && <p>{model.cleanup.regions === 0 ? 'Nothing was small enough to merge.' : `${plural(model.cleanup.regions, 'speck')} merged, ${percent(model.cleanup.pixels / Math.max(1, model.opaquePx), 2)} of the picture.`}</p>}
          {!!model?.cleanup.regions && <Check label="Mark merged specks in Tones" checked={showCleaned} onChange={(v) => { setShowCleaned(v); if (v) setView('tones') }} />}
        </Section>

        <Section title="Size" aside={<Segmented label="Unit" value={u} onChange={(unit: LengthUnit) => set({ unit })} options={[{ value: 'mm', label: 'mm' }, { value: 'in', label: 'in' }]} />}>
          <NumberField label="Artwork width" value={len(settings.widthMm)} min={u === 'mm' ? 5 : 0.2} max={u === 'mm' ? 5000 : 196} step={u === 'mm' ? 1 : 0.125} unit={u} onChange={size('widthMm')} />
          <NumberField label="Artwork height" value={len(settings.heightMm)} min={u === 'mm' ? 1 : 0.04} max={u === 'mm' ? 5000 : 196} step={u === 'mm' ? 1 : 0.125} unit={u} onChange={size('heightMm')} />
          <Check label="Keep proportions" checked={locked} onChange={(v) => { setLocked(v); if (v && picture) set({ heightMm: round2((settings.widthMm * picture.buffer.height) / picture.buffer.width) }) }} />
          <NumberField label="Material" value={len(settings.thicknessMm)} min={u === 'mm' ? 0.05 : 0.002} max={u === 'mm' ? 100 : 4} step={u === 'mm' ? 0.1 : 0.005} unit={u} onChange={(v) => set({ thicknessMm: toMm(v, u) })} title="Thickness of one sheet" />
          <NumberField label="Gap between" value={len(settings.spacingMm)} min={0} max={u === 'mm' ? 200 : 8} step={u === 'mm' ? 0.5 : 0.02} unit={u} onChange={(v) => set({ spacingMm: toMm(v, u) })} title="Spacers between sheets, on top of the material thickness" />
          <Check label="Backing sheet" checked={settings.backing} onChange={(backing) => set({ backing })} />
          <Check label="Registration marks" checked={settings.marks} onChange={(marks) => set({ marks })} />
          {settings.marks && <NumberField label="Margin" value={len(settings.marginMm)} min={u === 'mm' ? 7 : 0.28} max={u === 'mm' ? 100 : 4} step={u === 'mm' ? 1 : 0.125} unit={u} onChange={(v) => set({ marginMm: toMm(v, u) })} />}
          <Key rows={[['Each sheet', `${formatLength(place.pageWidth, u)} x ${formatLength(place.pageHeight, u)}`]]} />
        </Section>

        {model && (
          <Section title="Stack, top first" aside={<Segmented label="Tint" value={tint} onChange={setTint} options={[{ value: 'gray', label: 'Grays' }, { value: 'color', label: 'Colors' }]} />}>
            <SheetTable model={model} settings={settings} selected={sheet} shown={shown} tint={tint} onToggle={toggle} onSelect={(n) => { setSelected(n); if (view !== 'sheet' && view !== 'outlines') setView('sheet') }} />
            {view === 'exploded' && <Slider label="Pull apart" value={lift} min={0} max={80} unit="mm" onChange={setLift} />}
            <button className="btn line wide" style={{ marginTop: 8 }} onClick={saveSheet} disabled={!!exporting}>Save sheet {sheet} as SVG</button>
          </Section>
        )}

        {model && (
          <Section title="Before you cut" aside={findings ? (warnings ? `${plural(warnings, 'warning')}` : 'No warnings') : 'Checking'}>
            <NumberField label="Narrowest cut" value={len(settings.minFeatureMm)} min={u === 'mm' ? 0.1 : 0.004} max={u === 'mm' ? 50 : 2} step={u === 'mm' ? 0.1 : 0.01} unit={u} onChange={(v) => set({ minFeatureMm: toMm(v, u) })} title="Warn about parts and gaps narrower than this" />
            {findings && (findings.length === 0 ? <p>Nothing narrower than your limit, and no loose pieces.</p> : (
              <ul className="warnings">
                {findings.map((f, i) => {
                  const key = `${f.kind}:${f.layer}:${i}`
                  return (
                    <li key={key} className={f.severity}>
                      <div>
                        {f.spots.length ? <button className="linkish" aria-pressed={spots?.key === key} onClick={() => {
                          if (spots?.key === key) return setSpots(null)
                          setSpots({ key, boxes: f.spots })
                          if (f.layer) setSelected(f.layer)
                          setView('sheet')
                        }}>{f.text}</button> : f.text}
                        {f.detail && <small>{f.detail}</small>}
                      </div>
                    </li>
                  )
                })}
              </ul>
            ))}
            {findings && findings.length > 0 && <p>These are warnings only. Nothing has been changed.</p>}
          </Section>
        )}

        <Section title="Files">
          <Select label="Shapes as" value={settings.cutStyle} onChange={(cutStyle) => set({ cutStyle })} options={[{ value: 'filled', label: 'Filled black' }, { value: 'outline', label: 'Red hairlines (laser)' }]} />
          <Check label="Placement guides for the next sheet" checked={settings.guides} onChange={(guides) => set({ guides })} title="Blue hairlines showing where the next sheet sits" />
          <Select label="Resolution" value={side} onChange={setSide} options={SIDES.map((s) => ({ value: s, label: upTo && upTo <= s ? `${upTo} px (all of it)` : `${s} px` , disabled: upTo > 0 && SIDES.some((t) => t < s && t >= upTo) }))} title="Longest side the shapes are traced from. Screen and files always use the same one." />
          {picture && <Key rows={[['File', `${picture.fileWidth} x ${picture.fileHeight} px`], ['Traced from', `${shape.width} x ${shape.height} px`], ['One pixel is', `${Number(place.scaleX.toFixed(3))} mm`], ['Curve points', model ? model.vertices.toLocaleString('en-US') : '']]} />}
          <p>The files have not been test cut. Check scale and small parts on scrap first.</p>
        </Section>
      </aside>

      <footer className="status" role="status">
        <span className={opening || exporting || build.busy ? 'busy' : undefined}>{opening ? `Opening ${opening}` : exporting ?? (build.busy ? 'Updating' : !picture ? 'Ready' : findings ? 'Up to date' : 'Checking for weak spots')}</span>
        {picture && !isExploded && <span>{Math.round(zoom * 100)}%</span>}
        {build.done && <span>Built in {Math.round(build.done.ms)} ms</span>}
        {picture && upTo < Math.max(picture.fileWidth, picture.fileHeight) && <span>File reduced to {picture.buffer.width} x {picture.buffer.height} px on opening</span>}
        <span className="right">Works offline. Pictures stay on this computer.</span>
      </footer>
    </div>
  )
}

function SheetTable({ model, settings, selected, shown, tint, onToggle, onSelect }: { model: StrataModel; settings: StrataSettings; selected: number; shown: ReadonlySet<number>; tint: 'gray' | 'color'; onToggle: (n: number) => void; onSelect: (n: number) => void }) {
  const heights = stackHeights(settings, model.layers.length)
  const rows = [...model.layers].reverse()
  return (
    <table className="table">
      <thead><tr><th>Show</th><th>Sheet</th><th className="n">Top at</th><th className="n">Pieces</th><th className="n">Area</th></tr></thead>
      <tbody>
        {rows.map((l) => (
          <tr key={l.number} className="pick" aria-selected={l.number === selected} onClick={() => onSelect(l.number)}>
            <td onClick={(e) => e.stopPropagation()}><label className="check"><input type="checkbox" checked={shown.has(l.number)} onChange={() => onToggle(l.number)} aria-label={`Show sheet ${l.number}`} /><span className="swatch" style={{ background: tint === 'gray' ? l.gray : l.color }} /></label></td>
            <td><button className="linkish" onClick={() => onSelect(l.number)}>{l.number}</button></td>
            <td className="n">{Number(fromMm(heights.layers[l.number - 1].top, settings.unit).toFixed(settings.unit === 'in' ? 3 : 2))}</td>
            <td className="n">{l.areaPx ? l.pieces : 'empty'}</td>
            <td className="n">{percent(l.areaPx / Math.max(1, model.opaquePx), 0)}</td>
          </tr>
        ))}
        {settings.backing && <tr><td><label className="check"><input type="checkbox" checked={shown.has(0)} onChange={() => onToggle(0)} aria-label="Show backing" /><span className="swatch" style={{ background: '#fff' }} /></label></td><td colSpan={2}>Backing</td><td className="n">1</td><td /></tr>}
      </tbody>
    </table>
  )
}

const round2 = (v: number) => Math.round(v * 100) / 100

/** The composite drawn as a picture, at most 2000 px on the long side. */
async function previewPng(svg: string, page: { pageWidth: number; pageHeight: number }): Promise<Uint8Array> {
  const scale = 2000 / Math.max(page.pageWidth, page.pageHeight)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(page.pageWidth * scale))
  canvas.height = Math.max(1, Math.round(page.pageHeight * scale))
  const image = new Image()
  image.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    await image.decode()
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  } finally {
    URL.revokeObjectURL(image.src)
  }
  return toPng(canvas)
}
