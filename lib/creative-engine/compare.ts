/**
 * Pixel-by-pixel comparison of two aligned sRGB pictures of the same size.
 *
 * Three different questions, kept apart:
 *   lightness   difference in CIE L* (0..100): how much lighter or darker it LOOKS on a display
 *   color       CIEDE2000: how different it looks, hue and strength included
 *   light       log2 of the ratio of display-linear luminance. It describes the encoded pictures
 *               as shown, not scene exposure: a camera's tone curve sits between the two. It is
 *               undefined (NaN) where either picture is clipped or too close to black.
 */
import { luminance8, luminanceToLstar, writeLab65 } from './color'
import { ciede2000 } from './deltaE'
import type { PixelBuffer } from './types'

export interface CompareOptions {
  /** Pixels where this is 0 are not compared */
  mask?: Uint8Array
  /** An 8-bit channel at or above this counts as clipped (default 254) */
  clipHigh?: number
  /** Relative luminance below this is too dark for a meaningful ratio (default 0.002, about code 6) */
  nearBlack?: number
}

export interface Comparison {
  width: number
  height: number
  /** 1 where both pictures have something to compare */
  valid: Uint8Array
  /** L* of B minus L* of A: positive where B is lighter. NaN where not compared. */
  deltaL: Float32Array
  /** CIEDE2000 between A and B. NaN where not compared. */
  deltaE: Float32Array
  /** log2(luminance B / luminance A). NaN where not compared, clipped or near black. */
  lightRatio: Float32Array
}

export function comparePictures(a: PixelBuffer, b: PixelBuffer, options: CompareOptions = {}): Comparison {
  const { width, height } = a
  if (b.width !== width || b.height !== height) throw new RangeError('Pictures must be aligned to the same size before they are compared')
  const { mask, clipHigh = 254, nearBlack = 0.002 } = options
  const n = width * height
  const valid = new Uint8Array(n)
  const deltaL = new Float32Array(n).fill(NaN)
  const deltaE = new Float32Array(n).fill(NaN)
  const lightRatio = new Float32Array(n).fill(NaN)
  const labA = new Float64Array(3)
  const labB = new Float64Array(3)
  for (let i = 0; i < n; i++) {
    const o = i * 4
    if ((mask && !mask[i]) || a.data[o + 3] < 128 || b.data[o + 3] < 128) continue
    valid[i] = 1
    const ar = a.data[o]
    const ag = a.data[o + 1]
    const ab = a.data[o + 2]
    const br = b.data[o]
    const bg = b.data[o + 1]
    const bb = b.data[o + 2]
    const ya = luminance8(ar, ag, ab)
    const yb = luminance8(br, bg, bb)
    deltaL[i] = luminanceToLstar(yb) - luminanceToLstar(ya)
    writeLab65(labA, 0, ar, ag, ab)
    writeLab65(labB, 0, br, bg, bb)
    deltaE[i] = ciede2000(labA[0], labA[1], labA[2], labB[0], labB[1], labB[2])
    const clipped = Math.max(ar, ag, ab) >= clipHigh || Math.max(br, bg, bb) >= clipHigh
    if (!clipped && ya >= nearBlack && yb >= nearBlack) lightRatio[i] = Math.log2(yb / ya)
  }
  return { width, height, valid, deltaL, deltaE, lightRatio }
}
