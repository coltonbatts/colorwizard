/**
 * Data contracts shared by the creative tools. Everything here is plain data: it survives
 * structured clone, and the typed arrays can be transferred to and from a worker.
 *
 * Conventions
 *   pixels      row-major, origin top-left, +X right, +Y down; pixel (x, y) covers [x, x+1] x [y, y+1]
 *               and is sampled at its center (x + 0.5, y + 0.5)
 *   RGBA        8-bit, R G B A order, straight (not premultiplied) alpha, sRGB (IEC 61966-2-1, D65)
 *   alpha       callers choose a threshold; a pixel below it is "nothing" (`NO_LABEL`), never black
 *   mutability  functions do not modify their inputs unless they say "in place"
 */

/** Label of a pixel that belongs to nothing (transparent, or outside the picture). */
export const NO_LABEL = 255
/** Most labels a map can hold (0..254). */
export const MAX_LABELS = 255

/** Named cleanup and contour presets, from most to least detail. */
export type DetailLevel = 'crisp' | 'painterly' | 'broad'

export interface PixelBuffer {
  width: number
  height: number
  /** `width * height * 4` bytes */
  data: Uint8ClampedArray
}

/** One label per pixel, an index into a palette or a list of bands, or `NO_LABEL`. */
export interface LabelMap {
  width: number
  height: number
  labels: Uint8Array
}

export interface PaletteColor {
  /** `#RRGGBB`, upper case */
  hex: string
  rgb: [number, number, number]
  oklab: { L: number; a: number; b: number }
}

export type LengthUnit = 'mm' | 'in'
