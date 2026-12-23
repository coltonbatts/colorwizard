/** Connected regions of a label map, and what can be measured on them. */
import { NO_LABEL } from './types'

/** Edge neighbors first, then corners. */
const STEP_X = [1, -1, 0, 0, 1, -1, 1, -1]
const STEP_Y = [0, 0, 1, -1, 1, 1, -1, -1]

export interface RegionMap {
  width: number
  height: number
  count: number
  /** Region of each pixel, numbered in scan order, or -1 where the label is `NO_LABEL` */
  id: Int32Array
  /** Label of each region */
  label: Uint8Array
  /** Pixels in each region */
  area: Int32Array
  /** Inclusive pixel bounds, 4 per region: minX, minY, maxX, maxY */
  bounds: Int32Array
  /** First pixel of each region in scan order: a stable point inside it */
  seed: Int32Array
}

/**
 * Splits a label map into connected regions. With 4-connectivity (the default) pixels that only
 * touch at a corner are separate, which is also how the contours draw them.
 */
export function connectedRegions(labels: Uint8Array, width: number, height: number, connectivity: 4 | 8 = 4): RegionMap {
  const n = width * height
  const id = new Int32Array(n).fill(-1)
  const queue = new Int32Array(n)
  const label: number[] = []
  const area: number[] = []
  const bounds: number[] = []
  const seed: number[] = []
  for (let start = 0; start < n; start++) {
    const target = labels[start]
    if (target === NO_LABEL || id[start] !== -1) continue
    const region = label.length
    let head = 0
    let tail = 0
    queue[tail++] = start
    id[start] = region
    let minX = width
    let maxX = 0
    let minY = height
    let maxY = 0
    while (head < tail) {
      const p = queue[head++]
      const x = p % width
      const y = (p - x) / width
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      for (let k = 0; k < connectivity; k++) {
        const xx = x + STEP_X[k]
        const yy = y + STEP_Y[k]
        if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue
        const q = yy * width + xx
        if (id[q] === -1 && labels[q] === target) {
          id[q] = region
          queue[tail++] = q
        }
      }
    }
    label.push(target)
    area.push(tail)
    bounds.push(minX, minY, maxX, maxY)
    seed.push(start)
  }
  return {
    width, height, count: label.length, id,
    label: Uint8Array.from(label), area: Int32Array.from(area), bounds: Int32Array.from(bounds), seed: Int32Array.from(seed),
  }
}

/**
 * For nested shapes "every pixel labeled `level` or higher", counts the separate pieces
 * (4-connected) and the holes (8-connected open space that does not reach the frame) at every
 * level at once. Same counts as running `connectedRegions` per level, in one sweep each way.
 */
export function countNestedPieces(labels: Uint8Array, width: number, height: number, levels: number): { pieces: number[]; holes: number[] } {
  const n = width * height
  const order = byLabel(labels, levels)
  const parent = new Int32Array(n + 1)
  const find = (i: number) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }

  const pieces = new Array<number>(levels).fill(0)
  parent.fill(-1)
  let count = 0
  const join = (a: number, b: number) => {
    const ra = find(a)
    const rb = find(b)
    if (ra === rb) return
    parent[Math.max(ra, rb)] = Math.min(ra, rb)
    count--
  }
  for (let level = levels - 1; level >= 0; level--) {
    for (let k = order.start[level]; k < order.start[level + 1]; k++) {
      const p = order.pixels[k]
      const x = p % width
      parent[p] = p
      count++
      if (x > 0 && parent[p - 1] !== -1) join(p, p - 1)
      if (x + 1 < width && parent[p + 1] !== -1) join(p, p + 1)
      if (p >= width && parent[p - width] !== -1) join(p, p - width)
      if (p + width < n && parent[p + width] !== -1) join(p, p + width)
    }
    pieces[level] = count
  }

  // Open space grows as the level rises. Index n stands for everything outside the frame.
  const holes = new Array<number>(levels).fill(0)
  parent.fill(-1)
  parent[n] = n
  count = 0
  const open = (p: number) => {
    const x = p % width
    const y = (p - x) / width
    parent[p] = p
    count++
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1) join(p, n)
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height || (dx === 0 && dy === 0)) continue
      const q = p + dy * width + dx
      if (parent[q] !== -1) join(p, q)
    }
  }
  for (let p = 0; p < n; p++) if (labels[p] === NO_LABEL || labels[p] >= levels) open(p)
  for (let level = 0; level < levels; level++) {
    holes[level] = count
    for (let k = order.start[level]; k < order.start[level + 1]; k++) open(order.pixels[k])
  }
  return { pieces, holes }
}

/** Pixel indices grouped by label, ascending (counting sort). */
function byLabel(labels: Uint8Array, levels: number): { start: Int32Array; pixels: Int32Array } {
  const start = new Int32Array(levels + 1)
  for (const l of labels) if (l < levels) start[l + 1]++
  for (let l = 0; l < levels; l++) start[l + 1] += start[l]
  const at = start.slice()
  const pixels = new Int32Array(start[levels])
  for (let i = 0; i < labels.length; i++) if (labels[i] < levels) pixels[at[labels[i]]++] = i
  return { start, pixels }
}
