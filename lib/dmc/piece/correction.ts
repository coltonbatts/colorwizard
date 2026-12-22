/**
 * Takes a picture's color cast out of the colors Thread matches. She taps bare fabric, and something
 * black if there is any; every sampled color is then shifted so those two land on DMC White and 310.
 * Only the matched color changes, never the picture or the stored samples. Pure and React-free.
 */

import { hexToRgb } from '@/lib/color/conversions'
import type { ImageOklabLRange } from '@/lib/dmc/types'
import { oklabToSrgb8, srgb8ToOklab } from '@/lib/paint/plan/color'
import { linearToSRGB, sRGBToLinear } from '@/lib/valueScale'
import type { RGB } from './brush'
import type { ColorCorrection, Piece } from './piece'

/** The catalog colors of DMC White and 310, kept here so the first load doesn't need the catalog. */
export const FABRIC_TARGET = '#EAEBEB'
export const BLACK_TARGET = '#232228'

const MIN_FABRIC_L = 0.6
const MAX_BLACK_L = 0.4
const CHANNELS = ['r', 'g', 'b'] as const

/** Callers pass checked colors: canvas samples, stored hexes and the constants above. */
const rgbOf = (hex: string): RGB => hexToRgb(hex) ?? { r: 0, g: 0, b: 0 }
const lightness = ({ r, g, b }: RGB) => srgb8ToOklab(r, g, b)[0]

/** Why this color can't stand for bare fabric, or null if it can. A channel at 0 can't be scaled. */
export function fabricProblem(hex: string): string | null {
  const rgb = rgbOf(hex)
  return lightness(rgb) >= MIN_FABRIC_L && CHANNELS.every((channel) => rgb[channel] > 0)
    ? null
    : 'Pick a lighter spot. This works with white or pale fabric.'
}

/** Why this color can't stand for black beside that fabric, or null if it can. */
export function blackProblem(hex: string, fabric: string): string | null {
  const rgb = rgbOf(hex)
  const above = rgbOf(fabric)
  return lightness(rgb) <= MAX_BLACK_L && CHANNELS.every((channel) => rgb[channel] < above[channel])
    ? null
    : 'Pick a darker spot. Black has to be darker than the fabric.'
}

/** The color as it would be without the cast. Works per channel, in linear light. */
export function correctColor(rgb: RGB, correction: ColorCorrection | null): RGB {
  if (!correction) return rgb
  const fabric = rgbOf(correction.fabric)
  const fabricTarget = rgbOf(FABRIC_TARGET)
  const black = correction.black === null ? null : rgbOf(correction.black)
  const blackTarget = rgbOf(BLACK_TARGET)

  const correct = (channel: keyof RGB) => {
    // Without a black tap, black stays black: a plain scale.
    const from = black ? sRGBToLinear(black[channel]) : 0
    const to = black ? sRGBToLinear(blackTarget[channel]) : 0
    const range = sRGBToLinear(fabric[channel]) - from
    if (range <= 0) return rgb[channel]
    const scale = (sRGBToLinear(fabricTarget[channel]) - to) / range
    return Math.round(linearToSRGB(to + (sRGBToLinear(rgb[channel]) - from) * scale) * 255)
  }
  return { r: correct('r'), g: correct('g'), b: correct('b') }
}

/**
 * The picture's lightness range as corrected colors see it, so a corrected sample is placed fairly
 * in it. Each end is corrected as a neutral gray, which avoids reading the picture again.
 */
export function correctLightnessRange(range: ImageOklabLRange, correction: ColorCorrection | null): ImageOklabLRange {
  if (!correction) return range
  const correctEnd = (L: number) => {
    const [r, g, b] = oklabToSrgb8(L, 0, 0)
    return lightness(correctColor({ r, g, b }, correction))
  }
  const corrected = { min: correctEnd(range.min), max: correctEnd(range.max) }
  // Two ends that clip to the same lightness would leave nothing to compare with.
  return corrected.min < corrected.max ? corrected : range
}

/** Marks the fabric. A black already marked stays, unless it isn't darker than the new fabric. */
export function tapFabric(piece: Piece, hex: string, now: number): Piece {
  const black = piece.correction?.black ?? null
  return {
    ...piece,
    correction: { fabric: hex, black: black !== null && blackProblem(black, hex) === null ? black : null },
    correctionOn: true,
    updatedAt: now,
  }
}

/** Marks the black; needs the fabric first. */
export function tapBlack(piece: Piece, hex: string, now: number): Piece {
  if (!piece.correction) return piece
  return { ...piece, correction: { ...piece.correction, black: hex }, correctionOn: true, updatedAt: now }
}

/** The black tap means nothing without the fabric, so both go. */
export function clearFabric(piece: Piece, now: number): Piece {
  return piece.correction ? { ...piece, correction: null, correctionOn: false, updatedAt: now } : piece
}

export function clearBlack(piece: Piece, now: number): Piece {
  return piece.correction?.black
    ? { ...piece, correction: { ...piece.correction, black: null }, updatedAt: now }
    : piece
}

/** Switches between corrected and original colors, keeping the taps. */
export function setCorrectionOn(piece: Piece, on: boolean, now: number): Piece {
  return piece.correction && piece.correctionOn !== on ? { ...piece, correctionOn: on, updatedAt: now } : piece
}
