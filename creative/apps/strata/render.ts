/** Drawing STRATA's views on a canvas, from the same outlines that are exported. */
import { NO_LABEL, type PixelBuffer } from '../../../lib/creative-engine/types'
import { stackHeights, type StrataModel, type StrataSettings } from './strata'

export type ViewName = 'original' | 'tones' | 'sheet' | 'outlines' | 'stack' | 'exploded'

export interface Paths {
  sheets: Path2D[]
}
export const makePaths = (model: StrataModel): Paths => ({ sheets: model.layers.map((l) => new Path2D(l.path)) })

const hexRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

/** Each pixel in the gray (or average color) of its sheet; pixels moved by cleanup can be marked. */
export function toneBuffer(model: StrataModel, tint: 'gray' | 'color', markCleaned: boolean): PixelBuffer {
  const { width, height, bands, layers, cleaned } = model
  const colors = layers.map((l) => hexRgb(tint === 'gray' ? l.gray : l.color))
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < bands.length; i++) {
    if (bands[i] === NO_LABEL) continue
    const c = markCleaned && cleaned?.[i] ? [230, 40, 10] : colors[bands[i]]
    data[i * 4] = c[0]
    data[i * 4 + 1] = c[1]
    data[i * 4 + 2] = c[2]
    data[i * 4 + 3] = 255
  }
  return { width, height, data }
}

export function drawStack(ctx: CanvasRenderingContext2D, model: StrataModel, paths: Paths, shown: ReadonlySet<number>, tint: 'gray' | 'color') {
  for (const layer of model.layers) {
    if (!shown.has(layer.number)) continue
    ctx.fillStyle = tint === 'gray' ? layer.gray : layer.color
    ctx.fill(paths.sheets[layer.number - 1], 'evenodd')
  }
}

export function drawOutlines(ctx: CanvasRenderingContext2D, model: StrataModel, paths: Paths, shown: ReadonlySet<number>, scale: number, selected: number) {
  for (const layer of model.layers) {
    if (!shown.has(layer.number)) continue
    ctx.lineWidth = (layer.number === selected ? 2 : 0.75) / scale
    ctx.strokeStyle = layer.number === selected ? '#000' : '#555'
    ctx.stroke(paths.sheets[layer.number - 1])
  }
}

/** The stack from one corner, at true proportions: `lift` pulls the sheets apart. */
export interface Exploded {
  width: number
  height: number
  /** Screen offset of a sheet's underside and top, in content units */
  sheets: Array<{ number: number; bottom: number; top: number }>
  place: (z: number) => [number, number, number, number, number, number]
  unit: number
}

const TURN = (Math.PI / 180) * 45
const TILT = Math.cos((Math.PI / 180) * 55)
const RISE = Math.sin((Math.PI / 180) * 55)

export function layoutExploded(model: StrataModel, settings: StrataSettings, liftMm: number): Exploded {
  // Work in millimeters: x right along the sheet, y down the sheet, z up from the table.
  const { widthMm: w, heightMm: h } = settings
  const { layers } = stackHeights(settings, model.layers.length)
  const offset = settings.backing ? 1 : 0
  const sheets = [
    ...(settings.backing ? [{ number: 0, bottom: 0, top: settings.thicknessMm }] : []),
    ...layers.map((l, i) => ({ number: i + 1, bottom: l.bottom + (i + offset) * liftMm, top: l.top + (i + offset) * liftMm })),
  ]
  const highest = sheets[sheets.length - 1]?.top ?? 0
  const cos = Math.cos(TURN)
  const sin = Math.sin(TURN)
  const sx = w / model.width
  const sy = h / model.height
  // Turn on the table, then tilt: the far corner is up, heights go straight up the screen.
  const place = (z: number): [number, number, number, number, number, number] => [
    cos * sx, sin * sx * TILT, -sin * sy, cos * sy * TILT, h * sin, (highest - z) * RISE,
  ]
  return { width: w * cos + h * sin, height: (w * sin + h * cos) * TILT + highest * RISE, sheets, place, unit: 1 }
}

export function drawExploded(ctx: CanvasRenderingContext2D, model: StrataModel, paths: Paths, view: Exploded, shown: ReadonlySet<number>, tint: 'gray' | 'color', scale: number) {
  const base = ctx.getTransform()
  const rect = new Path2D(`M0 0H${model.width}V${model.height}H0Z`)
  for (const sheet of view.sheets) {
    if (!shown.has(sheet.number)) continue
    const layer = model.layers[sheet.number - 1]
    const path = layer ? paths.sheets[sheet.number - 1] : rect
    const face = layer ? (tint === 'gray' ? layer.gray : layer.color) : '#ffffff'
    const [r, g, b] = hexRgb(face)
    // Sweeping the outline up through the thickness draws the cut edges exactly.
    const steps = Math.min(48, Math.max(1, Math.ceil((sheet.top - sheet.bottom) * RISE * scale)))
    ctx.fillStyle = `rgb(${r * 0.55} ${g * 0.55} ${b * 0.55})`
    for (let s = 0; s < steps; s++) {
      ctx.setTransform(base)
      ctx.transform(...view.place(sheet.bottom + ((sheet.top - sheet.bottom) * s) / steps))
      ctx.fill(path, 'evenodd')
    }
    ctx.setTransform(base)
    ctx.transform(...view.place(sheet.top))
    ctx.fillStyle = face
    ctx.fill(path, 'evenodd')
    ctx.lineWidth = 0.6 / (scale * (settingsScale(view)))
    ctx.strokeStyle = 'rgb(0 0 0 / 0.55)'
    ctx.stroke(path)
  }
  ctx.setTransform(base)
}
const settingsScale = (view: Exploded) => Math.hypot(view.place(0)[0], view.place(0)[1]) || 1
