/** Turning measured differences into pictures. Same functions for the screen and the files. */
import { luminance8, luminanceToLstar } from '../../../lib/creative-engine/color'
import type { PixelBuffer } from '../../../lib/creative-engine/types'
import type { Aligned, Tolerances } from './continuity'

export type OverlayName = 'brightness' | 'direction' | 'color' | 'zebra'
type Rgb = readonly [number, number, number]

export const LIGHTER: Rgb = [226, 98, 0]
export const DARKER: Rgb = [0, 92, 230]
const HEAT: Rgb = [214, 30, 20]

/**
 * The reference in pale gray with the difference painted over it. `full` is the difference that
 * gets full color. Pixels that were not compared are hatched, never shown as "no difference".
 */
export function paintOverlay(reference: PixelBuffer, aligned: Aligned, name: OverlayName, tolerances: Tolerances, full: number): PixelBuffer {
  const { width, height } = reference
  const { valid, deltaL, deltaE } = aligned.comparison
  const data = new Uint8ClampedArray(width * height * 4)
  // Stripes keep the same look at any size.
  const stripe = Math.max(4, Math.round(width / 120))
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x
    const o = i * 4
    data[o + 3] = 255
    if (!valid[i]) {
      const line = (x + y) % (stripe * 2) < 1.5
      data[o] = data[o + 1] = data[o + 2] = line ? 150 : 225
      continue
    }
    const base = 150 + luminanceToLstar(luminance8(reference.data[o], reference.data[o + 1], reference.data[o + 2])) * 0.95
    let color: Rgb = HEAT
    let amount = 0
    if (name === 'brightness') amount = Math.abs(deltaL[i]) / full
    else if (name === 'color') amount = deltaE[i] / full
    else {
      color = deltaL[i] > 0 ? LIGHTER : DARKER
      if (name === 'direction') amount = Math.abs(deltaL[i]) / full
      else if (Math.abs(deltaL[i]) > tolerances.lightness) {
        // Stripes lean right where the comparison is lighter, left where it is darker.
        const phase = deltaL[i] > 0 ? x + y : x - y + height
        amount = phase % (stripe * 2) < stripe ? 1 : 0
      }
    }
    const t = Math.min(1, amount)
    for (let c = 0; c < 3; c++) data[o + c] = base + (color[c] - base) * t
  }
  return { width, height, data }
}

export const css = (c: Rgb) => `rgb(${c.join(' ')})`
export const overlayColors: Record<OverlayName, string[]> = { brightness: ['#eee', css(HEAT)], color: ['#eee', css(HEAT)], direction: [css(DARKER), '#eee', css(LIGHTER)], zebra: [css(DARKER), '#eee', css(LIGHTER)] }
