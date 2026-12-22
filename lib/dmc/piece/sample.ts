/**
 * One click on the picture, read two ways: the color Thread matches, and the spot a piece records.
 * Both start from the sample itself, so a corrected color can't end up in a piece. Pure and React-free.
 */

import { rgbToHex } from '@/lib/color/conversions'
import { referencePoint, type ImageCrop } from '@/lib/paint/canvasSetup'
import type { RGB } from './brush'
import { correctColor } from './correction'
import type { ColorCorrection, PieceSpot } from './piece'

interface Size {
  width: number
  height: number
}

export interface SampledColor {
  hex: string
  rgb: RGB
}

export interface PictureSample {
  /** The color as sampled. */
  color: SampledColor
  /** The pixel clicked, and the canvas it is on: Paint may show a crop. Null for a typed or saved color. */
  point: { x: number; y: number; on: Size } | null
}

/** The color to match. Only a color read from the picture has its cast; any other is already right. */
export function matchedColor({ color, point }: PictureSample, correction: ColorCorrection | null): SampledColor {
  if (!point || !correction) return color
  const rgb = correctColor(color.rgb, correction)
  return { rgb, hex: rgbToHex(rgb.r, rgb.g, rgb.b).toUpperCase() }
}

/** Where the sample is on the whole picture, 0..1, with its color as sampled. `crop` is the part Paint shows. */
export function spotOnPicture({ color, point }: PictureSample, picture: Size, crop: ImageCrop | null): Pick<PieceSpot, 'x' | 'y' | 'hex'> | null {
  if (!point) return null
  const at = { x: point.x / point.on.width, y: point.y / point.on.height }
  const { x, y } = point.on !== picture && crop ? referencePoint(at, picture, crop) : at
  return { x, y, hex: color.hex }
}
