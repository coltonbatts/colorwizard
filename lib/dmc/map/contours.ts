/**
 * Thread Map outlines: the shared engine's label-map vectorizer, plus the two SVG documents
 * (color map and fabric transfer outline) that are specific to thread.
 */

import {
  CONTOUR_PROFILES,
  extractLabelGeometry,
  formatCoord as fmtCoord,
  interiorOutlineToSvgPath,
  slotLoopsToSvgPath,
  type VectorGeometry,
} from '../../creative-engine/contours'
import { DEFAULT_THREAD_MAP_DETAIL, type ThreadMapDetail, type ThreadMapResult } from './types'

export {
  extractBinaryMaskGeometry,
  getSlotNeighbors,
  interiorOutlineToSvgPath,
  slotBoundaryToSvgPath,
  slotLoopsToSvgPath,
  traceArc,
  traceSlotLoops,
} from '../../creative-engine/contours'
export type { CurveSink, SlotArcRef, SlotLoop, SlotNeighbor, VectorArc } from '../../creative-engine/contours'

export type ThreadMapVectorGeometry = VectorGeometry

/** Extracts watertight, smoothed arcs and per-slot closed loops from a thread slot map. */
export function extractThreadMapGeometry(
  slot: Uint8Array,
  width: number,
  height: number,
  slotCount: number,
  detail: ThreadMapDetail = DEFAULT_THREAD_MAP_DETAIL,
): ThreadMapVectorGeometry {
  return extractLabelGeometry(slot, width, height, slotCount, CONTOUR_PROFILES[detail] ?? CONTOUR_PROFILES.painterly)
}

/**
 * Generates a self-contained, infinite-DPI vector SVG document for the B&W Fabric Transfer Outline.
 */
export function buildThreadMapOutlineSvg(
  map: ThreadMapResult,
  mirror = false,
  geometry?: ThreadMapVectorGeometry,
): string {
  const geom = geometry ?? extractThreadMapGeometry(map.slot, map.width, map.height, map.slots.length, map.detail)
  const d = interiorOutlineToSvgPath(geom)
  const strokeWidth = fmtCoord(Math.max(0.55, Math.min(1.35, Math.max(map.width, map.height) / 560)))
  const pathEl = d
    ? `<path d="${d}" fill="none" stroke="#1b1a18" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`
    : ''
  const body = mirror
    ? `<g transform="translate(${map.width} 0) scale(-1 1)">${pathEl}</g>`
    : pathEl

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${map.width} ${map.height}" width="${map.width}" height="${map.height}"><rect width="${map.width}" height="${map.height}" fill="#ffffff"/>${body}</svg>`
}

/**
 * Generates a self-contained, infinite-DPI vector SVG document for the Painterly Color Map.
 * Each slot except the topmost uses a hairline same-color seam-seal stroke so PDF/browser
 * anti-aliasing never leaks background color along shared vector curves.
 */
export function buildThreadMapColorSvg(
  map: ThreadMapResult,
  geometry?: ThreadMapVectorGeometry,
): string {
  const geom = geometry ?? extractThreadMapGeometry(map.slot, map.width, map.height, map.slots.length, map.detail)
  const seamWidth = fmtCoord(Math.max(0.45, Math.min(0.9, Math.max(map.width, map.height) / 700)))
  const paths: string[] = []
  for (let i = 0; i < map.slots.length; i++) {
    const loops = geom.slotLoops[i]
    if (!loops || loops.length === 0) continue
    const d = slotLoopsToSvgPath(loops, geom.arcs)
    if (!d) continue
    const hex = map.slots[i].thread.hex
    const seamAttr = i < map.slots.length - 1
      ? ` stroke="${hex}" stroke-width="${seamWidth}" stroke-linejoin="round"`
      : ''
    paths.push(`<path d="${d}" fill="${hex}" fill-rule="evenodd"${seamAttr}/>`)
  }
  const clipId = 'tm-frame'
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${map.width} ${map.height}" width="${map.width}" height="${map.height}"><defs><clipPath id="${clipId}"><rect width="${map.width}" height="${map.height}"/></clipPath></defs><g clip-path="url(#${clipId})">${paths.join('')}</g></svg>`
}
