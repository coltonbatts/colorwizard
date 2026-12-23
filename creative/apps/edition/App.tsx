import { useCallback, useMemo, useRef, useState } from 'react'
import { fitWithin } from '../../../lib/creative-engine/raster'
import { formatLength, fromMm } from '../../../lib/creative-engine/physical'
import { parseColorList } from '../../shared/colorList'
import { ColorInput } from '../../shared/ColorInput'
import { useIntake, useLatestTask, useShortcuts } from '../../shared/hooks'
import { createPictureWorker } from '../../shared/pictureWorker'
import { slug, stem, toCanvas } from '../../shared/picture'
import { printHtml, saveFile, zipFiles } from '../../shared/save'
import { Shell, viewportKeys } from '../../shared/Shell'
import { round2, SizeFields, traceOptions } from '../../shared/SizeFields'
import { Check, Key, percent, Section, Segmented, Select, Slider } from '../../shared/ui'
import { useExport, usePicture } from '../../shared/usePicture'
import { Viewport, type View, type ViewportHandle } from '../../shared/viewport'
import { DEFAULTS, MAX_INKS, type EditionSettings, type Ink, type Plate } from './edition'
import type { EditionApi } from './edition.worker'
import { CAVEAT, pageOf, plateFile } from './exports'

const worker = createPictureWorker<EditionApi>(() => new Worker(new URL('./edition.worker.ts', import.meta.url), { type: 'module' }))
type ViewName = 'original' | 'print' | 'plate' | 'outlines'
const VIEWS: Array<{ value: ViewName; label: string }> = [{ value: 'original', label: 'Original' }, { value: 'print', label: 'Print' }, { value: 'plate', label: 'One plate' }, { value: 'outlines', label: 'Outlines' }]
const DPI = [150, 300, 600]
/** Browsers stop drawing beyond roughly this many pixels on a side */
const MAX_PNG_SIDE = 12000

export function App() {
  const [settings, setSettings] = useState<EditionSettings>(DEFAULTS)
  const [side, setSide] = useState(1024)
  const [view, setView] = useState<ViewName>('print')
  const [selected, setSelected] = useState(1)
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const [asInk, setAsInk] = useState<'black' | 'ink'>('black')
  const [dpi, setDpi] = useState(300)
  const [shelfText, setShelfText] = useState('')
  const [useShelf, setUseShelf] = useState(false)
  const [zoom, setZoom] = useState(1)
  const viewport = useRef<ViewportHandle>(null)
  const set = useCallback((patch: Partial<EditionSettings>) => setSettings((s) => ({ ...s, ...patch })), [])
  const { picture, opening, failure, setFailure, open, openSample } = usePicture((next) => {
    setSettings((s) => ({ ...s, heightMm: round2((s.widthMm * next.buffer.height) / next.buffer.width) }))
    setHidden(new Set())
    setSelected(1)
  })
  const { exporting, run } = useExport(setFailure)
  const { dropping, pick } = useIntake((files) => void open(files[0], files[0].name))

  const shelf = useMemo(() => parseColorList(shelfText), [shelfText])
  const activeShelf = useMemo(() => (useShelf && shelf.colors.length ? shelf.colors : null), [useShelf, shelf])
  // Only settings that affect the ink fit or plate shapes trigger a worker rebuild.
  const shapeSettings = useMemo<EditionSettings>(
    () => ({ ...settings, shelf: activeShelf }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settings.inkCount, settings.locked, settings.paper, settings.paperShows, settings.dropBackground, settings.detail, settings.simplifyMm, settings.minAreaMm2, settings.widthMm, settings.heightMm, activeShelf],
  )
  const fullSettings = useMemo<EditionSettings>(() => ({ ...settings, shelf: activeShelf }), [settings, activeShelf])
  const input = useMemo(() => (picture ? { picture, side, settings: shapeSettings } : null), [picture, side, shapeSettings])
  const build = useLatestTask(async (i: NonNullable<typeof input>) => (await worker.on(i.picture)).build(i.side, i.settings), input, picture)
  const model = build.done?.output ?? null
  const paths = useMemo(() => model?.plates.map((p) => new Path2D(p.path)) ?? [], [model])
  const original = useMemo(() => (picture ? toCanvas(picture.buffer) : null), [picture])
  const plate = model?.plates[Math.min(selected, model.plates.length) - 1]

  // While a build is running the table still shows the old inks, so edits to them wait.
  const fresh = build.done?.input === input
  const lock = (p: Plate, change: Partial<Ink>) => fresh && setSettings((s) => {
    const next = { hex: p.hex, name: p.name, ...change }
    if (s.locked.some((i) => i.hex === next.hex && i.hex !== p.hex)) return s
    const at = s.locked.findIndex((i) => i.hex === p.hex)
    return { ...s, locked: at < 0 ? [...s.locked, next] : s.locked.map((i, k) => (k === at ? next : i)) }
  })
  const unlock = (p: Plate) => setSettings((s) => ({ ...s, locked: s.locked.filter((i) => i.hex !== p.hex) }))
  const toggle = (hex: string) => setHidden((h) => {
    const next = new Set(h)
    if (!next.delete(hex)) next.add(hex)
    return next
  })

  const fileInfo = () => ({ pictureName: stem(picture!.name), fileWidth: picture!.fileWidth, fileHeight: picture!.fileHeight })
  const makeFiles = async () => (await worker.on(picture!)).files(side, fullSettings, fileInfo(), dpi)
  const makeVectorFiles = async () => (await worker.on(picture!)).vectorFiles(side, fullSettings, fileInfo())
  const saveAll = () => run('Writing plates', async () => {
    const base = `${slug(picture!.name)}-edition`
    const files = await makeFiles()
    await saveFile(`${base}.zip`, await zipFiles(Object.fromEntries(Object.entries(files).map(([n, b]) => [`${base}/${n}`, b]))))
  })
  const savePlate = () => run('Writing plate', async () => {
    const name = plateFile(plate!, 'svg')
    const body = (await makeVectorFiles())[name]
    if (!body) throw new Error('The inks changed while saving. Try again.')
    await saveFile(`${slug(picture!.name)}-${name}`, body)
  })
  const printInks = () => run('Preparing page', async () => printHtml((await makeVectorFiles())['ink-reference.html']))

  useShortcuts({
    ...viewportKeys(viewport), 'mod+o': pick, 'mod+s': () => { if (model) void saveAll() },
    o: () => setView('original'), p: () => setView('print'), s: () => setView('plate'), l: () => setView('outlines'),
    '[': () => setSelected(Math.max(1, selected - 1)), ']': () => setSelected(Math.min(model?.plates.length ?? 1, selected + 1)),
  })

  const shape = picture ? fitWithin(picture.buffer.width, picture.buffer.height, side) : { width: 1, height: 1 }
  const { page, place } = pageOf(settings, shape.width, shape.height)
  const draw = (ctx: CanvasRenderingContext2D, v: View) => {
    if (!original) return
    if (view === 'original' || !model) return ctx.drawImage(original, 0, 0, shape.width, shape.height)
    ctx.scale(shape.width / model.width, shape.height / model.height)
    const k = v.scale * (shape.width / model.width)
    ctx.fillStyle = view === 'print' || asInk === 'ink' ? model.paper : '#fff'
    ctx.fillRect(0, 0, model.width, model.height)
    ctx.lineJoin = 'round'
    if (view === 'plate') {
      if (!plate) return
      ctx.fillStyle = asInk === 'ink' ? plate.hex : '#000'
      ctx.fill(paths[plate.number - 1], 'evenodd')
    } else model.plates.forEach((p, i) => {
      if (hidden.has(p.hex)) return
      if (view === 'outlines') {
        ctx.strokeStyle = p === plate ? '#000' : '#777'
        ctx.lineWidth = (p === plate ? 1.75 : 0.75) / k
      } else {
        ctx.fillStyle = ctx.strokeStyle = p.hex
        ctx.fill(paths[i], 'evenodd')
        ctx.lineWidth = 0.7 / k // covers the seam between two soft edges
      }
      ctx.stroke(paths[i])
    })
  }

  const longSide = picture ? Math.max(picture.buffer.width, picture.buffer.height) : 0
  const pngSize = [page.widthMm, page.heightMm].map((v) => Math.round((v / 25.4) * dpi))
  const total = model ? model.width * model.height : 1
  const tooBig = Math.max(...pngSize) > MAX_PNG_SIDE

  return (
    <Shell
      name="Edition" pitch="Turn a picture into flat ink plates" about="Edition sorts a picture into the inks you choose and draws one aligned black plate for each, for screen print, riso or stencils."
      open={!!picture} view={view} views={VIEWS} onView={setView} file={picture?.name} onPick={pick} sampleLabel="Use the sample print" onSample={() => void openSample()}
      opening={opening} dropping={dropping} failure={failure ?? build.error} onDismiss={() => setFailure(null)} viewport={viewport}
      status={opening ? `Opening ${opening}` : exporting ?? (build.busy ? 'Updating' : picture ? 'Up to date' : 'Ready')} busy={!!opening || !!exporting || build.busy}
      actions={<>
        <button className="btn line" onClick={printInks} disabled={!model || !!exporting}>Print ink sheet</button>
        <button className="btn solid" onClick={saveAll} disabled={!model || !!exporting || tooBig} title="Save every plate as SVG and PNG, the composite and the notes (Cmd S)">Save all files</button>
      </>}
      facts={<>{picture && <span>{Math.round(zoom * 100)}%</span>}{build.done && <span>Built in {Math.round(build.done.ms)} ms</span>}</>}
      inspector={<>
        <Section title="Inks" aside={model ? `Average miss ${model.error.mean.toFixed(1)} ΔE` : undefined}>
          <Slider label="Ink count" value={settings.inkCount} min={Math.max(1, settings.locked.length)} max={MAX_INKS} onChange={(inkCount) => set({ inkCount })} />
          <div className="field"><span className="label">Paper</span><ColorInput label="Paper color" value={settings.paper} onChange={(paper) => set({ paper })} /></div>
          {model && (
            <table className="table inks">
              <thead><tr><th>Show</th><th>Ink</th><th>Color</th><th className="n">Prints</th><th>Lock</th></tr></thead>
              <tbody>{model.plates.map((p) => (
                <tr key={p.hex} className="pick" aria-selected={p === plate} onClick={() => setSelected(p.number)}>
                  <td><label className="check"><input type="checkbox" aria-label={`Show ${p.name}`} checked={!hidden.has(p.hex)} onChange={() => toggle(p.hex)} /></label></td>
                  <td><button className="linkish" onClick={() => { setSelected(p.number); setView('plate') }} title="See this plate">{p.name}</button></td>
                  <td onClick={(e) => e.stopPropagation()}><ColorInput label={`Color of ${p.name}`} value={p.hex} onChange={(hex) => lock(p, { hex })} /></td>
                  <td className="n">{percent(p.areaPx / total)}</td>
                  <td onClick={(e) => e.stopPropagation()}><label className="check"><input type="checkbox" aria-label={`Lock ${p.name}`} checked={settings.locked.some((i) => i.hex === p.hex)} onChange={(e) => (e.target.checked ? lock(p, {}) : unlock(p))} /></label></td>
                </tr>
              ))}</tbody>
            </table>
          )}
          {plate && <div className="field"><label htmlFor="ink-name">Name of ink {plate.number}</label><input id="ink-name" type="text" maxLength={40} defaultValue={plate.name} key={`${plate.hex}:${plate.name}`} onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== plate.name) lock(plate, { name }) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></div>}
          <p>Changing or naming an ink locks it. Unlocked inks are picked again whenever something changes.</p>
          {model?.plates.some((p) => p.areaPx / total < 0.0005) && <p className="alert">{model.plates.filter((p) => p.areaPx / total < 0.0005).map((p) => p.name).join(' and ')} would print almost nothing. Use fewer inks, or merge less.</p>}
          {model && model.plates.length < settings.inkCount && <p className="alert">Only {model.plates.length} {model.plates.length === 1 ? 'ink is' : 'inks are'} of any use here.</p>}
        </Section>

        <Section title="My inks">
          <textarea aria-label="My inks, one per line" rows={3} spellCheck={false} placeholder={'Fluorescent pink #FF48B0\nBlue #0078BF'} value={shelfText} onChange={(e) => { setShelfText(e.target.value); if (!shelfText && e.target.value) setUseShelf(true) }} />
          <Check label={`Choose only from this list${shelf.colors.length ? ` of ${shelf.colors.length}` : ''}`} checked={useShelf} disabled={!shelf.colors.length} onChange={setUseShelf} />
          {shelf.bad.length > 0 && <p className="alert">No hex color in: {shelf.bad.slice(0, 3).join(', ')}{shelf.bad.length > 3 ? ` and ${shelf.bad.length - 3} more` : ''}</p>}
        </Section>

        <Section title="Bare paper" aside={model ? `${percent((total - model.visiblePx + model.paperPx) / total)} of the artwork` : undefined}>
          <Check label="Let the paper show where it is closest" checked={settings.paperShows} onChange={(paperShows) => set({ paperShows })} />
          <Check label="Leave the background unprinted" checked={settings.dropBackground} onChange={(dropBackground) => set({ dropBackground })} title="The color that covers most of the picture’s edge, wherever it is joined to the edge" />
          {model && settings.dropBackground && <p>{model.backgroundPx ? `${percent(model.backgroundPx / total)} of the artwork left out as background.` : 'The edge is already bare paper.'}</p>}
        </Section>

        <Section title="Shapes">
          <Select label="Detail" value={settings.detail} onChange={(detail) => set({ detail })} options={[{ value: 'crisp', label: 'Keep fine detail' }, { value: 'painterly', label: 'Cleaner shapes' }, { value: 'broad', label: 'Broad shapes' }]} />
          <Slider label="Merge under" value={settings.minAreaMm2} min={0} max={50} step={0.5} unit="mm²" onChange={(minAreaMm2) => set({ minAreaMm2 })} title="Patches smaller than this join a neighbor" />
          <Slider label="Simplify" value={settings.simplifyMm} min={0} max={1} step={0.02} unit="mm" onChange={(simplifyMm) => set({ simplifyMm })} title="How far a curve may stray to save points" />
          {model && <p>Cleaning up changed {percent(model.cleanup.pixels / Math.max(1, model.visiblePx))} of the picture.</p>}
        </Section>

        <SizeFields settings={settings} ratio={picture ? picture.buffer.height / picture.buffer.width : null} pageName="Each plate" onChange={set} />

        <Section title="Files">
          {view === 'plate' && <div className="field"><span className="label">Show plate in</span><Segmented label="Show plate in" wide value={asInk} onChange={setAsInk} options={[{ value: 'black', label: 'Black' }, { value: 'ink', label: 'Its ink' }]} /></div>}
          <Select label="PNG plates" value={dpi} onChange={setDpi} options={DPI.map((d) => ({ value: d, label: `${d} dpi` }))} />
          <Select label="Traced at" value={side} onChange={setSide} options={traceOptions(longSide)} title="Longest side the shapes are traced from. Screen and files always use the same one." />
          {picture && <Key rows={[['File', `${picture.fileWidth} x ${picture.fileHeight} px`], ['Traced from', `${shape.width} x ${shape.height} px`], ['PNG size', `${pngSize[0]} x ${pngSize[1]} px`], ['One traced pixel', formatLength(place.scaleX, 'mm')]]} />}
          {tooBig && <p className="alert">PNG plates this large cannot be drawn. Lower the dpi or the size.</p>}
          {plate && <button className="btn line wide" style={{ marginTop: 8 }} onClick={savePlate} disabled={!!exporting}>Save plate {plate.number} as SVG</button>}
          <p>{CAVEAT}</p>
        </Section>
      </>}
    >
      <Viewport ref={viewport} width={shape.width} height={shape.height} draw={draw} fitKey={`${picture?.id}:${side}`} onView={(v) => setZoom(v.scale)}
        label={picture ? `${VIEWS.find((v) => v.value === view)!.label} view of ${picture.name}` : 'No picture open'}
        ruler={picture ? { perUnit: fromMm(place.scaleX, settings.unit), perUnitY: fromMm(place.scaleY, settings.unit), unit: settings.unit } : undefined} />
    </Shell>
  )
}
