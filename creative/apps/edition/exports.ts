import { slotLoopsToSvgPath, type VectorGeometry } from '../../../lib/creative-engine/contours'
import { formatLength } from '../../../lib/creative-engine/physical'
import { escapeXml, mm, registrationMarks, svgDocument } from '../../../lib/creative-engine/svg'
import type { EditionModel, EditionSettings, Plate } from './edition'

const MARK = { sizeMm: 6, strokeMm: 0.1 }
export const CAVEAT = 'Colors are screen colors, not press colors. Plates meet edge to edge with no trap, so expect hairline gaps or overlaps if paper shifts. Nothing here has been test printed.'

const two = (n: number) => String(n).padStart(2, '0')
export const plateFile = (p: Plate, ext: string) => `${two(p.number)}-plate-${p.hex.slice(1).toLowerCase()}.${ext}`

export function pageOf(s: EditionSettings, width: number, height: number) {
  const margin = s.marks ? s.marginMm : 0
  return {
    page: { widthMm: s.widthMm + margin * 2, heightMm: s.heightMm + margin * 2 },
    place: { scaleX: s.widthMm / width, scaleY: s.heightMm / height, offsetX: margin, offsetY: margin, decimals: 3 },
  }
}

/** Plate outlines in page millimeters, in plate order. */
export const platePaths = (model: EditionModel, geometry: VectorGeometry, s: EditionSettings) => {
  const { place } = pageOf(s, model.width, model.height)
  return model.plates.map((p) => slotLoopsToSvgPath(geometry.slotLoops[p.number], geometry.arcs, place))
}

export function editionFiles(model: EditionModel, geometry: VectorGeometry, s: EditionSettings, info: { pictureName: string; fileWidth: number; fileHeight: number }): Record<string, string> {
  const { page, place } = pageOf(s, model.width, model.height)
  const paths = platePaths(model, geometry, s)
  const marks = s.marks ? registrationMarks(page, s.marginMm, MARK) : ''
  const slug = (p: Plate) => s.marks ? `<text x="${mm(s.marginMm * 1.5)}" y="${mm(s.marginMm / 2 + 1)}" font-family="Helvetica, Arial, sans-serif" font-size="3" fill="#000000">${escapeXml(`${p.number} of ${model.plates.length}  ${p.name}  ${p.hex}`)}</text>` : ''
  const files: Record<string, string> = {}
  const join = (parts: string[]) => parts.filter(Boolean).join('\n')
  model.plates.forEach((p, i) => {
    const shape = paths[i] ? `<path id="plate-${two(p.number)}" d="${paths[i]}" fill="#000000" fill-rule="evenodd"/>` : '<!-- Nothing prints on this plate. -->'
    files[plateFile(p, 'svg')] = svgDocument(page, `${info.pictureName}, plate ${p.number} of ${model.plates.length}, ${p.name}`, join([shape, slug(p), marks]))
  })
  files['composite.svg'] = svgDocument(page, `${info.pictureName}, all inks`, join([
    `<rect id="paper" width="${mm(page.widthMm)}" height="${mm(page.heightMm)}" fill="${model.paper}"/>`,
    '<!-- Each ink is drawn 0.05 mm wider here to hide screen seams. The plates are exact. -->',
    ...model.plates.map((p, i) => paths[i] && `<path id="ink-${two(p.number)}" d="${paths[i]}" fill="${p.hex}" fill-rule="evenodd" stroke="${p.hex}" stroke-width="0.1" stroke-linejoin="round"/>`),
    marks,
  ]))
  files['separations.json'] = `${JSON.stringify(manifest(model, s, info), null, 2)}\n`
  files['ink-reference.html'] = inkSheet(model, s, info, paths, `0 0 ${mm(page.widthMm)} ${mm(page.heightMm)}`, place.offsetX)
  return files
}

const r = (v: number, places = 3) => Number(v.toFixed(places))

function manifest(model: EditionModel, s: EditionSettings, info: { pictureName: string; fileWidth: number; fileHeight: number }) {
  const { page, place } = pageOf(s, model.width, model.height)
  const cell = place.scaleX * place.scaleY
  const total = model.width * model.height * cell
  return {
    format: 'edition-separations',
    formatVersion: 1,
    picture: { name: info.pictureName, widthPx: info.fileWidth, heightPx: info.fileHeight },
    workingResolution: { widthPx: model.width, heightPx: model.height },
    units: 'mm',
    page: { width: r(page.widthMm), height: r(page.heightMm), margin: r(place.offsetX), origin: 'top left, x right, y down' },
    artwork: { width: r(s.widthMm), height: r(s.heightMm) },
    registrationMarks: s.marks ? { ...MARK, corners: 4 } : null,
    paper: { hex: model.paper, bareAreaMm2: r(model.paperPx * cell), transparentAreaMm2: r(total - model.visiblePx * cell), backgroundLeftUnprintedMm2: r(model.backgroundPx * cell) },
    plates: model.plates.map((p) => ({ plate: p.number, svg: plateFile(p, 'svg'), png: plateFile(p, 'png'), name: p.name, hex: p.hex, chosenBy: p.locked ? 'you' : 'fit', areaMm2: r(p.areaPx * cell), shareOfArtwork: r((p.areaPx * cell) / total, 4), pieces: p.pieces, meanDeltaE00: r(p.meanError, 2) })),
    match: { metric: 'CIEDE2000 between the picture and the flat screen colors', mean: r(model.error.mean, 2), median: r(model.error.median, 2), p95: r(model.error.p95, 2) },
    cleanup: { shareOfPixelsMoved: r(model.visiblePx ? model.cleanup.pixels / model.visiblePx : 0, 5) },
    settings: s,
    note: CAVEAT,
  }
}

function inkSheet(model: EditionModel, s: EditionSettings, info: { pictureName: string }, paths: string[], box: string, margin: number): string {
  const total = model.width * model.height
  const rows = model.plates.map((p, i) => `<li><svg viewBox="${box}"><rect x="${mm(margin)}" y="${mm(margin)}" width="${mm(s.widthMm)}" height="${mm(s.heightMm)}" fill="none" stroke="#999" stroke-width="${mm(s.widthMm / 300)}"/><path d="${paths[i]}" fill="#000" fill-rule="evenodd"/></svg><svg class="chip" viewBox="0 0 10 10" preserveAspectRatio="none"><rect width="10" height="10" fill="${p.hex}"/></svg><div><b>${p.number} ${escapeXml(p.name)}</b><br>${p.hex}<br>${((p.areaPx / total) * 100).toFixed(1)}% of the artwork<br>Ink used: ____________</div></li>`).join('\n')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeXml(info.pictureName)}: inks</title>
<style>
@page { margin: 12mm }
* { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact }
body { font: 11px/15px "Helvetica Neue", Helvetica, Arial, sans-serif; color: #000; max-width: 186mm; margin: 0 auto }
header { border-bottom: 2px solid #000; padding-bottom: 8px; display: flex; justify-content: space-between; align-items: end; gap: 24px }
h1 { font-size: 20px; line-height: 24px; letter-spacing: -0.01em }
header p { text-align: right }
ol { list-style: none }
li { break-inside: avoid; display: grid; grid-template-columns: 48mm 28mm 1fr; gap: 6mm; align-items: center; padding: 3mm 0; border-bottom: 1px solid #bbb }
li svg { width: 100%; max-height: 34mm }
.chip { height: 28mm; border: 1px solid #000 }
b { font-size: 14px; line-height: 20px }
footer { margin-top: 5mm }
</style></head><body>
<header><h1>${escapeXml(info.pictureName)}</h1><p>${model.plates.length} ${model.plates.length === 1 ? 'ink' : 'inks'} on ${model.paper} paper<br>Artwork ${formatLength(s.widthMm, s.unit)} x ${formatLength(s.heightMm, s.unit)}</p></header>
<ol>
${rows}
</ol>
<footer>${escapeXml(CAVEAT)}</footer>
</body></html>
`
}
