/** Straight-edged versions of curved outlines, and checks that only make sense on them. */
import { traceArc, traceSlotLoops, type CurveSink, type SlotLoop, type VectorArc, type VectorGeometry } from './contours'

/** Closed polygons as `[x0, y0, x1, y1, ...]`, first point not repeated, curves cut into `steps` chords. */
export function flattenLoops(loops: readonly SlotLoop[], arcs: readonly VectorArc[], steps = 4): number[][] {
  const { sink, lines } = polylineSink(steps)
  traceSlotLoops(sink, loops, arcs)
  return lines.map((line) => {
    const n = line.length
    return n > 4 && line[0] === line[n - 2] && line[1] === line[n - 1] ? line.slice(0, n - 2) : line
  })
}

function polylineSink(steps: number): { sink: CurveSink; lines: number[][] } {
  const lines: number[][] = []
  let line: number[] = []
  return {
    lines,
    sink: {
      moveTo(x, y) {
        line = [x, y]
        lines.push(line)
      },
      lineTo(x, y) {
        line.push(x, y)
      },
      quadraticCurveTo(cx, cy, x, y) {
        const x0 = line[line.length - 2]
        const y0 = line[line.length - 1]
        for (let i = 1; i <= steps; i++) {
          const t = i / steps
          const s = 1 - t
          line.push(s * s * x0 + 2 * s * t * cx + t * t * x, s * s * y0 + 2 * s * t * cy + t * t * y)
        }
      },
      closePath() {},
    },
  }
}

/** Shoelace area. Positive for a clockwise loop on screen (Y down): the outside of a shape; negative for a hole. */
export function signedArea(polygon: ArrayLike<number>): number {
  let sum = 0
  for (let i = 0, j = polygon.length - 2; i < polygon.length; j = i, i += 2) sum += polygon[j] * polygon[i + 1] - polygon[i] * polygon[j + 1]
  return sum / 2
}

export interface Crossing {
  x: number
  y: number
  arcs: [number, number]
}

/**
 * Places where two outlines cross, or one crosses itself. Neighboring shapes share their arcs, so
 * if no arcs cross, no shape self-intersects and every nested set of shapes stays nested. Touching
 * at a shared junction is not a crossing. Stops after `limit`.
 */
export function findCrossings(geometry: VectorGeometry, limit = 50): Crossing[] {
  const xs: number[] = []
  const owner: number[] = []
  geometry.arcs.forEach((arc, index) => {
    const { sink, lines } = polylineSink(4)
    traceArc(sink, arc)
    for (const line of lines) {
      for (let i = 2; i < line.length; i += 2) {
        xs.push(line[i - 2], line[i - 1], line[i], line[i + 1])
        owner.push(index)
      }
    }
  })
  // Segments are short (a few pixels), so a 4 px grid leaves only a handful to test in each cell.
  const cell = 4
  const cols = Math.ceil(geometry.width / cell) + 1
  const grid = new Map<number, number[]>()
  const found: Crossing[] = []
  const tested = new Set<number>()
  for (let s = 0; s < owner.length; s++) {
    const [ax, ay, bx, by] = [xs[s * 4], xs[s * 4 + 1], xs[s * 4 + 2], xs[s * 4 + 3]]
    tested.clear()
    const long = Math.abs(bx - ax) > 64 || Math.abs(by - ay) > 64
    const x0 = Math.floor(Math.min(ax, bx) / cell)
    const x1 = Math.floor(Math.max(ax, bx) / cell)
    const y0 = Math.floor(Math.min(ay, by) / cell)
    const y1 = Math.floor(Math.max(ay, by) / cell)
    for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
      if (long && !segmentNearCell(ax, ay, bx, by, gx * cell, gy * cell, cell)) continue
      const key = gy * cols + gx
      const bucket = grid.get(key)
      if (!bucket) {
        grid.set(key, [s])
        continue
      }
      for (const t of bucket) {
        if (tested.has(t)) continue
        tested.add(t)
        const hit = properCrossing(ax, ay, bx, by, xs[t * 4], xs[t * 4 + 1], xs[t * 4 + 2], xs[t * 4 + 3])
        if (hit) {
          found.push({ ...hit, arcs: [owner[t], owner[s]] })
          if (found.length >= limit) return found
        }
      }
      bucket.push(s)
    }
  }
  return found
}

function segmentNearCell(ax: number, ay: number, bx: number, by: number, x: number, y: number, size: number): boolean {
  const nx = by - ay
  const ny = ax - bx
  const d = nx * (x + size / 2 - ax) + ny * (y + size / 2 - ay)
  return Math.abs(d) <= (Math.abs(nx) + Math.abs(ny)) * size
}

/** The point where two segments cross in their interiors; touching ends and overlaps along a line do not count. */
function properCrossing(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): { x: number; y: number } | null {
  const rx = bx - ax
  const ry = by - ay
  const sx = dx - cx
  const sy = dy - cy
  const denom = rx * sy - ry * sx
  if (Math.abs(denom) < 1e-9) return null
  const t = ((cx - ax) * sy - (cy - ay) * sx) / denom
  const u = ((cx - ax) * ry - (cy - ay) * rx) / denom
  const e = 1e-4
  return t > e && t < 1 - e && u > e && u < 1 - e ? { x: ax + t * rx, y: ay + t * ry } : null
}
