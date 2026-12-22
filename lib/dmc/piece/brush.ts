/**
 * How much of the picture Thread reads at a click. The size is fixed in picture pixels,
 * so zooming in doesn't change the answer. `fine` leaves the canvas's own sampling in charge.
 */

import { linearToSRGB, sRGBToLinear } from '@/lib/valueScale'

export type ThreadBrush = 'fine' | 'stitch' | 'patch'

export const THREAD_BRUSHES: readonly ThreadBrush[] = ['fine', 'stitch', 'patch']
export const DEFAULT_BRUSH: ThreadBrush = 'stitch'
export const BRUSH_KEY = 'colorwizard-thread-brush'

export interface RGB {
  r: number
  g: number
  b: number
}

/** The radius of the disc to average, in picture pixels; null means fine. */
export function brushRadius(brush: ThreadBrush, width: number, height: number): number | null {
  if (brush === 'fine') return null
  const stitch = Math.max(1, Math.round(Math.max(width, height) / 400))
  return brush === 'patch' ? stitch * 2 : stitch
}

/**
 * The average color, in linear light, of the RGBA pixels within `radius` of (x, y).
 * Pixels outside the picture or mostly transparent are left out; null if none remain.
 */
export function averageDisc(
  data: ArrayLike<number>,
  width: number,
  height: number,
  x: number,
  y: number,
  radius: number,
): RGB | null {
  let r = 0, g = 0, b = 0, count = 0
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue
      const sx = x + dx
      const sy = y + dy
      if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue
      const i = (sy * width + sx) * 4
      if (data[i + 3] < 128) continue
      r += sRGBToLinear(data[i])
      g += sRGBToLinear(data[i + 1])
      b += sRGBToLinear(data[i + 2])
      count++
    }
  }
  if (count === 0) return null
  const byte = (sum: number) => Math.round(linearToSRGB(sum / count) * 255)
  return { r: byte(r), g: byte(g), b: byte(b) }
}

/** The loupe's usual width, in picture pixels. */
export const LOUPE_MIN_SPAN = 17

/** How many picture pixels the loupe shows across: enough to hold the whole brush circle. */
export function loupeSpan(discRadius: number | null): number {
  return discRadius === null ? LOUPE_MIN_SPAN : Math.max(LOUPE_MIN_SPAN, 2 * discRadius + 3)
}

/**
 * The loupe shows under a finger, and for a mouse only while it magnifies more than the picture
 * on screen. Whenever it doesn't, the picture itself carries the outline.
 */
export function showsLoupe(touch: boolean, scale: number, loupeSize: number, span: number): boolean {
  return touch || scale < loupeSize / span
}

export function loadBrush(storage: Pick<Storage, 'getItem'>): ThreadBrush {
  try {
    const stored = storage.getItem(BRUSH_KEY)
    return THREAD_BRUSHES.find((brush) => brush === stored) ?? DEFAULT_BRUSH
  } catch {
    return DEFAULT_BRUSH
  }
}

export function storeBrush(storage: Pick<Storage, 'setItem'>, brush: ThreadBrush): void {
  try {
    storage.setItem(BRUSH_KEY, brush)
  } catch {
    /* the choice still applies to this visit */
  }
}
