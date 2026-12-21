/**
 * What the picture looks like through half-closed eyes: detail gone, big masses left.
 * Pure and React-free. Averages light, not sRGB bytes, so a mass keeps its true value.
 */
import { linearToSRGB, sRGBToLinear } from '../valueScale'
import { blur } from './process/stages'

/** Longest side of the copy that gets blurred; it is smooth enough to scale back up. */
export const SQUINT_MAX_SIDE = 256
/** Blur radius as a share of the longest side. */
const SQUINT_BLUR = 1 / 80

const TO_LINEAR = Float32Array.from({ length: 256 }, (_, byte) => sRGBToLinear(byte))

/** Blurs RGBA pixels. Transparent pixels carry no weight, so they don't darken the edges. */
export function squintPixels(data: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const count = width * height
  const radius = Math.max(1, Math.round(Math.max(width, height) * SQUINT_BLUR))
  const alpha = new Float32Array(count)
  for (let i = 0; i < count; i++) alpha[i] = data[i * 4 + 3] / 255
  const weight = blur(alpha, width, height, radius)

  const out = new Uint8ClampedArray(count * 4)
  for (let channel = 0; channel < 3; channel++) {
    const light = new Float32Array(count)
    for (let i = 0; i < count; i++) light[i] = TO_LINEAR[data[i * 4 + channel]] * alpha[i]
    const soft = blur(light, width, height, radius)
    for (let i = 0; i < count; i++) {
      out[i * 4 + channel] = weight[i] > 1e-4 ? Math.round(linearToSRGB(soft[i] / weight[i]) * 255) : 0
    }
  }
  for (let i = 0; i < count; i++) out[i * 4 + 3] = data[i * 4 + 3]
  return out
}
