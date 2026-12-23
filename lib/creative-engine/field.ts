/**
 * Scalar fields (one Float32 per pixel, row-major, 0..1) and their split into tonal bands.
 */
import { luminance8, luminanceToValue01 } from './color'
import { NO_LABEL } from './types'

/** Perceptual value (0..1) of every pixel. */
export function valueMap(data: Uint8ClampedArray, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height)
  for (let i = 0; i < out.length; i++) out[i] = luminanceToValue01(luminance8(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]))
  return out
}

/** One running-mean pass along rows, edges clamped. */
function boxRows(src: Float32Array, dst: Float32Array, width: number, height: number, radius: number) {
  const span = radius * 2 + 1
  for (let y = 0; y < height; y++) {
    const base = y * width
    const last = base + width - 1
    let sum = 0
    for (let i = -radius; i <= radius; i++) sum += src[base + Math.min(width - 1, Math.max(0, i))]
    for (let x = 0; x < width; x++) {
      dst[base + x] = sum / span
      const add = base + x + radius + 1
      const drop = base + x - radius
      sum += src[add > last ? last : add] - src[drop < base ? base : drop]
    }
  }
}

/** The same along columns, a row at a time so memory is read in order. */
function boxColumns(src: Float32Array, dst: Float32Array, width: number, height: number, radius: number) {
  const span = radius * 2 + 1
  const sum = new Float64Array(width)
  for (let i = -radius; i <= radius; i++) {
    const row = Math.min(height - 1, Math.max(0, i)) * width
    for (let x = 0; x < width; x++) sum[x] += src[row + x]
  }
  for (let y = 0; y < height; y++) {
    const base = y * width
    const add = Math.min(height - 1, y + radius + 1) * width
    const drop = Math.max(0, y - radius) * width
    for (let x = 0; x < width; x++) {
      dst[base + x] = sum[x] / span
      sum[x] += src[add + x] - src[drop + x]
    }
  }
}

/** Three box passes each way: close to a Gaussian, edges clamped. */
export function blur(values: Float32Array, width: number, height: number, radius: number): Float32Array {
  const r = Math.max(0, Math.round(radius))
  if (r === 0) return values.slice()
  let a = values.slice()
  let b = new Float32Array(values.length)
  for (let pass = 0; pass < 3; pass++) {
    boxRows(a, b, width, height, r)
    ;[a, b] = [b, a]
    boxColumns(a, b, width, height, r)
    ;[a, b] = [b, a]
  }
  return a
}

/**
 * At most `k` band centers by 1-D k-means (on a 256-bin histogram, started at the quantiles,
 * so it is deterministic), dark to light. Pixels where `mask` is 0 do not count.
 */
export function valueCenters(values: Float32Array, k: number, mask?: Uint8Array): number[] {
  const BINS = 256
  const { hist, total } = valueHistogram(values, mask)
  if (total === 0) return []
  const binValue = (i: number) => (i + 0.5) / BINS
  // Start at the quantiles.
  let centers: number[] = []
  for (let j = 0; j < k; j++) {
    const target = ((j + 0.5) / k) * total
    let acc = 0
    let i = 0
    while (i < BINS - 1 && acc + hist[i] < target) acc += hist[i++]
    centers.push(binValue(i))
  }
  for (let iter = 0; iter < 50; iter++) {
    const sum = new Float64Array(k)
    const count = new Float64Array(k)
    for (let i = 0; i < BINS; i++) {
      if (!hist[i]) continue
      const j = nearest(centers, binValue(i))
      sum[j] += hist[i] * binValue(i)
      count[j] += hist[i]
    }
    const next = centers.map((c, j) => (count[j] ? sum[j] / count[j] : c))
    const moved = next.some((c, j) => Math.abs(c - centers[j]) > 1e-6)
    centers = next
    if (!moved) break
  }
  // Dark to light, and merge centers that landed on the same value (a flat picture has fewer bands).
  return [...new Set(centers.map((c) => Math.round(c * 1000) / 1000))].sort((x, y) => x - y)
}

/** 256-bin count of values 0..1. Pixels where `mask` is 0 do not count. */
export function valueHistogram(values: Float32Array, mask?: Uint8Array): { hist: Float64Array; total: number } {
  const hist = new Float64Array(256)
  let total = 0
  for (let i = 0; i < values.length; i++) {
    if (mask && !mask[i]) continue
    hist[Math.min(255, Math.max(0, Math.floor(values[i] * 256)))]++
    total++
  }
  return { hist, total }
}

/** Groups values into at most `k` bands: the centers, dark to light, and each pixel's band. */
export function valueBands(values: Float32Array, k: number): { centers: number[]; band: Uint8Array } {
  const centers = valueCenters(values, k)
  const band = new Uint8Array(values.length)
  for (let i = 0; i < values.length; i++) band[i] = nearest(centers, values[i])
  return { centers, band }
}

/**
 * How to cut the value range into bands:
 *   natural   between the k-means centers, where the picture's own tones separate
 *   even      equal steps of value between the darkest and lightest pixel
 *   area      each band holds about the same number of pixels
 */
export type BandMethod = 'natural' | 'even' | 'area'

/**
 * The `count - 1` cuts between bands, strictly increasing. May return FEWER: a flat picture has
 * fewer distinct tones than asked, and that is reported rather than padded.
 */
export function bandThresholds(values: Float32Array, count: number, method: BandMethod, mask?: Uint8Array): number[] {
  if (method === 'natural') {
    const centers = valueCenters(values, count, mask)
    return centers.slice(1).map((c, i) => (c + centers[i]) / 2)
  }
  const { hist, total } = valueHistogram(values, mask)
  if (total === 0) return []
  const cuts: number[] = []
  if (method === 'even') {
    let lo = Infinity
    let hi = -Infinity
    for (let i = 0; i < values.length; i++) {
      if (mask && !mask[i]) continue
      if (values[i] < lo) lo = values[i]
      if (values[i] > hi) hi = values[i]
    }
    if (hi - lo < 1e-6) return []
    for (let j = 1; j < count; j++) cuts.push(lo + ((hi - lo) * j) / count)
    return cuts
  }
  // below[b] = pixels in the bins under b; cut j goes where that is closest to j / count of them.
  const below = new Float64Array(257)
  for (let b = 0; b < 256; b++) below[b + 1] = below[b] + hist[b]
  let previous = 0
  for (let j = 1; j < count; j++) {
    const target = (j / count) * total
    let best = -1
    for (let b = previous + 1; b < 256; b++) {
      if (below[b] === below[previous] || below[b] === total) continue
      if (best === -1 || Math.abs(below[b] - target) < Math.abs(below[best] - target)) best = b
    }
    if (best === -1) break
    cuts.push(best / 256)
    previous = best
  }
  return cuts
}

/** Band of each pixel: how many thresholds its value reaches (value >= threshold). `NO_LABEL` where `mask` is 0. */
export function bandsFromThresholds(values: Float32Array, thresholds: readonly number[], mask?: Uint8Array): Uint8Array {
  const out = new Uint8Array(values.length)
  for (let i = 0; i < values.length; i++) {
    if (mask && !mask[i]) {
      out[i] = NO_LABEL
      continue
    }
    let b = 0
    while (b < thresholds.length && values[i] >= thresholds[b]) b++
    out[i] = b
  }
  return out
}

/**
 * Blur that ignores pixels where `mask` is 0: they neither contribute nor receive (their value is
 * returned as 0), so transparency never bleeds in as black.
 */
export function blurMasked(values: Float32Array, mask: Uint8Array, width: number, height: number, radius: number): Float32Array {
  if (Math.round(radius) <= 0) return values.map((v, i) => (mask[i] ? v : 0))
  if (mask.every((m) => m !== 0)) return blur(values, width, height, radius)
  const weight = Float32Array.from(mask, (m) => (m ? 1 : 0))
  const sum = blur(values.map((v, i) => (mask[i] ? v : 0)), width, height, radius)
  const total = blur(weight, width, height, radius)
  for (let i = 0; i < sum.length; i++) sum[i] = mask[i] && total[i] > 1e-6 ? sum[i] / total[i] : 0
  return sum
}

function nearest(centers: number[], v: number): number {
  let best = 0
  for (let j = 1; j < centers.length; j++) if (Math.abs(centers[j] - v) < Math.abs(centers[best] - v)) best = j
  return best
}

/** Pixels on a boundary between two bands, thickened to `thickness` px. */
export function bandEdges(band: Uint8Array, width: number, height: number, thickness: number): Uint8Array {
  const edge = new Uint8Array(band.length)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x
    if ((x + 1 < width && band[i] !== band[i + 1]) || (y + 1 < height && band[i] !== band[i + width])) edge[i] = 1
  }
  const r = Math.max(0, Math.floor((thickness - 1) / 2))
  if (r === 0) return edge
  const thick = new Uint8Array(band.length)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!edge[y * width + x]) continue
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const xx = x + dx
      const yy = y + dy
      if (xx >= 0 && yy >= 0 && xx < width && yy < height) thick[yy * width + xx] = 1
    }
  }
  return thick
}
