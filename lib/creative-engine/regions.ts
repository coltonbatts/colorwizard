/** Connected regions of a label map, and what can be measured on them. */
import { NO_LABEL } from './types'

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
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if ((dx === 0 && dy === 0) || (connectivity === 4 && dx !== 0 && dy !== 0)) continue
        const xx = x + dx
        const yy = y + dy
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
