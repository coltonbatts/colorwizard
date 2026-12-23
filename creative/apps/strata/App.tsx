import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fitWithin } from '../../../lib/creative-engine/raster'
import { formatLength, fromMm } from '../../../lib/creative-engine/physical'
import { useIntake, useLatestTask, useShortcuts } from '../../shared/hooks'
import { createPictureWorker } from '../../shared/pictureWorker'
import { slug, stem, toCanvas, toPng } from '../../shared/picture'
import { printHtml, saveFile, zipFiles } from '../../shared/save'
import { Shell, viewportKeys } from '../../shared/Shell'
import { LengthField, round2, SizeFields, traceOptions } from '../../shared/SizeFields'
import { useExport, usePicture } from '../../shared/usePicture'
import { Check, Key, percent, plural, Section, Segmented, Select, Slider } from '../../shared/ui'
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

export function App() {
  const [settings, setSettings] = useState<StrataSettings>(DEFAULTS)
  const [side, setSide] = useState(1024)
  const [view, setView] = useState<ViewName>('stack')
  const [selected, setSelected] = useState(1)
  const [hidden, setHidden] = useState<ReadonlySet<number>>(new Set())
  const [tint, setTint] = useState<'gray' | 'color'>('gray')
  const [lift, setLift] = useState(12)
  const [spots, setSpots] = useState<{ key: string; boxes: Array<[number, number, number, number]> } | null>(null)
  const [showCleaned, setShowCleaned] = useState(false)
  const [zoom, setZoom] = useState(1)
  const viewport = useRef<ViewportHandle>(null)
  const set = useCallback((patch: Partial<StrataSettings>) => setSettings((s) => ({ ...s, ...patch })), [])
  const { picture, opening, failure, setFailure, open, openSample } = usePicture((next) => {
    setSettings((s) => ({ ...s, heightMm: round2((s.widthMm * next.buffer.height) / next.buffer.width) }))
    setHidden(new Set())
    setSpots(null)
    setSelected(1)
  })
  const { exporting, run } = useExport(setFailure)
  const { dropping, pick } = useIntake((files) => void open(files[0], files[0].name))

  // Only settings that change the shapes start a new build.
  const shapeSettings = useMemo(
    () => settings,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settings.layers, settings.method, settings.top, settings.smoothing, settings.curves, settings.simplifyMm, settings.minAreaMm2, settings.widthMm, settings.heightMm],
  )
  const input = useMemo(() => (picture ? { picture, side, settings: shapeSettings } : null), [picture, side, shapeSettings])
  const build = useLatestTask(async (i: NonNullable<typeof input>) => (await builder.on(i.picture)).build(i.side, i.settings), input, picture)
  const model = build.done?.output ?? null
  const fresh = !build.busy && build.done?.input === input

  // Checking is slower than building, so a newer setting stops it instead of waiting for it.
  const inspectSettings = useMemo(
    () => settings,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shapeSettings, settings.minFeatureMm, settings.guides],
  )
  const checkInput = useMemo(() => (fresh && picture ? { picture, side, settings: inspectSettings } : null), [fresh, picture, side, inspectSettings])
  const [checks, setChecks] = useState<{ input: typeof checkInput; findings: Awaited<ReturnType<StrataApi['inspect']>> } | null>(null)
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
  }, [checkInput, setFailure])
  const findings = checks && checks.input === checkInput ? checks.findings : null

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
    'mod+o': pick, 'mod+s': () => { if (model) void saveAll() }, ...viewportKeys(viewport),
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
  const place = pagePlacement(settings, shape.width, shape.height)
  const stack = stackHeights(settings, count)
  const warnings = findings?.filter((f) => f.severity === 'warn').length ?? 0
  const upTo = picture ? Math.max(picture.buffer.width, picture.buffer.height) : 0

  const status = opening ? `Opening ${opening}` : exporting ?? (build.busy ? 'Updating' : !picture ? 'Ready' : findings ? 'Up to date' : 'Checking for weak spots')

  return (
    <Shell
      name="Strata" pitch="Turn a picture into a stack of cut sheets" about="Strata splits a picture by lightness and draws each step as its own aligned SVG, sized in millimeters or inches."
      open={!!picture} view={view} views={VIEWS} onView={setView} file={picture?.name} onPick={pick} sampleLabel="Use the sample print" onSample={() => void openSample()}
      opening={opening} dropping={dropping} failure={failure ?? build.error} onDismiss={() => setFailure(null)} viewport={viewport}
      status={status} busy={!!opening || !!exporting || build.busy}
      actions={<>
        <button className="btn line" onClick={printReference} disabled={!model || !!exporting}>Print reference</button>
          <button className="btn solid" onClick={saveAll} disabled={!model || !!exporting} title="Save every sheet, the composite and the assembly notes (Cmd S)">Save all files</button>
      </>}
      facts={<>
        {picture && !isExploded && <span>{Math.round(zoom * 100)}%</span>}
        {build.done && <span>Built in {Math.round(build.done.ms)} ms</span>}
        {picture && upTo < Math.max(picture.fileWidth, picture.fileHeight) && <span>File reduced to {picture.buffer.width} x {picture.buffer.height} px on opening</span>}
      </>}
      inspector={<>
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

        <SizeFields settings={settings} ratio={picture ? picture.buffer.height / picture.buffer.width : null} pageName="Each sheet" onChange={set}>
          <LengthField label="Material" mm={settings.thicknessMm} unit={u} min={0.05} max={100} step={0.1} onChange={(thicknessMm) => set({ thicknessMm })} title="Thickness of one sheet" />
          <LengthField label="Gap between" mm={settings.spacingMm} unit={u} min={0} max={200} step={0.5} onChange={(spacingMm) => set({ spacingMm })} title="Spacers between sheets, on top of the material thickness" />
          <Check label="Backing sheet" checked={settings.backing} onChange={(backing) => set({ backing })} />
        </SizeFields>

        {model && (
          <Section title="Stack, top first" aside={<Segmented label="Tint" value={tint} onChange={setTint} options={[{ value: 'gray', label: 'Grays' }, { value: 'color', label: 'Colors' }]} />}>
            <SheetTable model={model} settings={settings} selected={sheet} shown={shown} tint={tint} onToggle={toggle} onSelect={(n) => { setSelected(n); if (view !== 'sheet' && view !== 'outlines') setView('sheet') }} />
            {view === 'exploded' && <Slider label="Pull apart" value={lift} min={0} max={80} unit="mm" onChange={setLift} />}
            <button className="btn line wide" style={{ marginTop: 8 }} onClick={saveSheet} disabled={!!exporting}>Save sheet {sheet} as SVG</button>
          </Section>
        )}

        {model && (
          <Section title="Before you cut" aside={findings ? (warnings ? `${plural(warnings, 'warning')}` : 'No warnings') : 'Checking'}>
            <LengthField label="Narrowest cut" mm={settings.minFeatureMm} unit={u} min={0.1} max={50} step={0.1} onChange={(minFeatureMm) => set({ minFeatureMm })} title="Warn about parts and gaps narrower than this" />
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
          <Select label="Resolution" value={side} onChange={setSide} options={traceOptions(upTo)} title="Longest side the shapes are traced from. Screen and files always use the same one." />
          {picture && <Key rows={[['File', `${picture.fileWidth} x ${picture.fileHeight} px`], ['Traced from', `${shape.width} x ${shape.height} px`], ['One pixel is', `${Number(place.scaleX.toFixed(3))} mm`], ['Curve points', model ? model.vertices.toLocaleString('en-US') : '']]} />}
          <p>The files have not been test cut. Check scale and small parts on scrap first.</p>
        </Section>
      </>}
    >
      <Viewport
          ref={viewport} width={content.width} height={content.height} draw={draw} label={picture ? `${VIEWS.find((v) => v.value === view)!.label} view of ${picture.name}` : 'No picture open'}
          fitKey={`${picture?.id}:${isExploded ? `x${lift}:${count}` : side}`} onView={(v) => setZoom(v.scale)}
          ruler={picture && !isExploded ? { perUnit: fromMm(place.scaleX, u), perUnitY: fromMm(place.scaleY, u), unit: u } : undefined}
        />
    </Shell>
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
