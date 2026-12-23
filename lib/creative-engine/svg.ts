/**
 * SVG documents with a real size. One user unit is one millimeter: `width` and `height` are given
 * in mm and the viewBox has the same numbers, so every program that respects units opens the file
 * at the right scale, and files made with the same page line up exactly.
 */
import { formatCoord } from './contours'

export interface Page {
  widthMm: number
  heightMm: number
}

const DECIMALS = 3
export const mm = (v: number) => formatCoord(v, DECIMALS)

export function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

export function svgDocument(page: Page, title: string, body: string): string {
  const w = mm(page.widthMm)
  const h = mm(page.heightMm)
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">\n<title>${escapeXml(title)}</title>\n${body}\n</svg>\n`
}

export interface MarkStyle {
  /** Overall size of a mark, mm */
  sizeMm: number
  strokeMm: number
}

/** Path of one registration mark: a cross through a circle, centered on (x, y). */
export function registrationMarkPath(x: number, y: number, sizeMm: number): string {
  const r = sizeMm / 2
  const c = r * 0.55
  return `M${mm(x - r)} ${mm(y)}L${mm(x + r)} ${mm(y)}M${mm(x)} ${mm(y - r)}L${mm(x)} ${mm(y + r)}M${mm(x - c)} ${mm(y)}A${mm(c)} ${mm(c)} 0 1 0 ${mm(x + c)} ${mm(y)}A${mm(c)} ${mm(c)} 0 1 0 ${mm(x - c)} ${mm(y)}`
}

/** Centers of the four corner marks, in the middle of a margin that runs round the page. */
export function markCenters(page: Page, marginMm: number): Array<{ x: number; y: number }> {
  const m = marginMm / 2
  return [
    { x: m, y: m },
    { x: page.widthMm - m, y: m },
    { x: page.widthMm - m, y: page.heightMm - m },
    { x: m, y: page.heightMm - m },
  ]
}

/** The registration marks of a page as one group. Identical text for identical pages. */
export function registrationMarks(page: Page, marginMm: number, style: MarkStyle, color = '#000000'): string {
  const d = markCenters(page, marginMm).map((p) => registrationMarkPath(p.x, p.y, style.sizeMm)).join('')
  return `<path id="registration" d="${d}" fill="none" stroke="${color}" stroke-width="${mm(style.strokeMm)}"/>`
}
