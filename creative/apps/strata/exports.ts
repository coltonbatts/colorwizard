/** STRATA's files. Pure text in, text out: the same picture and settings always give the same bytes. */
import { slotLoopsToSvgPath, unionLoops, type VectorGeometry } from '../../../lib/creative-engine/contours'
import { formatLength } from '../../../lib/creative-engine/physical'
import { escapeXml, mm, registrationMarks, svgDocument } from '../../../lib/creative-engine/svg'
import { pagePlacement, stackHeights, type Finding, type StrataModel, type StrataSettings } from './strata'

const MARK = { sizeMm: 6, strokeMm: 0.1 }
const HAIRLINE = 0.05
export const CAVEAT = 'The layers are the picture’s tones, not real depth. Nothing here has been test cut: check scale, thickness and small parts on scrap first.'

export interface ExportInfo {
  pictureName: string
  fileWidth: number
  fileHeight: number
}

const two = (n: number) => String(n).padStart(2, '0')
export const layerFile = (n: number) => (n === 0 ? '00-backing.svg' : `${two(n)}-layer.svg`)

export function strataFiles(model: StrataModel, geometry: VectorGeometry, settings: StrataSettings, findings: Finding[], info: ExportInfo): Record<string, string> {
  const place = pagePlacement(settings, model.width, model.height)
  const page = { widthMm: place.pageWidth, heightMm: place.pageHeight }
  const path = (level: number) => slotLoopsToSvgPath(unionLoops(geometry, (s) => s >= level), geometry.arcs, place)
  const marks = settings.marks ? registrationMarks(page, settings.marginMm, MARK) : ''
  const cut = settings.cutStyle === 'filled'
    ? 'fill="#000000" fill-rule="evenodd"'
    : `fill="none" stroke="#FF0000" stroke-width="${HAIRLINE}"`
  const paths = model.layers.map((l) => path(l.number - 1))
  const files: Record<string, string> = {}
  const guide = (index: number) => {
    const next = settings.guides ? paths[index] : undefined
    return next ? `<path id="placement-guide" d="${next}" fill="none" stroke="#0000FF" stroke-width="${HAIRLINE}"/>` : ''
  }

  if (settings.backing) {
    const rect = `M${mm(place.offsetX)} ${mm(place.offsetY)}h${mm(settings.widthMm)}v${mm(settings.heightMm)}h${mm(-settings.widthMm)}Z`
    files[layerFile(0)] = svgDocument(page, `${info.pictureName}, backing`, group([`<path id="backing" d="${rect}" ${cut}/>`, guide(0), marks]))
  }
  model.layers.forEach((layer, i) => {
    const shape = paths[i] ? `<path id="sheet-${two(layer.number)}" d="${paths[i]}" ${cut}/>` : `<!-- This sheet is empty: no part of the picture reaches its tone. -->`
    files[layerFile(layer.number)] = svgDocument(page, `${info.pictureName}, sheet ${layer.number} of ${model.layers.length}`, group([shape, guide(i + 1), marks]))
  })
  files['composite.svg'] = compositeSvg(model, geometry, settings, info, 'gray')
  files['assembly.json'] = `${JSON.stringify(assembly(model, settings, findings, info), null, 2)}\n`
  files['assembly-reference.html'] = referenceHtml(model, geometry, settings, findings, info)
  return files
}

const group = (parts: string[]) => parts.filter(Boolean).join('\n')

/** All sheets stacked in place, seen from above. */
export function compositeSvg(model: StrataModel, geometry: VectorGeometry, settings: StrataSettings, info: ExportInfo, tint: 'gray' | 'color'): string {
  const place = pagePlacement(settings, model.width, model.height)
  const page = { widthMm: place.pageWidth, heightMm: place.pageHeight }
  const body = model.layers.map((layer, i) => {
    const d = slotLoopsToSvgPath(unionLoops(geometry, (s) => s >= i), geometry.arcs, place)
    return d && `<path id="sheet-${two(layer.number)}" d="${d}" fill="${tint === 'gray' ? layer.gray : layer.color}" fill-rule="evenodd"/>`
  })
  return svgDocument(page, `${info.pictureName}, all sheets`, group([...body, settings.marks ? registrationMarks(page, settings.marginMm, MARK) : '']))
}

const r3 = (v: number) => Math.round(v * 1000) / 1000

export function assembly(model: StrataModel, settings: StrataSettings, findings: Finding[], info: ExportInfo) {
  const place = pagePlacement(settings, model.width, model.height)
  const stack = stackHeights(settings, model.layers.length)
  const cell = place.scaleX * place.scaleY
  return {
    format: 'strata-assembly',
    formatVersion: 1,
    picture: { name: info.pictureName, widthPx: info.fileWidth, heightPx: info.fileHeight },
    workingResolution: { widthPx: model.width, heightPx: model.height, mmPerPixel: [r3(place.scaleX), r3(place.scaleY)] },
    units: 'mm',
    page: { width: r3(place.pageWidth), height: r3(place.pageHeight), margin: r3(place.offsetX), origin: 'top left, x right, y down' },
    artwork: { width: r3(settings.widthMm), height: r3(settings.heightMm) },
    stack: { sheetThickness: settings.thicknessMm, gapBetweenSheets: settings.spacingMm, totalHeight: r3(stack.total), backing: settings.backing, raised: settings.top === 'light' ? 'light tones on top' : 'dark tones on top' },
    registrationMarks: settings.marks ? { ...MARK, corners: 4 } : null,
    sheets: [
      ...(settings.backing ? [{ file: layerFile(0), sheet: 0, bottom: 0, top: r3(settings.thicknessMm), areaMm2: r3(settings.widthMm * settings.heightMm), pieces: 1, holes: 0 }] : []),
      ...model.layers.map((l, i) => ({
        file: layerFile(l.number), sheet: l.number, bottom: r3(stack.layers[i].bottom), top: r3(stack.layers[i].top),
        areaMm2: r3(l.areaPx * cell), visibleFromAboveMm2: r3(l.visiblePx * cell), pieces: l.pieces, holes: l.holes,
        value: { from: r3(l.from), to: r3(l.to), scale: '0 black to 1 white, CIE L* / 100' }, averageColor: l.color, sameShapeAsSheetBelow: l.repeats,
      })),
    ],
    cleanup: { mergedRegions: model.cleanup.regions, movedAreaMm2: r3(model.cleanup.pixels * cell), shareOfPicture: r3(model.opaquePx ? model.cleanup.pixels / model.opaquePx : 0) },
    checks: findings.map(({ kind, severity, layer, text, detail }) => ({ kind, severity, sheet: layer, text, detail: detail ?? null })),
    settings,
    note: CAVEAT,
  }
}

/** One self-contained page to print: every sheet small, in order, with sizes and heights. */
export function referenceHtml(model: StrataModel, geometry: VectorGeometry, settings: StrataSettings, findings: Finding[], info: ExportInfo): string {
  const stack = stackHeights(settings, model.layers.length)
  const place = pagePlacement(settings, model.width, model.height)
  const cell = place.scaleX * place.scaleY
  const u = settings.unit
  // The thumbnails are small, so whole hundredths of a page unit are plenty.
  const thumb = { ...place, decimals: 1 }
  const box = `0 0 ${mm(place.pageWidth)} ${mm(place.pageHeight)}`
  const paths = model.layers.map((_, i) => slotLoopsToSvgPath(unionLoops(geometry, (s) => s >= i), geometry.arcs, thumb))
  const frame = `<rect x="${mm(place.offsetX)}" y="${mm(place.offsetY)}" width="${mm(settings.widthMm)}" height="${mm(settings.heightMm)}" fill="none" stroke="#999" stroke-width="${mm(place.pageWidth / 300)}"/>`
  const cells = [
    ...(settings.backing ? [`<li><svg viewBox="${box}"><rect x="${mm(place.offsetX)}" y="${mm(place.offsetY)}" width="${mm(settings.widthMm)}" height="${mm(settings.heightMm)}" fill="#d0d0d0"/></svg><b>0</b><span>Backing<br>0 to ${formatLength(settings.thicknessMm, u)}</span></li>`] : []),
    ...model.layers.map((l, i) => `<li><svg viewBox="${box}">${frame}${i > 0 ? `<path d="${paths[i - 1]}" fill="#e2e2e2" fill-rule="evenodd"/>` : ''}<path d="${paths[i]}" fill="#222" fill-rule="evenodd"/></svg><b>${l.number}</b><span>${formatLength(stack.layers[i].bottom, u)} to ${formatLength(stack.layers[i].top, u)}<br>${l.pieces === 1 ? '1 piece' : `${l.pieces} pieces`}, ${l.holes === 1 ? '1 hole' : `${l.holes} holes`}<br>${Math.round((l.areaPx * cell) / 100).toLocaleString('en-US')} cm²</span></li>`),
  ].join('\n')
  const warnings = findings.filter((f) => f.severity === 'warn')
  const list = warnings.slice(0, 10).map((f) => `<li>${escapeXml(f.text)}</li>`).join('') + (warnings.length > 10 ? `<li>${warnings.length - 10} more in assembly.json</li>` : '')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeXml(info.pictureName)}: assembly</title>
<style>
@page { margin: 12mm }
* { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact }
body { font: 10px/14px "Helvetica Neue", Helvetica, Arial, sans-serif; color: #000; max-width: 186mm; margin: 0 auto }
h1 { font-size: 20px; line-height: 24px; letter-spacing: -0.01em }
header { border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: end; gap: 24px }
header p { text-align: right }
ol { list-style: none; display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px }
ol li { break-inside: avoid; display: grid; grid-template-columns: 28px 1fr; gap: 2px 4px }
ol li:first-child b { white-space: nowrap }
ol svg { grid-column: 1 / -1; width: 100%; max-height: 52mm; background: #fff }
ol b { font-size: 14px }
section { margin-top: 12px; border-top: 1px solid #000; padding-top: 6px; break-inside: avoid }
section ul { padding-left: 14px }
</style></head><body>
<header><h1>${escapeXml(info.pictureName)}</h1><p>Artwork ${formatLength(settings.widthMm, u)} x ${formatLength(settings.heightMm, u)}<br>Sheet ${formatLength(place.pageWidth, u)} x ${formatLength(place.pageHeight, u)}, ${formatLength(settings.thicknessMm, u)} thick${settings.spacingMm ? `, ${formatLength(settings.spacingMm, u)} apart` : ''}<br>Stack height ${formatLength(stack.total, u)}</p></header>
<ol>
${cells}
</ol>
<section><p>Build from the lowest number up. Black is the sheet; gray is the sheet under it. Heights are measured from the table.${settings.marks ? ' Line up the four corner marks.' : ''}</p></section>
${list ? `<section><b>Check before cutting</b><ul>${list}</ul></section>` : ''}
<section><p>${escapeXml(CAVEAT)}</p></section>
</body></html>
`
}
