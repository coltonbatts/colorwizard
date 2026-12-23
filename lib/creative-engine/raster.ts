/** Pixel buffers: opacity, and deterministic downscaling in linear light. */
import { linearToSRGB, SRGB_TO_LINEAR } from './color'
import type { PixelBuffer } from './types'

/** 8-bit sRGB code of a linear-light value, by table (65,536 steps, so within one code of exact everywhere). */
const ENCODE = new Uint8Array(65536)
for (let i = 0; i < ENCODE.length; i++) ENCODE[i] = Math.round(linearToSRGB(i / 65535) * 255)

export function encodeLinear(v: number): number {
  return ENCODE[v <= 0 ? 0 : v >= 1 ? 65535 : Math.round(v * 65535)]
}

/** 1 where alpha is at least `alphaMin`, else 0. */
export function opaqueMask(rgba: ArrayLike<number>, alphaMin = 128): Uint8Array {
  const mask = new Uint8Array(rgba.length >> 2)
  for (let i = 0; i < mask.length; i++) mask[i] = rgba[i * 4 + 3] >= alphaMin ? 1 : 0
  return mask
}

/** The size that fits inside `longSide` without ever enlarging. */
export function fitWithin(width: number, height: number, longSide: number): { width: number; height: number } {
  const scale = Math.min(1, longSide / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/**
 * Area-averaging downscale. Colors are averaged as light (not as sRGB codes) and weighted by
 * alpha, so a transparent pixel's hidden color never shows. Same input, same output, on every
 * machine, unlike a canvas resize. Refuses to enlarge.
 */
export function downscale(source: PixelBuffer, width: number, height: number): PixelBuffer {
  if (width === source.width && height === source.height) return source
  if (width > source.width || height > source.height) throw new RangeError('downscale cannot enlarge a picture')
  const { data } = source
  const spansX = spans(source.width, width)
  const spansY = spans(source.height, height)
  const out = new Uint8ClampedArray(width * height * 4)
  const row = new Float64Array(width * 4)
  for (let y = 0; y < height; y++) {
    row.fill(0)
    let weightY = 0
    for (let k = spansY.start[y]; k < spansY.start[y + 1]; k++) {
      const sy = spansY.index[k]
      const wy = spansY.weight[k]
      weightY += wy
      for (let x = 0; x < width; x++) {
        for (let j = spansX.start[x]; j < spansX.start[x + 1]; j++) {
          const o = (sy * source.width + spansX.index[j]) * 4
          const a = data[o + 3]
          if (a === 0) continue
          const w = wy * spansX.weight[j] * a
          row[x * 4] += w * SRGB_TO_LINEAR[data[o]]
          row[x * 4 + 1] += w * SRGB_TO_LINEAR[data[o + 1]]
          row[x * 4 + 2] += w * SRGB_TO_LINEAR[data[o + 2]]
          row[x * 4 + 3] += w
        }
      }
    }
    const cell = weightY * (source.width / width)
    for (let x = 0; x < width; x++) {
      const total = row[x * 4 + 3]
      if (total === 0) continue
      const o = (y * width + x) * 4
      out[o] = encodeLinear(row[x * 4] / total)
      out[o + 1] = encodeLinear(row[x * 4 + 1] / total)
      out[o + 2] = encodeLinear(row[x * 4 + 2] / total)
      out[o + 3] = Math.round(total / cell)
    }
  }
  return { width, height, data: out }
}

/** For each output cell, the source cells it overlaps and by how much. */
function spans(from: number, to: number): { start: Int32Array; index: Int32Array; weight: Float64Array } {
  const start = new Int32Array(to + 1)
  const index: number[] = []
  const weight: number[] = []
  for (let i = 0; i < to; i++) {
    const lo = (i * from) / to
    const hi = ((i + 1) * from) / to
    for (let s = Math.floor(lo); s < Math.min(from, Math.ceil(hi)); s++) {
      const w = Math.min(hi, s + 1) - Math.max(lo, s)
      if (w > 1e-9) {
        index.push(s)
        weight.push(w)
      }
    }
    start[i + 1] = index.length
  }
  return { start, index: Int32Array.from(index), weight: Float64Array.from(weight) }
}
