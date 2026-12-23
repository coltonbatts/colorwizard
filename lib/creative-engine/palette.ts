/**
 * Choosing a palette for one or many pictures, and sorting pixels into it.
 *
 * One algorithm does both jobs: k-medoids under CIEDE2000. To DISCOVER a palette the candidates
 * are the pictures' own colors, so every result is a color that really occurs. To CHOOSE from a
 * finite list (inks on the shelf, a swatch book) the candidates are that list.
 */
import { hexToRgb, rgbToHex, srgb8ToOklab, writeLab65 } from './color'
import { ciede2000 } from './deltaE'
import { coarsenHistogram, type Histogram } from './histogram'
import { selectMedoids } from './medoids'
import { MAX_LABELS, NO_LABEL, type PaletteColor } from './types'

/** Accepts #RGB or #RRGGBB, with or without the #. Returns null for anything else. */
export function parseHex(text: string): string | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim())
  if (!match) return null
  const digits = match[1].length === 3 ? [...match[1]].map((c) => c + c).join('') : match[1]
  return `#${digits.toUpperCase()}`
}

export function paletteColor(hex: string): PaletteColor {
  const parsed = parseHex(hex)
  if (!parsed) throw new RangeError(`"${hex}" is not a hex color`)
  const rgb = hexToRgb(parsed)
  const [L, a, b] = srgb8ToOklab(...rgb)
  return { hex: parsed, rgb, oklab: { L, a, b } }
}

/** CIELAB of each 3-byte color, 3 numbers each. */
export function labsOf(rgb: ArrayLike<number>): Float64Array {
  const out = new Float64Array(rgb.length)
  for (let i = 0; i < rgb.length; i += 3) writeLab65(out, i, rgb[i], rgb[i + 1], rgb[i + 2])
  return out
}

export interface FitPaletteOptions {
  /** Palette size, locked colors included */
  size: number
  /** Always in the palette, first and unchanged */
  locked?: readonly string[]
  /** Pick only from these colors. Without it, colors are discovered from the histogram. */
  candidates?: readonly string[]
  /** Colors fitted at most; more is finer and slower (default 600) */
  maxFitColors?: number
}

/**
 * The palette that keeps the weighted mean ΔE00 low. Locked colors come first in their given
 * order, the rest dark to light. May return fewer than `size` when the pictures have no use for
 * more. Deterministic.
 */
export function fitPalette(histogram: Histogram, options: FitPaletteOptions): PaletteColor[] {
  const { size, locked = [], candidates, maxFitColors = 600 } = options
  if (size > MAX_LABELS) throw new RangeError(`A palette can hold at most ${MAX_LABELS} colors`)
  const lockedHexes = unique(locked.map((h) => paletteColor(h).hex))
  if (histogram.total === 0) return lockedHexes.map(paletteColor)
  const fit = coarsenHistogram(histogram, maxFitColors)
  const pool: string[] = [...lockedHexes]
  if (candidates) pool.push(...candidates.map((h) => paletteColor(h).hex))
  else for (let i = 0; i < fit.size; i++) pool.push(rgbToHex(fit.rgb[i * 3], fit.rgb[i * 3 + 1], fit.rgb[i * 3 + 2]))
  const hexes = unique(pool)
  const n = fit.size
  const m = hexes.length
  const items = labsOf(fit.rgb)
  const choices = labsOf(hexes.flatMap((h) => hexToRgb(h)))
  const cost = new Float32Array(n * m)
  for (let i = 0; i < n; i++) for (let c = 0; c < m; c++) {
    cost[i * m + c] = ciede2000(items[i * 3], items[i * 3 + 1], items[i * 3 + 2], choices[c * 3], choices[c * 3 + 1], choices[c * 3 + 2])
  }
  const { chosen } = selectMedoids({
    n, m, cost, weight: fit.count.map((w) => w / fit.total), budget: Math.max(size, lockedHexes.length),
    fixed: lockedHexes.map((_, i) => i),
  })
  const rest = chosen.slice(lockedHexes.length).map((c) => paletteColor(hexes[c]))
  rest.sort((a, b) => a.oklab.L - b.oklab.L || a.hex.localeCompare(b.hex))
  return [...lockedHexes.map(paletteColor), ...rest]
}

const unique = (hexes: string[]) => [...new Set(hexes)]

/** Nearest palette index and its ΔE00 for every histogram color. Ties go to the earlier palette color. */
export function matchHistogram(histogram: Histogram, palette: readonly PaletteColor[]): { index: Uint8Array; deltaE: Float32Array } {
  const labs = labsOf(palette.flatMap((p) => p.rgb))
  const index = new Uint8Array(histogram.size)
  const deltaE = new Float32Array(histogram.size)
  const lab = new Float64Array(3)
  for (let i = 0; i < histogram.size; i++) {
    writeLab65(lab, 0, histogram.rgb[i * 3], histogram.rgb[i * 3 + 1], histogram.rgb[i * 3 + 2])
    const best = nearest(lab, labs)
    index[i] = best.index
    deltaE[i] = best.distance
  }
  return { index, deltaE }
}

function nearest(lab: Float64Array, labs: Float64Array): { index: number; distance: number } {
  let index = 0
  let distance = Infinity
  for (let p = 0; p < labs.length; p += 3) {
    const d = ciede2000(lab[0], lab[1], lab[2], labs[p], labs[p + 1], labs[p + 2])
    if (d < distance) {
      distance = d
      index = p / 3
    }
  }
  return { index, distance }
}

/**
 * Sorts every pixel into its nearest palette color by CIEDE2000. Pixels with alpha below
 * `alphaMin` get `NO_LABEL`. Each distinct color is matched once.
 */
export function assignPixels(rgba: ArrayLike<number>, palette: readonly PaletteColor[], alphaMin = 128): Uint8Array {
  if (palette.length === 0) throw new RangeError('The palette is empty')
  if (palette.length > MAX_LABELS) throw new RangeError(`A palette can hold at most ${MAX_LABELS} colors`)
  const labs = labsOf(palette.flatMap((p) => p.rgb))
  const known = new Map<number, number>()
  const lab = new Float64Array(3)
  const out = new Uint8Array(rgba.length >> 2)
  for (let i = 0; i < out.length; i++) {
    const o = i * 4
    if (rgba[o + 3] < alphaMin) {
      out[i] = NO_LABEL
      continue
    }
    const key = (rgba[o] << 16) | (rgba[o + 1] << 8) | rgba[o + 2]
    let index = known.get(key)
    if (index === undefined) {
      writeLab65(lab, 0, rgba[o], rgba[o + 1], rgba[o + 2])
      index = nearest(lab, labs).index
      known.set(key, index)
    }
    out[i] = index
  }
  return out
}

/** ΔE00 between each pixel and the palette color it was given. NaN where the label is `NO_LABEL`. */
export function labelError(rgba: ArrayLike<number>, labels: Uint8Array, palette: readonly PaletteColor[]): Float32Array {
  const labs = labsOf(palette.flatMap((p) => p.rgb))
  const known = new Map<number, number>()
  const lab = new Float64Array(3)
  const out = new Float32Array(labels.length).fill(NaN)
  for (let i = 0; i < labels.length; i++) {
    const p = labels[i]
    if (p === NO_LABEL) continue
    const o = i * 4
    const key = ((rgba[o] << 16) | (rgba[o + 1] << 8) | rgba[o + 2]) * 256 + p
    let d = known.get(key)
    if (d === undefined) {
      writeLab65(lab, 0, rgba[o], rgba[o + 1], rgba[o + 2])
      d = ciede2000(lab[0], lab[1], lab[2], labs[p * 3], labs[p * 3 + 1], labs[p * 3 + 2])
      known.set(key, d)
    }
    out[i] = d
  }
  return out
}

/** The picture repainted in palette colors, opaque where labeled and transparent elsewhere. */
export function paintLabels(labels: Uint8Array, palette: ReadonlyArray<{ rgb: readonly [number, number, number] }>): Uint8ClampedArray {
  const out = new Uint8ClampedArray(labels.length * 4)
  for (let i = 0; i < labels.length; i++) {
    if (labels[i] === NO_LABEL) continue
    const [r, g, b] = palette[labels[i]].rgb
    out[i * 4] = r
    out[i * 4 + 1] = g
    out[i * 4 + 2] = b
    out[i * 4 + 3] = 255
  }
  return out
}

/**
 * One histogram from several, each scaled so its pixels count for `weights[i]` in total. Equal
 * weights stop a large picture from outvoting a small one.
 */
export function mergeHistograms(histograms: readonly Histogram[], weights: readonly number[]): Histogram {
  const colors = new Map<number, number>()
  histograms.forEach((h, k) => {
    if (h.total === 0 || !(weights[k] > 0)) return
    const scale = weights[k] / h.total
    for (let i = 0; i < h.size; i++) {
      const key = (h.rgb[i * 3] << 16) | (h.rgb[i * 3 + 1] << 8) | h.rgb[i * 3 + 2]
      colors.set(key, (colors.get(key) ?? 0) + h.count[i] * scale)
    }
  })
  const keys = [...colors.keys()].sort((a, b) => a - b)
  const rgb = new Uint8Array(keys.length * 3)
  const count = new Float64Array(keys.length)
  const oklab = new Float64Array(keys.length * 3)
  let total = 0
  keys.forEach((key, i) => {
    rgb.set([key >> 16, (key >> 8) & 255, key & 255], i * 3)
    count[i] = colors.get(key)!
    total += count[i]
    oklab.set(srgb8ToOklab(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]), i * 3)
  })
  return { size: keys.length, rgb, count, oklab, total }
}
