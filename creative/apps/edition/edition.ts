/**
 * EDITION: a picture as flat ink plates for spot-color printing.
 *
 * Every pixel gets exactly one ink, or bare paper. Plates meet edge to edge: there is no trap,
 * overprint, halftone or ink mixing here, and none is implied by the preview.
 */
import { absorbSmallRegions, cleanupLabels, CLEANUP_PROFILES } from '../../../lib/creative-engine/cleanup'
import { CONTOUR_PROFILES, extractLabelGeometry, slotLoopsToSvgPath, type VectorGeometry } from '../../../lib/creative-engine/contours'
import { buildHistogram } from '../../../lib/creative-engine/histogram'
import { assignPixels, fitPalette, labelError, paletteColor, parseHex } from '../../../lib/creative-engine/palette'
import { connectedRegions } from '../../../lib/creative-engine/regions'
import { summarize } from '../../../lib/creative-engine/stats'
import { NO_LABEL, type DetailLevel, type PixelBuffer } from '../../../lib/creative-engine/types'
import type { NamedColor } from '../../shared/colorList'
import type { SizeSettings } from '../../shared/SizeFields'

export const MAX_INKS = 12

export type Ink = NamedColor

export interface EditionSettings extends SizeSettings {
  inkCount: number
  /** Inks that must be used, exactly as given */
  locked: Ink[]
  /** Pick the remaining inks only from here; null finds them in the picture */
  shelf: Ink[] | null
  paper: string
  /** Leave paper bare where it is the closest color. Off, every visible pixel gets ink. */
  paperShows: boolean
  /** Leave the area joined to the picture's edge unprinted */
  dropBackground: boolean
  detail: DetailLevel
  simplifyMm: number
  minAreaMm2: number
}

export const DEFAULTS: EditionSettings = {
  inkCount: 4, locked: [], shelf: null, paper: '#FFFFFF', paperShows: true, dropBackground: false,
  detail: 'painterly', simplifyMm: 0, minAreaMm2: 1, widthMm: 200, heightMm: 200, unit: 'mm', marks: true, marginMm: 12,
}

export interface Plate extends Ink {
  /** 1-based, darkest ink first */
  number: number
  locked: boolean
  areaPx: number
  pieces: number
  /** Average ΔE00 between this ink and the picture where it prints */
  meanError: number
  /** Outline in picture pixels */
  path: string
}

export interface EditionModel {
  width: number
  height: number
  /** 0 paper, 1.. the plate number, NO_LABEL transparent */
  labels: Uint8Array
  plates: Plate[]
  paper: string
  /** Visible pixels left as bare paper */
  paperPx: number
  visiblePx: number
  backgroundPx: number
  cleanup: { pixels: number }
  /** ΔE00 of the finished print colors against the picture, over visible pixels */
  error: { mean: number; median: number; p95: number }
  vertices: number
}

export interface BuiltEdition {
  model: EditionModel
  geometry: VectorGeometry
}

export function checkEdition(s: EditionSettings): string | null {
  if (!(s.inkCount >= 1 && s.inkCount <= MAX_INKS)) return `Use 1 to ${MAX_INKS} inks.`
  if (!parseHex(s.paper)) return 'The paper color is not a hex color.'
  const seen = new Set<string>()
  for (const ink of s.locked) {
    const hex = parseHex(ink.hex)
    if (!hex) return `“${ink.hex}” is not a hex color.`
    if (seen.has(hex)) return `${hex} is locked twice.`
    seen.add(hex)
  }
  if (s.locked.length > s.inkCount) return `${s.locked.length} inks are locked, so the count cannot be ${s.inkCount}.`
  if (s.shelf && s.shelf.length === 0) return 'Your ink list is empty.'
  if (s.shelf) for (const ink of s.shelf) if (!parseHex(ink.hex)) return `“${ink.hex}” is not a hex color.`
  for (const v of [s.widthMm, s.heightMm]) if (!(v > 0 && v <= 5000)) return 'Width and height must be more than 0 and at most 5000 mm.'
  return null
}

export function buildEdition(picture: PixelBuffer, settings: EditionSettings): BuiltEdition {
  const problem = checkEdition(settings)
  if (problem) throw new RangeError(problem)
  const { width, height, data } = picture
  const paper = paletteColor(settings.paper)
  const locked = settings.locked.map((i) => ({ ...i, hex: parseHex(i.hex)! }))
  const names = new Map([...(settings.shelf ?? []).map((i) => [parseHex(i.hex)!, i.name] as const), ...locked.map((i) => [i.hex, i.name] as const)])
  const lockedHexes = new Set(locked.map((i) => i.hex))

  // Bare paper already stands for its own color, so the inks are chosen for what it cannot show.
  const histogram = buildHistogram(data)
  const held = settings.paperShows && !lockedHexes.has(paper.hex) ? [paper.hex] : []
  const fitted = fitPalette(histogram, { size: settings.inkCount + held.length, locked: [...held, ...lockedHexes], candidates: settings.shelf?.map((i) => i.hex) })
  const inks = fitted.slice(held.length).sort((a, b) => a.oklab.L - b.oklab.L || a.hex.localeCompare(b.hex))
  const palette = [paper, ...inks]

  let labels: Uint8Array
  if (settings.paperShows) labels = assignPixels(data, palette)
  else if (inks.length) labels = assignPixels(data, inks).map((l) => (l === NO_LABEL ? l : l + 1))
  else labels = assignPixels(data, [paper])

  const before = labels
  labels = cleanupLabels(labels, data, width, height, palette, CLEANUP_PROFILES[settings.detail])
  const mmPerPx = Math.sqrt((settings.widthMm / width) * (settings.heightMm / height))
  const minArea = Math.ceil(settings.minAreaMm2 / mmPerPx ** 2)
  if (settings.minAreaMm2 > 0 && minArea > 1) absorbSmallRegions(labels, data, width, height, palette, { minArea })
  let moved = 0
  for (let i = 0; i < labels.length; i++) if (labels[i] !== before[i]) moved++

  const backgroundPx = settings.dropBackground ? dropBackground(labels, width, height) : 0

  const base = CONTOUR_PROFILES[settings.detail]
  const geometry = extractLabelGeometry(labels, width, height, palette.length, { ...base, simplifyEpsilon: Math.max(base.simplifyEpsilon, settings.simplifyMm / mmPerPx) })
  const error = labelError(data, labels, palette)
  const areas = new Float64Array(palette.length)
  const sums = new Float64Array(palette.length)
  for (let i = 0; i < labels.length; i++) if (labels[i] !== NO_LABEL) {
    areas[labels[i]]++
    sums[labels[i]] += error[i]
  }
  const regions = connectedRegions(labels, width, height)
  const pieces = new Int32Array(palette.length)
  for (let r = 0; r < regions.count; r++) pieces[regions.label[r]]++
  const summary = summarize(error, labels.map((l) => (l === NO_LABEL ? 0 : 1)))
  return {
    geometry,
    model: {
      width, height, labels, paper: paper.hex, paperPx: areas[0], visiblePx: areas.reduce((a, b) => a + b, 0), backgroundPx, cleanup: { pixels: moved },
      error: { mean: summary.mean, median: summary.median, p95: summary.p95 },
      plates: inks.map((ink, i) => ({
        number: i + 1, hex: ink.hex, name: names.get(ink.hex) || `Ink ${i + 1}`, locked: lockedHexes.has(ink.hex),
        areaPx: areas[i + 1], pieces: pieces[i + 1], meanError: areas[i + 1] ? sums[i + 1] / areas[i + 1] : 0,
        path: slotLoopsToSvgPath(geometry.slotLoops[i + 1], geometry.arcs, { decimals: 2 }),
      })),
      vertices: geometry.arcs.reduce((sum, a) => sum + a.points.length / 2, 0),
    },
  }
}

/**
 * Finds the label that covers most of the picture's edge and turns every region of it that
 * reaches the edge into bare paper. Same-colored areas inside the picture stay.
 */
function dropBackground(labels: Uint8Array, width: number, height: number): number {
  const edge: number[] = []
  for (let x = 0; x < width; x++) edge.push(x, (height - 1) * width + x)
  for (let y = 1; y < height - 1; y++) edge.push(y * width, y * width + width - 1)
  const counts = new Map<number, number>()
  for (const i of edge) if (labels[i] !== NO_LABEL) counts.set(labels[i], (counts.get(labels[i]) ?? 0) + 1)
  const [main] = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] ?? []
  if (main === undefined || main === 0) return 0
  const regions = connectedRegions(labels, width, height)
  const drop = new Set(edge.filter((i) => labels[i] === main).map((i) => regions.id[i]))
  let count = 0
  for (let i = 0; i < labels.length; i++) if (labels[i] === main && drop.has(regions.id[i])) {
    labels[i] = 0
    count++
  }
  return count
}

/**
 * Turns overlapping soft-edged plate coverage into hard plates: each output pixel goes to the one
 * plate (or the paper) that covers most of it, so plates never overlap and leave no gaps.
 * `coverage` holds one alpha channel per plate. Returns 0 for paper or 1.. the plate.
 */
export function hardenPlates(coverage: Array<Uint8Array | Uint8ClampedArray>): Uint8Array {
  const n = coverage[0]?.length ?? 0
  const out = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    let total = 0
    let best = 0
    let plate = 0
    for (let p = 0; p < coverage.length; p++) {
      const c = coverage[p][i]
      total += c
      if (c > best) {
        best = c
        plate = p + 1
      }
    }
    if (best > 0 && best >= 255 - total) out[i] = plate
  }
  return out
}
