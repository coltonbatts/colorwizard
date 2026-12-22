import { describe, expect, it } from 'vitest'
import { averageDisc, BRUSH_KEY, brushRadius, loadBrush, loupeSpan, showsLoupe, storeBrush } from './brush'

describe('brush', () => {
  it('sizes the brush from the picture, not the zoom', () => {
    expect(brushRadius('fine', 1597, 2000)).toBeNull()
    expect(brushRadius('stitch', 1597, 2000)).toBe(5)
    expect(brushRadius('patch', 1597, 2000)).toBe(10)
    expect(brushRadius('stitch', 200, 100)).toBe(1)
  })

  it('averages in linear light', () => {
    // 3x1 picture: black, black, white; radius 1 at the middle covers all three.
    const data = [0,0,0,255, 0,0,0,255, 255,255,255,255]
    expect(averageDisc(data, 3, 1, 1, 0, 1)).toEqual({ r: 156, g: 156, b: 156 })
  })

  it('reads a circle, not a square', () => {
    // 3x3, white corners, black elsewhere: radius 1 takes only the plus shape.
    const data = [0, 1, 2, 3, 4, 5, 6, 7, 8].flatMap((i) => (i % 2 === 0 && i !== 4 ? [255, 255, 255, 255] : [0, 0, 0, 255]))
    expect(averageDisc(data, 3, 3, 1, 1, 1)).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('ignores pixels outside the picture and transparent pixels', () => {
    const data = [200,0,0,255, 0,0,0,0]
    expect(averageDisc(data, 2, 1, 0, 0, 5)).toEqual({ r: 200, g: 0, b: 0 })
    expect(averageDisc([0,0,0,0], 1, 1, 0, 0, 2)).toBeNull()
  })

  it('widens the loupe until the whole brush circle fits', () => {
    expect(loupeSpan(null)).toBe(17)
    expect([1, 5, 10, 20].map(loupeSpan)).toEqual([17, 17, 23, 43])
    for (const radius of [1, 5, 10, 20]) expect(radius + 0.5).toBeLessThan(loupeSpan(radius) / 2)
  })

  it('hands the outline from the loupe to the picture once the picture is as large', () => {
    for (const radius of [1, 5, 10, 20]) {
      const span = loupeSpan(radius)
      const cell = 136 / span
      expect(showsLoupe(false, cell - 0.01, 136, span)).toBe(true)
      expect(showsLoupe(false, cell, 136, span)).toBe(false)
      expect(showsLoupe(true, 64, 136, span)).toBe(true)
    }
  })

  it('falls back to stitch when the stored brush is unknown or storage throws', () => {
    expect(loadBrush({ getItem: () => 'huge' })).toBe('stitch')
    expect(loadBrush({ getItem: () => { throw new Error() } })).toBe('stitch')
  })

  it('stores the brush under its key and survives a blocked store', () => {
    const saved = new Map<string, string>()
    storeBrush({ setItem: (key, value) => { saved.set(key, value) } }, 'patch')
    expect(BRUSH_KEY).toBe('colorwizard-thread-brush')
    expect(loadBrush({ getItem: (key) => saved.get(key) ?? null })).toBe('patch')
    expect(() => storeBrush({ setItem: () => { throw new Error() } }, 'fine')).not.toThrow()
  })
})
