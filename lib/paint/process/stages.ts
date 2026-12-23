/**
 * The first stages of an indirect (brunaille) oil painting, worked out backwards from a
 * finished picture: toned ground → lay-in drawing → value massing → brunaille underpainting.
 *
 * Pure and React-free. Every frame is computed from the finished pixels, so it is a teaching
 * simulation of how such a picture could be built, not a record of how it was made.
 * The app passes a copy of at most 512 px on its long side.
 */

import { bandEdges, blur, valueBands, valueMap } from '../../creative-engine/field'
import { brownForValue } from './brown'

export { bandEdges, blur, valueBands, valueMap }

/** Perceptual value (0..1) of the toned ground: a mid-light warm earth, about 6 of 10. */
export const GROUND_VALUE = 0.6
/** Perceptual value of the lay-in line: a thin dark brown. */
export const LINE_VALUE = 0.25
const LINE_ALPHA = 0.85
export const NOTAN_STEPS = 3
export const BRUNAILLE_STEPS = 6
/** Blur radius as a share of the long side: massing sees only big shapes, the underpainting a little more. */
const NOTAN_BLUR = 1 / 40
const BRUNAILLE_BLUR = 1 / 120

export const STAGE_IDS = ['ground', 'layIn', 'massing', 'brunaille'] as const
export type StageId = (typeof STAGE_IDS)[number]

export interface ProcessStages {
  width: number
  height: number
  /** One RGBA frame per stage, in STAGE_IDS order */
  frames: Uint8ClampedArray[]
  /** Values (0..1, dark to light) of the massing's browns */
  massingValues: number[]
  /** Values (0..1, dark to light) of the underpainting's browns */
  brunailleValues: number[]
  /** Share of the picture (0..1) each underpainting value covers, same order */
  brunailleShares: number[]
}

function fill(frame: Uint8ClampedArray, rgb: [number, number, number]) {
  for (let i = 0; i < frame.length; i += 4) {
    frame[i] = rgb[0]
    frame[i + 1] = rgb[1]
    frame[i + 2] = rgb[2]
    frame[i + 3] = 255
  }
}

function paintBands(band: Uint8Array, centers: number[]): Uint8ClampedArray {
  const browns = centers.map(brownForValue)
  const frame = new Uint8ClampedArray(band.length * 4)
  for (let i = 0; i < band.length; i++) {
    const [r, g, b] = browns[band[i]]
    frame[i * 4] = r
    frame[i * 4 + 1] = g
    frame[i * 4 + 2] = b
    frame[i * 4 + 3] = 255
  }
  return frame
}

export function buildStages(data: Uint8ClampedArray, width: number, height: number): ProcessStages {
  const side = Math.max(width, height)
  const values = valueMap(data, width, height)

  const ground = new Uint8ClampedArray(width * height * 4)
  fill(ground, brownForValue(GROUND_VALUE))

  const massing = valueBands(blur(values, width, height, side * NOTAN_BLUR), NOTAN_STEPS)

  // The lay-in draws the outlines of the big value shapes in thin brown over the ground.
  const layIn = ground.slice()
  const edges = bandEdges(massing.band, width, height, Math.max(1, Math.round(side / 300)))
  const [lr, lg, lb] = brownForValue(LINE_VALUE)
  for (let i = 0; i < edges.length; i++) {
    if (!edges[i]) continue
    layIn[i * 4] = Math.round(layIn[i * 4] * (1 - LINE_ALPHA) + lr * LINE_ALPHA)
    layIn[i * 4 + 1] = Math.round(layIn[i * 4 + 1] * (1 - LINE_ALPHA) + lg * LINE_ALPHA)
    layIn[i * 4 + 2] = Math.round(layIn[i * 4 + 2] * (1 - LINE_ALPHA) + lb * LINE_ALPHA)
  }

  const under = valueBands(blur(values, width, height, side * BRUNAILLE_BLUR), BRUNAILLE_STEPS)
  const counts = new Array(under.centers.length).fill(0)
  for (const b of under.band) counts[b]++

  return {
    width,
    height,
    frames: [ground, layIn, paintBands(massing.band, massing.centers), paintBands(under.band, under.centers)],
    massingValues: massing.centers,
    brunailleValues: under.centers,
    brunailleShares: counts.map((c) => c / values.length),
  }
}

/** The frame at slider position `t` (0 … frames − 1): a crossfade between the two stages it sits between. */
export function frameAt(frames: Uint8ClampedArray[], t: number): Uint8ClampedArray {
  const clamped = Math.min(frames.length - 1, Math.max(0, t))
  const lo = Math.floor(clamped)
  const hi = Math.min(frames.length - 1, lo + 1)
  const f = clamped - lo
  if (f === 0 || lo === hi) return frames[lo]
  const a = frames[lo]
  const b = frames[hi]
  const out = new Uint8ClampedArray(a.length)
  for (let i = 0; i < a.length; i++) out[i] = a[i] + (b[i] - a[i]) * f
  return out
}

/** Painter's value number (0 black … 10 white) for a perceptual value 0..1, one decimal. */
export function valueNumber(value01: number): string {
  return (Math.round(value01 * 100) / 10).toFixed(1)
}
