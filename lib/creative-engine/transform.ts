/**
 * Projective transforms of a picture, applied to the pixels themselves.
 *
 * A `Matrix3` is row-major and maps (x, y) to ((ax + by + c) / w, (dx + ey + f) / w) with
 * w = gx + hy + i. Points are in pixels with corners at whole numbers and pixel centers at halves.
 */
import { SRGB_TO_LINEAR } from './color'
import { encodeLinear } from './raster'
import type { PixelBuffer } from './types'

export type Matrix3 = readonly [number, number, number, number, number, number, number, number, number]
export interface Point {
  x: number
  y: number
}
/** Corners clockwise from the top left. */
export type Quad = readonly [Point, Point, Point, Point]

export const IDENTITY: Matrix3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]

/** Solves `A x = b` by Gaussian elimination with partial pivoting. Returns null when A is singular. */
export function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length
  const m = A.map((row, i) => [...row, b[i]])
  for (let col = 0; col < n; col++) {
    let pivot = col
    for (let row = col + 1; row < n; row++) if (Math.abs(m[row][col]) > Math.abs(m[pivot][col])) pivot = row
    ;[m[col], m[pivot]] = [m[pivot], m[col]]
    if (Math.abs(m[col][col]) < 1e-12) return null
    for (let row = col + 1; row < n; row++) {
      const factor = m[row][col] / m[col][col]
      for (let j = col; j <= n; j++) m[row][j] -= factor * m[col][j]
    }
  }
  const x = new Array<number>(n).fill(0)
  for (let row = n - 1; row >= 0; row--) {
    x[row] = m[row][n]
    for (let col = row + 1; col < n; col++) x[row] -= m[row][col] * x[col]
    x[row] /= m[row][row]
  }
  return x
}

/** The transform that takes each corner of `from` to the same corner of `to`, or null when there is none. */
export function homographyFromQuads(from: Quad, to: Quad): Matrix3 | null {
  if (!isConvexQuad(from) || !isConvexQuad(to)) return null
  const A: number[][] = []
  const b: number[] = []
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i]
    const { x: u, y: v } = to[i]
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y])
    b.push(u, v)
  }
  const h = solveLinear(A, b)
  return h && [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1]
}

/** Strictly convex and not self-crossing, in either winding. */
export function isConvexQuad(quad: Quad): boolean {
  let sign = 0
  for (let i = 0; i < 4; i++) {
    const a = quad[i]
    const b = quad[(i + 1) % 4]
    const c = quad[(i + 2) % 4]
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
    if (!(Math.abs(cross) > 1e-9)) return false
    if (sign !== 0 && Math.sign(cross) !== sign) return false
    sign = Math.sign(cross)
  }
  return true
}

export function multiply(m: Matrix3, n: Matrix3): Matrix3 {
  const out: number[] = []
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out.push(m[r * 3] * n[c] + m[r * 3 + 1] * n[c + 3] + m[r * 3 + 2] * n[c + 6])
  return out as unknown as Matrix3
}

export function invert(m: Matrix3): Matrix3 | null {
  const [a, b, c, d, e, f, g, h, i] = m
  const A = e * i - f * h
  const B = f * g - d * i
  const C = d * h - e * g
  const det = a * A + b * B + c * C
  if (!(Math.abs(det) > 1e-14)) return null
  return [A / det, (c * h - b * i) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, (c * d - a * f) / det, C / det, (b * g - a * h) / det, (a * e - b * d) / det]
}

export function transformPoint(m: Matrix3, x: number, y: number): Point {
  const w = m[6] * x + m[7] * y + m[8]
  return { x: (m[0] * x + m[1] * y + m[2]) / w, y: (m[3] * x + m[4] * y + m[5]) / w }
}

/** Scale and rotate (degrees, clockwise on screen) about `center`, then move. */
export function similarity(options: { dx?: number; dy?: number; scale?: number; degrees?: number; center?: Point }): Matrix3 {
  const { dx = 0, dy = 0, scale = 1, degrees = 0, center = { x: 0, y: 0 } } = options
  const cos = Math.cos((degrees * Math.PI) / 180) * scale
  const sin = Math.sin((degrees * Math.PI) / 180) * scale
  return [cos, -sin, center.x - cos * center.x + sin * center.y + dx, sin, cos, center.y - sin * center.x - cos * center.y + dy, 0, 0, 1]
}

export interface WarpResult {
  picture: PixelBuffer
  /** 1 where the output pixel's center lands inside the source picture, on opaque pixels only */
  valid: Uint8Array
}

/**
 * Redraws `source` moved by `transform` (source to output coordinates) on a `width` x `height`
 * canvas: inverse mapping with bilinear sampling in linear light. Output pixels that nothing
 * covers are transparent and marked invalid, so an empty border can never be measured as black.
 *
 * Bilinear sampling reads 4 pixels, so shrinking by more than about 2x will alias: use
 * `downscale` first. At whole-pixel positions the source pixel is returned unchanged.
 */
export function warp(source: PixelBuffer, transform: Matrix3, width: number, height: number, alphaMin = 128): WarpResult {
  const inverse = invert(transform)
  if (!inverse) throw new RangeError('The transform collapses the picture and cannot be applied')
  const { data, width: sw, height: sh } = source
  const out = new Uint8ClampedArray(width * height * 4)
  const valid = new Uint8Array(width * height)
  const [a, b, c, d, e, f, g, h, i] = inverse
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = x + 0.5
      const py = y + 0.5
      const w = g * px + h * py + i
      if (w <= 1e-9 && w >= -1e-9) continue
      const u = (a * px + b * py + c) / w
      const v = (d * px + e * py + f) / w
      if (!(u >= 0 && v >= 0 && u <= sw && v <= sh)) continue
      const sx = Math.min(sw - 1, Math.max(0, u - 0.5))
      const sy = Math.min(sh - 1, Math.max(0, v - 0.5))
      // Snap away rounding noise so an identity or whole-pixel move is exact.
      const x0 = Math.floor(sx + 1e-6)
      const y0 = Math.floor(sy + 1e-6)
      const fx = Math.max(0, sx - x0)
      const fy = Math.max(0, sy - y0)
      const o = (y * width + x) * 4
      if (fx < 1e-6 && fy < 1e-6) {
        const s = (y0 * sw + x0) * 4
        out[o] = data[s]
        out[o + 1] = data[s + 1]
        out[o + 2] = data[s + 2]
        out[o + 3] = data[s + 3]
      } else {
        const x1 = Math.min(sw - 1, x0 + 1)
        const y1 = Math.min(sh - 1, y0 + 1)
        let r = 0
        let gr = 0
        let bl = 0
        let al = 0
        for (let k = 0; k < 4; k++) {
          const weight = (k & 1 ? fx : 1 - fx) * (k & 2 ? fy : 1 - fy)
          if (weight === 0) continue
          const s = ((k & 2 ? y1 : y0) * sw + (k & 1 ? x1 : x0)) * 4
          const wa = weight * data[s + 3]
          r += wa * SRGB_TO_LINEAR[data[s]]
          gr += wa * SRGB_TO_LINEAR[data[s + 1]]
          bl += wa * SRGB_TO_LINEAR[data[s + 2]]
          al += wa
        }
        if (al > 0) {
          out[o] = encodeLinear(r / al)
          out[o + 1] = encodeLinear(gr / al)
          out[o + 2] = encodeLinear(bl / al)
          out[o + 3] = Math.round(al)
        }
      }
      if (out[o + 3] >= alphaMin) valid[y * width + x] = 1
    }
  }
  return { picture: { width, height, data: out }, valid }
}
