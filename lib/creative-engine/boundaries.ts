/**
 * Contrast where two regions actually touch, measured on the original picture.
 *
 * Three levels, never mixed up:
 *   segment   a short run of one shared edge, with the colors found on each side of it
 *   region    two connected regions that touch, along all their shared segments
 *   palette   two palette colors, over every pair of regions that carry them (up to the caller)
 */
import { contrastRatio, linearToOklab, luminance8, rgbToHex, SRGB_TO_LINEAR, type Oklab } from './color'
import { arcPolylineLength, CONTOUR_PROFILES, extractLabelGeometry, type ContourProfile, type VectorGeometry } from './contours'
import { encodeLinear } from './raster'
import type { RegionMap } from './regions'
import { NO_LABEL, type PixelBuffer } from './types'

export interface BoundarySegment {
  /** Region ids, `a < b` */
  a: number
  b: number
  /** Index of the outline arc it belongs to */
  arc: number
  /** Edge path on the pixel corner lattice, `[x0, y0, x1, y1, ...]` */
  path: number[]
  /** Length along the smoothed outline, in pixels */
  length: number
  /** Relative luminance of the source beside the edge, on each side */
  luminanceA: number
  luminanceB: number
  /** WCAG 2 contrast ratio of those luminances */
  contrast: number
  /**
   * How abrupt the change is, 0..1. It compares the color jump across the edge with the change
   * over the same distance inside each side. 1 is a clean step between two flat areas; about 0.5
   * is an even fade that the label map happened to cut, where the picture has no edge at all.
   * Lowest of three distances (up to 20 pixels in), pooled over neighboring segments of the
   * same edge so that grain averages out. NaN where the areas are
   * too thin or the edge too jagged to look inside.
   */
  sharpness: number
}

export interface RegionPair {
  a: number
  b: number
  length: number
  /** Length-weighted source color beside the shared edge */
  colorA: string
  colorB: string
  luminanceA: number
  luminanceB: number
  /** Ratio of the two average sides */
  contrast: number
  /** Lowest and highest segment ratio along the edge */
  minContrast: number
  maxContrast: number
  /** Length of the shared edge whose own ratio is under the threshold asked for */
  weakLength: number
  segments: number[]
}

export interface BoundaryOptions {
  /** Ratio under which a segment counts as weak (default 1.5) */
  threshold?: number
  /** How many pixels in from the edge are averaged on each side (default 3). The first is skipped when more are available, because it is usually a blend of both sides. */
  reach?: number
  /** Unit edges per segment (default 12) */
  segmentEdges?: number
  profile?: ContourProfile
}

export interface BoundaryAnalysis {
  geometry: VectorGeometry
  segments: BoundarySegment[]
  pairs: RegionPair[]
}

export function analyzeBoundaries(source: PixelBuffer, labels: Uint8Array, labelCount: number, regions: RegionMap, options: BoundaryOptions = {}): BoundaryAnalysis {
  const { threshold = 1.5, reach = 3, segmentEdges = 12, profile = CONTOUR_PROFILES.painterly } = options
  const { width, height, data } = source
  const lattice: number[][] = []
  const geometry = extractLabelGeometry(labels, width, height, labelCount, profile, lattice)
  const segments: BoundarySegment[] = []
  const probes: Float64Array[] = []
  const sums = new Map<number, { pair: RegionPair; a: Float64Array; b: Float64Array }>()

  /** Adds one unit edge's near and deep colors on both sides, at every scale that fits. */
  const probe = (x: number, y: number, nx: number, ny: number, into: Float64Array) => {
    const rightRegion = regions.id[y * width + x]
    const leftRegion = regions.id[(y - ny) * width + x - nx]
    const right = depthOf(regions, x, y, nx, ny, rightRegion)
    const left = depthOf(regions, x - nx, y - ny, -nx, -ny, leftRegion)
    SCALES.forEach(([first, last], scale) => {
      if (right <= last || left <= last) return
      const o = scale * PROBE
      into[o]++
      for (let side = 0; side < 2; side++) {
        const depth = side ? left : right
        const sx = side ? x - nx : x
        const sy = side ? y - ny : y
        const step = (ny * width + nx) * (side ? -4 : 4)
        const start = (sy * width + sx) * 4
        const apart = first + last + 1
        const deep = depth > last + apart
        const at = o + 1 + side * 7
        if (deep) into[at + 6]++
        for (let k = first; k <= last; k++) for (let c = 0; c < 3; c++) {
          const near = SRGB_TO_LINEAR[data[start + step * k + c]] / (last - first + 1)
          into[at + c] += near
          if (deep) into[at + 3 + c] += near - SRGB_TO_LINEAR[data[start + step * (k + apart) + c]] / (last - first + 1)
        }
      }
    })
  }

  /** Mean linear color of up to `reach` pixels going in from the edge while still in the same region. */
  const sample = (x: number, y: number, dx: number, dy: number, into: Float64Array) => {
    const region = regions.id[y * width + x]
    let r = 0
    let g = 0
    let b = 0
    let n = 0
    for (let k = 0; k < reach; k++) {
      const xx = x + dx * k
      const yy = y + dy * k
      if (xx < 0 || yy < 0 || xx >= width || yy >= height || regions.id[yy * width + xx] !== region) break
      const o = (yy * width + xx) * 4
      if (k === 1) r = g = b = n = 0 // there is a pixel behind the first: drop the blended one
      r += SRGB_TO_LINEAR[data[o]]
      g += SRGB_TO_LINEAR[data[o + 1]]
      b += SRGB_TO_LINEAR[data[o + 2]]
      n++
    }
    into[0] += r / n
    into[1] += g / n
    into[2] += b / n
  }

  geometry.arcs.forEach((arc, arcIndex) => {
    if (arc.onFrame || arc.leftSlot === NO_LABEL || arc.rightSlot === NO_LABEL) return
    const path = lattice[arcIndex]
    const points = path.length / 2
    const edges = arc.isClosed ? points : points - 1
    const perEdge = arcPolylineLength(arc.points, arc.isClosed) / edges
    const pieces = Math.max(1, Math.round(edges / segmentEdges))
    for (let piece = 0; piece < pieces; piece++) {
      const from = Math.floor((piece * edges) / pieces)
      const to = Math.floor(((piece + 1) * edges) / pieces)
      const right = new Float64Array(3)
      const left = new Float64Array(3)
      const probed = new Float64Array(SCALES.length * PROBE)
      const run: number[] = [path[from * 2], path[from * 2 + 1]]
      let rightRegion = -1
      let leftRegion = -1
      for (let e = from; e < to; e++) {
        const x0 = path[e * 2]
        const y0 = path[e * 2 + 1]
        const next = ((e + 1) % points) * 2
        const x1 = path[next]
        const y1 = path[next + 1]
        run.push(x1, y1)
        const dx = x1 - x0
        const dy = y1 - y0
        // Pixel on the right of the edge when walking it, and the way in from there.
        const rx = Math.min(x0, x1) + (dy > 0 ? -1 : 0)
        const ry = Math.min(y0, y1) + (dx < 0 ? -1 : 0)
        const nx = -dy
        const ny = dx
        sample(rx, ry, nx, ny, right)
        sample(rx - nx, ry - ny, -nx, -ny, left)
        probe(rx, ry, nx, ny, probed)
        rightRegion = regions.id[ry * width + rx]
        leftRegion = regions.id[(ry - ny) * width + rx - nx]
      }
      const n = to - from
      const flip = leftRegion < rightRegion
      const a = flip ? left : right
      const b = flip ? right : left
      const idA = Math.min(leftRegion, rightRegion)
      const idB = Math.max(leftRegion, rightRegion)
      const luminanceA = luminanceOf(a, n)
      const luminanceB = luminanceOf(b, n)
      const contrast = contrastRatio(luminanceA, luminanceB)
      const length = perEdge * n
      const key = idA * regions.count + idB
      let sum = sums.get(key)
      if (!sum) {
        sum = {
          a: new Float64Array(3), b: new Float64Array(3),
          pair: { a: idA, b: idB, length: 0, colorA: '', colorB: '', luminanceA: 0, luminanceB: 0, contrast: 1, minContrast: Infinity, maxContrast: 0, weakLength: 0, segments: [] },
        }
        sums.set(key, sum)
      }
      for (let c = 0; c < 3; c++) {
        sum.a[c] += (a[c] / n) * length
        sum.b[c] += (b[c] / n) * length
      }
      sum.pair.length += length
      sum.pair.minContrast = Math.min(sum.pair.minContrast, contrast)
      sum.pair.maxContrast = Math.max(sum.pair.maxContrast, contrast)
      if (contrast < threshold) sum.pair.weakLength += length
      sum.pair.segments.push(segments.length)
      segments.push({ a: idA, b: idB, arc: arcIndex, path: run, length, luminanceA, luminanceB, contrast, sharpness: NaN })
      probes.push(probed)
    }
  })

  segments.forEach((segment, i) => {
    const pooled = new Float64Array(SCALES.length * PROBE)
    let edges = 0
    for (let j = Math.max(0, i - POOL); j <= Math.min(segments.length - 1, i + POOL); j++) {
      if (segments[j].arc !== segment.arc) continue
      edges += segments[j].path.length / 2 - 1
      for (let k = 0; k < pooled.length; k++) pooled[k] += probes[j][k]
    }
    segment.sharpness = sharpnessOf(pooled, edges)
  })

  const pairs = [...sums.values()].map(({ pair, a, b }) => {
    pair.colorA = hexOf(a, pair.length)
    pair.colorB = hexOf(b, pair.length)
    pair.luminanceA = luminanceOf(a, pair.length)
    pair.luminanceB = luminanceOf(b, pair.length)
    pair.contrast = contrastRatio(pair.luminanceA, pair.luminanceB)
    return pair
  })
  pairs.sort((p, q) => p.contrast - q.contrast || q.length - p.length || p.a - q.a || p.b - q.b)
  return { geometry, segments, pairs }
}

/** Pixels in from the edge that are averaged as "near", per scale. "Deep" is as far again as the two sides are apart. */
const SCALES = [[1, 2], [2, 5], [3, 8]] as const
/** Per scale: edges measured, then per side near rgb, near minus deep rgb, edges with a deep sample */
const PROBE = 15
/** Segments pooled on each side of the one being judged */
const POOL = 4
const DEEPEST = 21

/** How many pixels in a row belong to `region`, going in from its edge, up to `DEEPEST`. */
function depthOf(regions: RegionMap, x: number, y: number, dx: number, dy: number, region: number): number {
  const { width, height, id } = regions
  let k = 0
  while (k < DEEPEST) {
    const xx = x + dx * k
    const yy = y + dy * k
    if (xx < 0 || yy < 0 || xx >= width || yy >= height || id[yy * width + xx] !== region) break
    k++
  }
  return k
}

/** Measured in OKLab, so dark and light edges are judged alike. */
function sharpnessOf(p: Float64Array, edges: number): number {
  const gap = (a: Oklab, b: Oklab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  const lab = (r: number, g: number, b: number) => linearToOklab(Math.max(0, r), Math.max(0, g), Math.max(0, b))
  let lowest = NaN
  for (let scale = 0; scale < SCALES.length; scale++) {
    const o = scale * PROBE
    const n = p[o]
    // A few edges say little about the whole stretch.
    if (n * 4 < edges || n === 0) continue
    const near = [0, 1].map((side) => {
      const at = o + 1 + side * 7
      return [p[at] / n, p[at + 1] / n, p[at + 2] / n]
    })
    let inside = 0
    let sides = 0
    for (let side = 0; side < 2; side++) {
      const at = o + 1 + side * 7
      const m = p[at + 6]
      if (m * 4 < edges || m === 0) continue
      const [r, g, b] = near[side]
      inside += gap(lab(r, g, b), lab(r - p[at + 3] / m, g - p[at + 4] / m, b - p[at + 5] / m))
      sides++
    }
    if (!sides) continue
    const across = gap(lab(near[0][0], near[0][1], near[0][2]), lab(near[1][0], near[1][1], near[1][2]))
    const total = across + inside / sides
    const value = total < 1e-9 ? 0 : across / total
    if (!(lowest <= value)) lowest = value
  }
  return lowest
}

const luminanceOf = (sum: Float64Array, n: number) => (0.2126 * sum[0] + 0.7152 * sum[1] + 0.0722 * sum[2]) / n
const hexOf = (sum: Float64Array, n: number) => rgbToHex(encodeLinear(sum[0] / n), encodeLinear(sum[1] / n), encodeLinear(sum[2] / n))

/** Contrast ratio of two hex colors, for checking a pair by hand. */
export function hexContrast(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return contrastRatio(luminance8(...a), luminance8(...b))
}
