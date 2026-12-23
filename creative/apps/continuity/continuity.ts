/**
 * CONTINUITY: how a comparison frame differs from a reference frame, measured where both have
 * picture. Everything is in the reference's frame; positions and sizes in settings are fractions
 * of the reference's width (x, dx) and height (y, dy), so they do not depend on resolution.
 *
 * Inputs are display-referred sRGB. Nothing here is a scene exposure: see `comparePictures`.
 */
import { valueMap } from '../../../lib/creative-engine/field'
import { comparePictures, type Comparison } from '../../../lib/creative-engine/compare'
import { luminance8, luminanceToLstar } from '../../../lib/creative-engine/color'
import { downscale } from '../../../lib/creative-engine/raster'
import { homographyFromQuads, invert, isConvexQuad, multiply, similarity, transformPoint, warp, type Matrix3, type Point, type Quad } from '../../../lib/creative-engine/transform'
import type { PixelBuffer } from '../../../lib/creative-engine/types'

export interface Alignment {
  mode: 'move' | 'corners'
  dx: number
  dy: number
  /** 1 is "just fits inside the reference" */
  scale: number
  degrees: number
  /** Where the comparison's corners land, clockwise from top left */
  corners: Quad
}

export interface Region {
  id: number
  name: string
  x: number
  y: number
  width: number
  height: number
}

export interface Tolerances {
  /** Flag a difference in L* above this */
  lightness: number
  /** Flag a ΔE00 above this */
  color: number
}

export const UNIT_CORNERS: Quad = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
export const NO_MOVE: Alignment = { mode: 'move', dx: 0, dy: 0, scale: 1, degrees: 0, corners: UNIT_CORNERS }
export const DEFAULT_TOLERANCES: Tolerances = { lightness: 3, color: 5 }
/** A region with less than this share of comparable pixels is reported as not measurable. */
export const MIN_VALID = 0.25

interface Size {
  width: number
  height: number
}

/** Takes comparison pixels to reference pixels, or null when the corners cross or collapse. */
export function placement(reference: Size, comparison: Size, a: Alignment): Matrix3 | null {
  const { width: W, height: H } = reference
  const { width: w, height: h } = comparison
  if (a.mode === 'corners') {
    const from: Quad = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }]
    const to = a.corners.map((p) => ({ x: p.x * W, y: p.y * H })) as unknown as Quad
    return homographyFromQuads(from, to)
  }
  const fit = Math.min(W / w, H / h)
  const base = similarity({ scale: fit, dx: (W - w * fit) / 2, dy: (H - h * fit) / 2 })
  return multiply(similarity({ scale: a.scale, degrees: a.degrees, center: { x: W / 2, y: H / 2 }, dx: a.dx * W, dy: a.dy * H }), base)
}

/** The comparison's corners in the reference frame, as fractions. */
export function placedCorners(reference: Size, comparison: Size, a: Alignment): Quad | null {
  const m = placement(reference, comparison, a)
  if (!m) return null
  const { width: w, height: h } = comparison
  return [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]) => {
    const p = transformPoint(m, x, y)
    return { x: p.x / reference.width, y: p.y / reference.height }
  }) as unknown as Quad
}

export interface Aligned {
  picture: PixelBuffer
  comparison: Comparison
  /** How much the comparison was enlarged to reach the reference's size; above 1 it lacks detail */
  enlarged: number
}

/** `reference` at working size; `comparison` at its own size. */
export function compareFrames(reference: PixelBuffer, comparison: PixelBuffer, a: Alignment): Aligned {
  const first = placement(reference, comparison, a)
  if (!first) throw new RangeError('The corners cross. Drag them back into a four-sided shape.')
  // Shrink before resampling, so fine detail averages out instead of flickering in and out.
  const c = [[0, 0], [comparison.width, 0], [comparison.width, comparison.height], [0, comparison.height]].map(([x, y]) => transformPoint(first, x, y))
  const across = Math.max(dist(c[0], c[1]), dist(c[3], c[2])) / comparison.width
  const down = Math.max(dist(c[1], c[2]), dist(c[0], c[3])) / comparison.height
  const factor = Math.max(across, down)
  let source = comparison
  if (factor < 0.99) source = downscale(comparison, Math.max(1, Math.round(comparison.width * factor)), Math.max(1, Math.round(comparison.height * factor)))
  const back: Matrix3 = [comparison.width / source.width, 0, 0, 0, comparison.height / source.height, 0, 0, 0, 1]
  const { picture, valid } = warp(source, multiply(first, back), reference.width, reference.height)
  return { picture, comparison: comparePictures(reference, picture, { mask: valid }), enlarged: Math.max(1, factor) }
}
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

export interface Stats {
  pixels: number
  /** Share of the area with picture in both frames */
  validShare: number
  /** Average L* of each frame over the compared pixels */
  lightnessA: number
  lightnessB: number
  /** Average L* difference; positive means the comparison is lighter */
  meanDeltaL: number
  p95AbsDeltaL: number
  meanDeltaE: number
  p95DeltaE: number
  /** Middle value of log2(luminance ratio) as displayed; NaN when nothing qualifies */
  lightRatio: number
  /** Share of compared pixels left out of the ratio for being clipped or near black */
  ratioSkipped: number
  overLightness: number
  overColor: number
}

type Area = Omit<Region, 'id' | 'name'>
const WHOLE: Area = { x: 0, y: 0, width: 1, height: 1 }
/** Everything that does not depend on the limits. */
export type BaseStats = Omit<Stats, 'overLightness' | 'overColor'>

function boundsOf({ width: W, height: H }: Size, area: Area) {
  const x0 = Math.max(0, Math.min(W - 1, Math.round(area.x * W)))
  const y0 = Math.max(0, Math.min(H - 1, Math.round(area.y * H)))
  return { x0, y0, x1: Math.max(x0 + 1, Math.min(W, Math.round((area.x + area.width) * W))), y1: Math.max(y0 + 1, Math.min(H, Math.round((area.y + area.height) * H))) }
}

/** Statistics over a rectangle in fractions of the frame; the whole frame by default. */
export function measureBase(reference: PixelBuffer, aligned: Aligned, area: Area = WHOLE): BaseStats {
  const W = reference.width
  const { x0, y0, x1, y1 } = boundsOf(reference, area)
  const { valid, deltaL, deltaE, lightRatio } = aligned.comparison
  const pixels = (x1 - x0) * (y1 - y0)
  const absL = new Float32Array(pixels)
  const dE = new Float32Array(pixels)
  const ratio = new Float32Array(pixels)
  let n = 0
  let measured = 0
  let a = 0
  let sumL = 0
  let sumE = 0
  for (let y = y0; y < y1; y++) for (let i = y * W + x0; i < y * W + x1; i++) {
    if (!valid[i]) continue
    a += lstar(reference, i)
    sumL += deltaL[i]
    sumE += deltaE[i]
    absL[n] = Math.abs(deltaL[i])
    dE[n++] = deltaE[i]
    if (Number.isFinite(lightRatio[i])) ratio[measured++] = lightRatio[i]
  }
  // Nearest rank, on the values that were kept.
  const rank = (values: Float32Array, count: number, q: number) => (count ? values.subarray(0, count).sort()[Math.max(0, Math.ceil(q * count) - 1)] : NaN)
  return {
    pixels, validShare: n / pixels, lightnessA: a / n, lightnessB: (a + sumL) / n, meanDeltaL: sumL / n, p95AbsDeltaL: rank(absL, n, 0.95),
    meanDeltaE: sumE / n, p95DeltaE: rank(dE, n, 0.95), lightRatio: rank(ratio, measured, 0.5), ratioSkipped: n ? (n - measured) / n : 0,
  }
}

/** Adds how much is over the limits. Quick enough to run while a limit is being dragged. */
export function withLimits(base: BaseStats, reference: Size, aligned: Aligned, tolerances: Tolerances, area: Area = WHOLE): Stats {
  const { x0, y0, x1, y1 } = boundsOf(reference, area)
  const { valid, deltaL, deltaE } = aligned.comparison
  let n = 0
  let overL = 0
  let overE = 0
  for (let y = y0; y < y1; y++) for (let i = y * reference.width + x0; i < y * reference.width + x1; i++) {
    if (!valid[i]) continue
    n++
    if (Math.abs(deltaL[i]) > tolerances.lightness) overL++
    if (deltaE[i] > tolerances.color) overE++
  }
  return { ...base, overLightness: overL / n, overColor: overE / n }
}

export const measure = (reference: PixelBuffer, aligned: Aligned, tolerances: Tolerances, area: Area = WHOLE): Stats =>
  withLimits(measureBase(reference, aligned, area), reference, aligned, tolerances, area)

const lstar = (p: PixelBuffer, i: number) => luminanceToLstar(luminance8(p.data[i * 4], p.data[i * 4 + 1], p.data[i * 4 + 2]))

/* ---------- Refining a rough alignment ---------- */

/**
 * Improves a move/scale/turn alignment by small steps, maximizing how well the light-and-dark
 * patterns correlate. Overall brightness and contrast changes do not affect the score. It only
 * finds the nearest good fit, so start roughly in place. Deterministic.
 */
export function refineAlignment(reference: PixelBuffer, comparison: PixelBuffer, start: Alignment): { alignment: Alignment; before: number; after: number } {
  const small = (p: PixelBuffer, side: number) => {
    const k = Math.min(1, side / Math.max(p.width, p.height))
    return downscale(p, Math.max(1, Math.round(p.width * k)), Math.max(1, Math.round(p.height * k)))
  }
  let best: Alignment = { ...start, mode: 'move' }
  let before = NaN
  let after = NaN
  for (const [side, steps] of [[96, [0.04, 0.02, 0.01]], [256, [0.006, 0.003, 0.0015, 0.0007]]] as const) {
    const a = small(reference, side)
    const b = small(comparison, side)
    const va = valueMap(a.data, a.width, a.height)
    const vb = valueMap(b.data, b.width, b.height)
    const score = (s: Alignment) => correlation(va, a, vb, b, placement(a, b, s))
    if (Number.isNaN(before)) before = score(start)
    let top = score(best)
    for (const step of steps) {
      for (let round = 0; round < 30; round++) {
        let improved = false
        for (const [key, size] of [['dx', step], ['dy', step], ['degrees', step * 60], ['scale', step]] as const) for (const sign of [1, -1]) {
          const next = { ...best, [key]: best[key] + sign * size }
          const s = score(next)
          if (s > top + 1e-6) {
            best = next
            top = s
            improved = true
          }
        }
        if (!improved) break
      }
    }
    after = top
  }
  return { alignment: best, before, after }
}

/** Pearson correlation of two value maps over their overlap; -1 when less than half overlaps. */
function correlation(va: Float32Array, a: Size, vb: Float32Array, b: Size, m: Matrix3 | null): number {
  const inverse = m && invert(m)
  if (!inverse) return -1
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) {
    const p = transformPoint(inverse, x + 0.5, y + 0.5)
    const u = p.x - 0.5
    const v = p.y - 0.5
    if (!(u >= 0 && v >= 0 && u <= b.width - 1 && v <= b.height - 1)) continue
    const x0 = Math.floor(u)
    const y0 = Math.floor(v)
    const x1 = Math.min(b.width - 1, x0 + 1)
    const y1 = Math.min(b.height - 1, y0 + 1)
    const fx = u - x0
    const fy = v - y0
    const q = (vb[y0 * b.width + x0] * (1 - fx) + vb[y0 * b.width + x1] * fx) * (1 - fy) + (vb[y1 * b.width + x0] * (1 - fx) + vb[y1 * b.width + x1] * fx) * fy
    const r = va[y * a.width + x]
    n++
    sa += r
    sb += q
    saa += r * r
    sbb += q * q
    sab += r * q
  }
  if (n < (a.width * a.height) / 2) return -1
  const va2 = saa - (sa * sa) / n
  const vb2 = sbb - (sb * sb) / n
  return va2 > 1e-9 && vb2 > 1e-9 ? (sab - (sa * sb) / n) / Math.sqrt(va2 * vb2) : -1
}

/* ---------- Saved setups ---------- */

export interface Setup {
  alignment: Alignment
  regions: Region[]
  tolerances: Tolerances
}

export const setupJson = (s: Setup, extra: Record<string, unknown> = {}) => `${JSON.stringify({ format: 'continuity-setup', formatVersion: 1, ...s, ...extra }, null, 2)}\n`

/** Reads a saved setup whole, or explains why it cannot. */
export function parseSetup(text: string): Setup {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('That file is not a Continuity setup.')
  }
  const o = raw as Record<string, unknown>
  if (!o || typeof o !== 'object' || o.format !== 'continuity-setup') throw new Error('That file is not a Continuity setup.')
  if (o.formatVersion !== 1) throw new Error('That setup was made by a newer version of Continuity.')
  const bad = () => new Error('That setup is damaged, so nothing was loaded.')
  const num = (v: unknown, min: number, max: number) => {
    if (typeof v !== 'number' || !(v >= min && v <= max)) throw bad()
    return v
  }
  const rec = (v: unknown) => {
    if (!v || typeof v !== 'object') throw bad()
    return v as Record<string, unknown>
  }
  const a = rec(o.alignment)
  const t = rec(o.tolerances)
  if ((a.mode !== 'move' && a.mode !== 'corners') || !Array.isArray(a.corners) || a.corners.length !== 4 || !Array.isArray(o.regions) || o.regions.length > 100) throw bad()
  const corners = a.corners.map((c) => ({ x: num(rec(c).x, -5, 5), y: num(rec(c).y, -5, 5) })) as unknown as Quad
  if (!isConvexQuad(corners)) throw bad()
  return {
    alignment: { mode: a.mode, dx: num(a.dx, -2, 2), dy: num(a.dy, -2, 2), scale: num(a.scale, 0.05, 20), degrees: num(a.degrees, -360, 360), corners },
    tolerances: { lightness: num(t.lightness, 0, 100), color: num(t.color, 0, 100) },
    regions: o.regions.map((v, i) => {
      const r = rec(v)
      if (typeof r.name !== 'string') throw bad()
      return { id: i + 1, name: r.name.slice(0, 60), x: num(r.x, 0, 1), y: num(r.y, 0, 1), width: num(r.width, 0.0001, 1), height: num(r.height, 0.0001, 1) }
    }),
  }
}
