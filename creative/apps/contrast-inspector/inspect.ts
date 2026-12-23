/**
 * CONTRAST INSPECTOR: which touching areas of a picture are hard to tell apart in light and dark.
 *
 * The picture is simplified only to find the areas. Contrast is always measured on the original
 * pixels beside each edge, because the simplified colors give a different verdict on many edges.
 * Colors that never touch are never compared.
 */
import { analyzeBoundaries, type BoundarySegment, type RegionPair } from '../../../lib/creative-engine/boundaries'
import { absorbSmallRegions, cleanupLabels, CLEANUP_PROFILES } from '../../../lib/creative-engine/cleanup'
import { contrastRatio, hexToRgb, luminance8, oklabToSrgb8, rgbToHex, srgb8ToLab65, srgb8ToOklab } from '../../../lib/creative-engine/color'
import { ciede2000 } from '../../../lib/creative-engine/deltaE'
import { buildHistogram } from '../../../lib/creative-engine/histogram'
import { assignPixels, fitPalette } from '../../../lib/creative-engine/palette'
import { connectedRegions, type RegionMap } from '../../../lib/creative-engine/regions'
import { NO_LABEL, type DetailLevel, type PixelBuffer } from '../../../lib/creative-engine/types'

export interface InspectSettings {
  /** Colors the picture is simplified to while looking for areas */
  colors: number
  detail: DetailLevel
  /** Areas smaller than this share of the picture join a neighbor */
  minAreaShare: number
}

export const DEFAULTS: InspectSettings = { colors: 10, detail: 'painterly', minAreaShare: 0.0005 }

export interface Inspection {
  width: number
  height: number
  palette: string[]
  labels: Uint8Array
  regions: RegionMap
  segments: BoundarySegment[]
  pairs: RegionPair[]
  /** 1 for each segment that is only a fade */
  fade: Uint8Array
}

export function inspectPicture(picture: PixelBuffer, settings: InspectSettings): Inspection {
  if (!(settings.colors >= 2 && settings.colors <= 32)) throw new RangeError('Use 2 to 32 colors.')
  const { width, height, data } = picture
  const palette = fitPalette(buildHistogram(data), { size: settings.colors })
  // Nothing visible means nothing to label.
  const labels = palette.length === 0 ? new Uint8Array(width * height).fill(NO_LABEL) : cleanupLabels(assignPixels(data, palette), data, width, height, palette, CLEANUP_PROFILES[settings.detail])
  const minArea = Math.round(settings.minAreaShare * width * height)
  if (minArea > 1 && palette.length) absorbSmallRegions(labels, data, width, height, palette, { minArea })
  const regions = connectedRegions(labels, width, height)
  const { segments, pairs } = analyzeBoundaries(picture, labels, palette.length, regions)
  return { width, height, palette: palette.map((p) => p.hex), labels, regions, segments, pairs, fade: findFades(segments, pairs) }
}

export interface Limits {
  /** Edges with a ratio under this are weak */
  threshold: number
  /** Leave out pairs whose weak edge is shorter than this share of the picture's longer side */
  minLengthShare: number
  order: 'length' | 'contrast'
  /** Also count lines where the picture only fades and simplifying it made an edge */
  fades: boolean
}
export const DEFAULT_LIMITS: Limits = { threshold: 1.5, minLengthShare: 0.03, order: 'length', fades: false }

/**
 * Which segments are lines the simplifier drew through a smooth fade or through grain, where the
 * picture has no edge. An even fade has a sharpness near 0.5, a clean step 1. Where the two sides
 * are nearly the same color, grain alone can look like a step, so only a clean one counts.
 * Both cutoffs were set by eye on the sample print, two photographs and synthetic fades.
 */
export const FADE = 0.7
export const FAINT_FADE = 0.95
export const FAINT_DELTA_E = 3
function findFades(segments: readonly BoundarySegment[], pairs: readonly RegionPair[]): Uint8Array {
  const fade = new Uint8Array(segments.length)
  for (const p of pairs) {
    const faint = hexDeltaE(p.colorA, p.colorB) < FAINT_DELTA_E
    // Where sharpness could not be measured, trust the edge only if its colors clearly differ.
    for (const s of p.segments) if (faint ? !(segments[s].sharpness >= FAINT_FADE) : segments[s].sharpness < FADE) fade[s] = 1
  }
  return fade
}

export interface WeakPair extends RegionPair {
  /** 1-based place in the list */
  rank: number
  weakSegments: number[]
  /** CIEDE2000 between the two sides: high means hue still separates them */
  deltaE: number
  /** Middle of its longest weak run, in picture pixels */
  anchor: { x: number; y: number }
}

/** Pairs with enough weak edge to matter, worst first. */
export function weakPairs(inspection: Inspection, limits: Limits): WeakPair[] {
  const { segments, pairs, width, height } = inspection
  const least = limits.minLengthShare * Math.max(width, height)
  const out: WeakPair[] = []
  for (const pair of pairs) {
    const weakSegments = pair.segments.filter((s) => segments[s].contrast < limits.threshold && (limits.fades || !inspection.fade[s]))
    const weakLength = weakSegments.reduce((sum, s) => sum + segments[s].length, 0)
    if (!weakSegments.length || weakLength < least) continue
    out.push({ ...pair, weakLength, weakSegments, rank: 0, deltaE: hexDeltaE(pair.colorA, pair.colorB), anchor: middleOf(segments, weakSegments) })
  }
  out.sort((p, q) => (limits.order === 'length' ? q.weakLength - p.weakLength || p.contrast - q.contrast : p.contrast - q.contrast || q.weakLength - p.weakLength) || p.a - q.a || p.b - q.b)
  out.forEach((p, i) => { p.rank = i + 1 })
  return out
}

/** Middle of the longest run of consecutive segments on one outline. */
function middleOf(segments: BoundarySegment[], ids: number[]): { x: number; y: number } {
  let best: number[] = []
  let run: number[] = []
  let bestLength = -1
  let length = 0
  for (const id of ids) {
    const last = run[run.length - 1]
    if (last === undefined || id !== last + 1 || segments[id].arc !== segments[last].arc) {
      run = []
      length = 0
    }
    run.push(id)
    length += segments[id].length
    if (length > bestLength) {
      bestLength = length
      best = run.slice()
    }
  }
  const path = best.flatMap((id) => segments[id].path)
  const k = Math.floor(path.length / 4) * 2
  return { x: path[k], y: path[k + 1] }
}

export interface PalettePair {
  a: string
  b: string
  /** Contrast of the two simplified colors themselves */
  paletteContrast: number
  /** Lowest and highest measured contrast where they touch */
  minContrast: number
  maxContrast: number
  length: number
  weakLength: number
  /** Separate places where they touch */
  places: number
}

/** The same edges grouped by simplified color: "blue against green, everywhere it happens". */
export function palettePairs(inspection: Inspection, limits: Pick<Limits, 'threshold' | 'fades'>): PalettePair[] {
  const { palette, regions, segments, pairs } = inspection
  const groups = new Map<number, PalettePair>()
  for (const pair of pairs) {
    const i = Math.min(regions.label[pair.a], regions.label[pair.b])
    const j = Math.max(regions.label[pair.a], regions.label[pair.b])
    const key = i * palette.length + j
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { a: palette[i], b: palette[j], paletteContrast: hexRatio(palette[i], palette[j]), minContrast: Infinity, maxContrast: 0, length: 0, weakLength: 0, places: 0 }))
    const real = pair.segments.filter((s) => limits.fades || !inspection.fade[s])
    if (real.length) g.places++
    for (const s of real) {
      const { contrast, length } = segments[s]
      g.minContrast = Math.min(g.minContrast, contrast)
      g.maxContrast = Math.max(g.maxContrast, contrast)
      g.length += length
      if (contrast < limits.threshold) g.weakLength += length
    }
  }
  return [...groups.values()].filter((g) => g.places > 0).sort((p, q) => q.weakLength - p.weakLength || p.paletteContrast - q.paletteContrast)
}

export interface Totals {
  /** Without fades, unless they were asked for */
  edgeLength: number
  /** Share of all the lines between areas that are only fades */
  fadeShare: number
  weakShare: number
  /** Share of edge length where judging by the simplified colors would give the other verdict */
  simplifiedWrongShare: number
}

export function totals(inspection: Inspection, limits: Pick<Limits, 'threshold' | 'fades'>): Totals {
  const { palette, regions, segments } = inspection
  let edgeLength = 0
  let weak = 0
  let wrong = 0
  let all = 0
  let fade = 0
  const { threshold } = limits
  for (const [i, s] of segments.entries()) {
    all += s.length
    if (inspection.fade[i]) fade += s.length
    if (inspection.fade[i] && !limits.fades) continue
    edgeLength += s.length
    if (s.contrast < threshold) weak += s.length
    if (s.contrast < threshold !== hexRatio(palette[regions.label[s.a]], palette[regions.label[s.b]]) < threshold) wrong += s.length
  }
  return { edgeLength, fadeShare: all ? fade / all : 0, weakShare: edgeLength ? weak / edgeLength : 0, simplifiedWrongShare: edgeLength ? wrong / edgeLength : 0 }
}

/* ---------- Two colors by hand ---------- */

export const hexRatio = (a: string, b: string) => contrastRatio(luminance8(...hexToRgb(a)), luminance8(...hexToRgb(b)))
export function hexDeltaE(a: string, b: string): number {
  const p = srgb8ToLab65(...hexToRgb(a))
  const q = srgb8ToLab65(...hexToRgb(b))
  return ciede2000(p[0], p[1], p[2], q[0], q[1], q[2])
}

export interface Suggestion {
  /** Which color to change */
  side: 'a' | 'b'
  direction: 'lighter' | 'darker'
  hex: string
  contrast: number
  /** How far the color moves, ΔE00 */
  change: number
}

/**
 * The smallest lightness change to either color that reaches `target`, keeping its hue and
 * strength as far as the screen allows. Smallest move first; directions that cannot get there
 * are left out. A starting point only: it knows nothing about the rest of the picture.
 */
export function suggestFix(a: string, b: string, target: number): Suggestion[] {
  if (hexRatio(a, b) >= target) return []
  const out: Suggestion[] = []
  for (const side of ['a', 'b'] as const) {
    const own = side === 'a' ? a : b
    const other = side === 'a' ? b : a
    const [L, A, B] = srgb8ToOklab(...hexToRgb(own))
    for (const direction of ['lighter', 'darker'] as const) {
      const sign = direction === 'lighter' ? 1 : -1
      for (let step = 1; step <= 400; step++) {
        const next = L + (sign * step) / 400
        if (next < 0 || next > 1) break
        const hex = rgbToHex(...oklabToSrgb8(next, A, B))
        const contrast = hexRatio(hex, other)
        if (contrast < target) continue
        out.push({ side, direction, hex, contrast, change: hexDeltaE(own, hex) })
        break
      }
    }
  }
  return out.sort((p, q) => p.change - q.change)
}
