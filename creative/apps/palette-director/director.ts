/**
 * PALETTE DIRECTOR: one palette for a set of pictures, and what sharing it costs each one.
 * All distances are CIEDE2000 on screen colors.
 */
import { coarsenHistogram, type Histogram } from '../../../lib/creative-engine/histogram'
import { rgbToHex, srgb8ToLab65 } from '../../../lib/creative-engine/color'
import { fitPalette, matchHistogram, mergeHistograms, parseHex } from '../../../lib/creative-engine/palette'
import { summarizeWeighted } from '../../../lib/creative-engine/stats'
import type { PaletteColor } from '../../../lib/creative-engine/types'
import type { NamedColor } from '../../shared/colorList'

export const MAX_COLORS = 32
/** Beyond this distance a color reads as a different color, not a shade of the same one. */
export const CLEAR_MISS = 10

export type Weighting = 'equal' | 'area' | 'manual'

export interface DirectorSettings {
  size: number
  weighting: Weighting
  /** Picture id to weight, for manual weighting. Missing means 1. */
  weights: Record<number, number>
  locked: NamedColor[]
  /** Choose only from these; null discovers colors in the pictures */
  shelf: NamedColor[] | null
}

export const DEFAULTS: DirectorSettings = { size: 8, weighting: 'equal', weights: {}, locked: [], shelf: null }

export interface PictureInput {
  id: number
  histogram: Histogram
  /** Pixels in the opened picture, for weighting by size */
  area: number
}

export interface Fit {
  mean: number
  median: number
  p95: number
  /** Share of the picture more than CLEAR_MISS away from its palette color */
  missShare: number
}

export interface PictureReport {
  id: number
  /** Share of the say this picture had in choosing the palette, 0..1 */
  weight: number
  shared: Fit
  /** With a palette of the same size chosen for this picture alone (from the same list, if one is set; locks ignored) */
  own: Fit
  ownPalette: string[]
  /** Share of the picture painted in each shared color, in palette order */
  usage: number[]
  /** Share of the picture in ten equal steps of L* (0..100) and of C* (0..100, the last step open) */
  lightness: number[]
  chroma: number[]
  /** Its own colors that the shared palette serves worst, by area and distance */
  lost: Array<{ hex: string; share: number; deltaE: number }>
}

export interface DirectorReport {
  palette: Array<{ hex: string; name: string; locked: boolean; usage: number }>
  pictures: PictureReport[]
  /** Over the whole set, with the chosen weighting */
  all: Fit
  own: Fit
}

export function checkDirector(s: DirectorSettings): string | null {
  if (!(s.size >= 1 && s.size <= MAX_COLORS)) return `Use 1 to ${MAX_COLORS} colors.`
  if (s.locked.length > s.size) return `${s.locked.length} colors are locked, so the palette cannot be smaller.`
  if (s.locked.some((c) => !parseHex(c.hex))) return 'A locked color is not a hex color.'
  if (s.shelf && s.shelf.length === 0) return 'Your color list is empty.'
  if (s.shelf?.some((c) => !parseHex(c.hex))) return 'A color in your list is not a hex color.'
  return null
}

/** Each picture's share of the say, adding up to 1. Pictures with nothing visible have none. */
export function shareOfSay(pictures: readonly PictureInput[], s: DirectorSettings): number[] {
  const raw = pictures.map((p) => (p.histogram.total === 0 ? 0 : s.weighting === 'equal' ? 1 : s.weighting === 'area' ? p.area : Math.max(0, s.weights[p.id] ?? 1)))
  const total = raw.reduce((a, b) => a + b, 0)
  return raw.map((w) => (total ? w / total : 0))
}

/** The shared palette, darkest first. */
export function choosePalette(pictures: readonly PictureInput[], s: DirectorSettings): PaletteColor[] {
  const problem = checkDirector(s)
  if (problem) throw new RangeError(problem)
  const merged = mergeHistograms(pictures.map((p) => p.histogram), shareOfSay(pictures, s))
  const palette = fitPalette(merged, { size: s.size, locked: s.locked.map((c) => c.hex), candidates: s.shelf?.map((c) => c.hex) })
  return palette.sort((a, b) => a.oklab.L - b.oklab.L || a.hex.localeCompare(b.hex))
}

const NOTHING: Fit = { mean: 0, median: 0, p95: 0, missShare: 0 }

function fitOf(deltaE: ArrayLike<number>, count: ArrayLike<number>): Fit {
  let miss = 0
  let total = 0
  for (let i = 0; i < count.length; i++) {
    total += count[i]
    if (deltaE[i] > CLEAR_MISS) miss += count[i]
  }
  if (total === 0) return NOTHING
  const { mean, median, p95 } = summarizeWeighted(deltaE, count)
  return { mean, median, p95, missShare: miss / total }
}

export function analyzeSet(pictures: readonly PictureInput[], s: DirectorSettings): DirectorReport {
  const palette = choosePalette(pictures, s)
  const say = shareOfSay(pictures, s)
  const names = new Map([...(s.shelf ?? []), ...s.locked].map((c) => [parseHex(c.hex)!, c.name]))
  const lockedHexes = new Set(s.locked.map((c) => parseHex(c.hex)!))
  const everyShared: number[] = []
  const everyOwn: number[] = []
  const everyWeight: number[] = []
  const usage = new Float64Array(palette.length)
  const reports = pictures.map((p, k): PictureReport => {
    const h = p.histogram
    const empty = { id: p.id, weight: say[k], shared: NOTHING, own: NOTHING, ownPalette: [], usage: palette.map(() => 0), lightness: Array(10).fill(0), chroma: Array(10).fill(0), lost: [] }
    if (h.total === 0 || palette.length === 0) return empty
    const match = matchHistogram(h, palette)
    const ownPalette = fitPalette(h, { size: s.size, candidates: s.shelf?.map((c) => c.hex) })
    const own = matchHistogram(h, ownPalette)
    const used = palette.map(() => 0)
    const lightness = Array<number>(10).fill(0)
    const chroma = Array<number>(10).fill(0)
    for (let i = 0; i < h.size; i++) {
      const share = h.count[i] / h.total
      used[match.index[i]] += share
      const [L, a, b] = srgb8ToLab65(h.rgb[i * 3], h.rgb[i * 3 + 1], h.rgb[i * 3 + 2])
      lightness[Math.min(9, Math.floor(L / 10))] += share
      chroma[Math.min(9, Math.floor(Math.hypot(a, b) / 10))] += share
      everyShared.push(match.deltaE[i])
      everyOwn.push(own.deltaE[i])
      everyWeight.push(share * say[k])
    }
    used.forEach((u, i) => { usage[i] += u * say[k] })
    const groups = coarsenHistogram(h, 32)
    const far = matchHistogram(groups, palette)
    const lost = [...far.deltaE.keys()]
      .map((i) => ({ hex: rgbToHex(groups.rgb[i * 3], groups.rgb[i * 3 + 1], groups.rgb[i * 3 + 2]), share: groups.count[i] / groups.total, deltaE: far.deltaE[i] }))
      .filter((g) => g.deltaE > CLEAR_MISS && g.share >= 0.005)
      .sort((a, b) => b.share * b.deltaE - a.share * a.deltaE || a.hex.localeCompare(b.hex))
      .slice(0, 5)
    return { id: p.id, weight: say[k], shared: fitOf(match.deltaE, h.count), own: fitOf(own.deltaE, h.count), ownPalette: ownPalette.map((c) => c.hex), usage: used, lightness, chroma, lost }
  })
  return {
    palette: palette.map((c, i) => ({ hex: c.hex, name: names.get(c.hex) || `Color ${i + 1}`, locked: lockedHexes.has(c.hex), usage: usage[i] })),
    pictures: reports, all: fitOf(everyShared, everyWeight), own: fitOf(everyOwn, everyWeight),
  }
}

/**
 * What each picture costs the others: how much lower their average miss would be if this picture
 * had no say in the palette. A picture can fit the palette perfectly and still be the outlier,
 * because the palette bent to suit it; this is the number that shows it.
 */
export function pullOnOthers(pictures: readonly PictureInput[], s: DirectorSettings): number[] {
  const say = shareOfSay(pictures, s)
  const palette = choosePalette(pictures, s)
  const meanFor = (colors: PaletteColor[], skip: number) => {
    let sum = 0
    let total = 0
    pictures.forEach((p, k) => {
      if (k === skip || say[k] === 0 || colors.length === 0) return
      sum += fitOf(matchHistogram(p.histogram, colors).deltaE, p.histogram.count).mean * say[k]
      total += say[k]
    })
    return total ? sum / total : 0
  }
  return pictures.map((p, k) => {
    if (say[k] === 0 || pictures.length < 2) return 0
    const others = pictures.filter((_, i) => i !== k)
    const without = choosePalette(others, s)
    return meanFor(palette, k) - meanFor(without, k)
  })
}

/* ---------- Contact sheet ---------- */

export interface Cell {
  x: number
  y: number
  width: number
  height: number
}

/** Rows of pictures at one height per row, filling the width, in the given order. */
export function layoutSheet(aspects: readonly number[], width: number, gap: number, caption: number): { cells: Cell[]; height: number } {
  if (aspects.length === 0) return { cells: [], height: 0 }
  // Aim for a sheet about as wide as a landscape page.
  const total = aspects.reduce((a, b) => a + b, 0)
  const rows = Math.max(1, Math.round(Math.sqrt(total / 1.6)))
  const target = total / rows
  const cells: Cell[] = []
  let y = 0
  let start = 0
  while (start < aspects.length) {
    let end = start
    let sum = 0
    while (end < aspects.length && (end === start || Math.abs(sum + aspects[end] - target) <= Math.abs(sum - target))) sum += aspects[end++]
    // A short last row keeps the usual height instead of blowing up.
    const height = (width - gap * (end - start - 1)) / Math.max(sum, end === aspects.length ? target * 0.75 : 0)
    let x = 0
    for (let i = start; i < end; i++) {
      cells.push({ x, y, width: aspects[i] * height, height })
      x += aspects[i] * height + gap
    }
    y += height + caption + gap
    start = end
  }
  return { cells, height: y - gap }
}
