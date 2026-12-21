import { describe, expect, it } from 'vitest'
import { getRelativeLuminance } from '../valueScale'
import { squintPixels } from './squint'

function picture(width: number, height: number, at: (x: number, y: number) => [number, number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(at(x, y), (y * width + x) * 4)
  return data
}
const pixel = (data: Uint8ClampedArray, width: number, x: number, y: number) => Array.from(data.slice((y * width + x) * 4, (y * width + x) * 4 + 4))

describe('squintPixels', () => {
  it('leaves a flat color alone', () => {
    const out = squintPixels(picture(60, 40, () => [218, 196, 159, 255]), 60, 40)
    for (const [x, y] of [[0, 0], [30, 20], [59, 39]]) expect(pixel(out, 60, x, y)).toEqual([218, 196, 159, 255])
  })

  it('melts fine detail but keeps big masses apart', () => {
    // Left half is a 1 px black and white check; right half is dark.
    const out = squintPixels(picture(200, 100, (x, y) => {
      const v = x >= 100 ? 20 : (x + y) % 2 ? 255 : 0
      return [v, v, v, 255]
    }), 200, 100)
    const [a] = pixel(out, 200, 40, 50)
    const [b] = pixel(out, 200, 41, 50)
    expect(Math.abs(a - b)).toBeLessThanOrEqual(12)
    expect(pixel(out, 200, 160, 50)[0]).toBe(20)
    expect(a).toBeGreaterThan(150)
  })

  it('averages light, so half black and half white reads as half the light', () => {
    const out = squintPixels(picture(100, 100, (x) => (x % 2 ? [255, 255, 255, 255] : [0, 0, 0, 255])), 100, 100)
    const [r, g, b] = pixel(out, 100, 50, 50)
    expect(getRelativeLuminance(r, g, b)).toBeGreaterThan(0.38)
    expect(getRelativeLuminance(r, g, b)).toBeLessThan(0.62)
  })

  it('does not let transparent pixels darken their neighbors', () => {
    const out = squintPixels(picture(100, 40, (x) => (x < 50 ? [200, 100, 50, 255] : [0, 0, 0, 0])), 100, 40)
    expect(pixel(out, 100, 49, 20)).toEqual([200, 100, 50, 255])
    expect(pixel(out, 100, 80, 20)[3]).toBe(0)
  })
})
