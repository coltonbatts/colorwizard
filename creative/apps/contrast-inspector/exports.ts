import type { BoundarySegment } from '../../../lib/creative-engine/boundaries'
import { escapeXml } from '../../../lib/creative-engine/svg'
import { csvRow } from '../../shared/save'
import { hexRatio, palettePairs, totals, type Inspection, type InspectSettings, type Limits, type WeakPair } from './inspect'

export const CAVEAT = 'Contrast here is the ratio of light between the two sides of an edge, from 1 (the same) to 21 (black on white). It uses the WCAG formula as a measuring stick. It is not an accessibility check and proves nothing about compliance.'

/** Cuts the corners of a pixel-edge path, so a diagonal reads as a line and not as stairs. */
export function segmentPath(path: readonly number[], scale = 1, places = 1): string {
  const p = (x: number, y: number) => `${Number((x * scale).toFixed(places))} ${Number((y * scale).toFixed(places))}`
  let d = `M${p(path[0], path[1])}`
  for (let i = 0; i + 3 < path.length; i += 2) d += `L${p((path[i] + path[i + 2]) / 2, (path[i + 1] + path[i + 3]) / 2)}`
  return `${d}L${p(path[path.length - 2], path[path.length - 1])}`
}
export const segmentsPath = (segments: readonly BoundarySegment[], ids: Iterable<number>) => Array.from(ids, (i) => segmentPath(segments[i].path)).join('')

export function edgesSvg(inspection: Inspection, weak: readonly WeakPair[], title: string): string {
  const { width, height, segments } = inspection
  const listed = new Set(weak.flatMap((p) => p.weakSegments))
  const rest = segments.map((_, i) => i).filter((i) => !listed.has(i))
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<title>${escapeXml(title)}</title>
<path id="other-edges" fill="none" stroke="#999" stroke-width="0.75" d="${segmentsPath(segments, rest)}"/>
${weak.map((p) => `<path id="weak-${p.rank}" fill="none" stroke="#D61E14" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" d="${segmentsPath(segments, p.weakSegments)}"/>`).join('\n')}
</svg>
`
}

const r = (v: number, places = 2) => Number(v.toFixed(places))

export function pairsCsv(inspection: Inspection, weak: readonly WeakPair[], limits: Limits): string {
  const { palette, regions } = inspection
  const side = Math.max(inspection.width, inspection.height)
  return `${[csvRow(['rank', 'color_a', 'color_b', 'contrast', 'lowest_contrast', 'highest_contrast', 'simplified_contrast', 'dE00', `weak_edge_px_under_${limits.threshold}`, 'edge_px', 'weak_edge_share_of_long_side', 'x', 'y']),
    ...weak.map((p) => csvRow([p.rank, p.colorA, p.colorB, r(p.contrast), r(p.minContrast), r(p.maxContrast), r(hexRatio(palette[regions.label[p.a]], palette[regions.label[p.b]])), r(p.deltaE, 1), r(p.weakLength, 1), r(p.length, 1), r(p.weakLength / side, 3), p.anchor.x, p.anchor.y]))].join('\n')}\n`
}

export function reportJson(inspection: Inspection, weak: readonly WeakPair[], limits: Limits, settings: InspectSettings, picture: string): string {
  const t = totals(inspection, limits)
  return `${JSON.stringify({
    format: 'contrast-inspector-report', formatVersion: 1, picture, measuredAt: { width: inspection.width, height: inspection.height }, settings, limits,
    edges: { length: r(t.edgeLength, 1), weakShare: r(t.weakShare, 4), fadeShareOfAllLines: r(t.fadeShare, 4), simplifiedColorsWouldMisjudgeShare: r(t.simplifiedWrongShare, 4) },
    weakPairs: weak.map((p) => ({ rank: p.rank, colorA: p.colorA, colorB: p.colorB, contrast: r(p.contrast), lowest: r(p.minContrast), highest: r(p.maxContrast), deltaE00: r(p.deltaE, 1), weakLengthPx: r(p.weakLength, 1), lengthPx: r(p.length, 1), at: p.anchor })),
    colorPairs: palettePairs(inspection, limits).map((p) => ({ a: p.a, b: p.b, simplifiedContrast: r(p.paletteContrast), lowest: r(p.minContrast), highest: r(p.maxContrast), lengthPx: r(p.length, 1), weakLengthPx: r(p.weakLength, 1), places: p.places })),
    note: CAVEAT,
  }, null, 2)}\n`
}

export const headline = (weakShare: number, threshold: number) => (weakShare < 0.0005 ? `No edges are under ${threshold} to 1.` : `${(weakShare * 100).toFixed(weakShare < 0.1 ? 1 : 0)}% of the edges are under ${threshold} to 1.`)

export function reportHtml(inspection: Inspection, weak: readonly WeakPair[], limits: Limits, picture: string, images: { annotated: string; gray: string }): string {
  const t = totals(inspection, limits)
  const shown = weak.slice(0, 24)
  const chip = (hex: string) => `<svg width="22" height="12" viewBox="0 0 22 12"><rect x=".5" y=".5" width="21" height="11" fill="${hex}" stroke="#000" stroke-width=".5"/></svg> ${hex}`
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeXml(picture)} contrast</title>
<style>
@page { margin: 12mm }
* { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact }
body { font: 10px/14px "Helvetica Neue", Helvetica, Arial, sans-serif; color: #000; max-width: 186mm; margin: 0 auto }
h1 { font-size: 20px; line-height: 24px; letter-spacing: -0.01em; border-bottom: 2px solid #000; padding-bottom: 8px }
p { margin: 6px 0 }
.images { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; margin-top: 8px }
img { display: block; width: 100%; max-height: 100mm; object-fit: contain; object-position: left top }
table { width: 100%; border-collapse: collapse; margin-top: 10px; font-variant-numeric: tabular-nums }
th { font-weight: 400; text-align: right; border-bottom: 1px solid #000; padding: 2px 4px }
td { text-align: right; border-bottom: 1px solid #bbb; padding: 3px 4px; white-space: nowrap }
th:nth-child(-n+3), td:nth-child(-n+3) { text-align: left }
tr { break-inside: avoid }
svg { vertical-align: -2px }
</style></head><body>
<h1>${escapeXml(headline(t.weakShare, limits.threshold))}</h1>
<p>${escapeXml(picture)}, measured at ${inspection.width} x ${inspection.height} px. Red marks edges under the limit. Numbers match the table.${limits.fades ? '' : ` Smooth fades, ${(t.fadeShare * 100).toFixed(0)}% of the lines between areas, are not counted as edges.`}</p>
<div class="images"><img src="${images.annotated}" alt="Picture with weak edges marked"><img src="${images.gray}" alt="The picture in grayscale"></div>
${shown.length ? `<table><thead><tr><th></th><th>One side</th><th>Other side</th><th>Contrast</th><th>Range along edge</th><th>Color difference</th><th>Weak edge</th></tr></thead><tbody>
${shown.map((p) => `<tr><td>${p.rank}</td><td>${chip(p.colorA)}</td><td>${chip(p.colorB)}</td><td>${p.contrast.toFixed(2)}</td><td>${p.minContrast.toFixed(2)} to ${p.maxContrast.toFixed(2)}</td><td>${p.deltaE.toFixed(0)} ΔE</td><td>${Math.round(p.weakLength)} of ${Math.round(p.length)} px</td></tr>`).join('\n')}
</tbody></table>` : `<p>No pair has a weak edge longer than ${(limits.minLengthShare * 100).toFixed(0)}% of the picture’s long side.</p>`}
${weak.length > shown.length ? `<p>${weak.length - shown.length} more are in the CSV file.</p>` : ''}
<p>${escapeXml(CAVEAT)}</p>
</body></html>
`
}
