// The welcome wordmark's palette (motion/welcome-wordmark/src/primariesInk.json) is computed, not picked:
// three primaries, their equal-part mixes, and the ink the heart of the mark turns into. These tests
// re-mix it with the app's own mixer, so the logo can't drift from the engine it advertises.
import { describe, expect, it } from 'vitest'
import { Color, mix } from 'spectral.js'
import { converter, differenceCiede2000 } from 'culori'
import palette from '../../motion/welcome-wordmark/src/primariesInk.json'

const toLab = converter('lab') // CIELAB D50, as the app's deltaE (culori) uses
const de00 = differenceCiede2000()
const lch = (hex: string) => {
  const { l, a, b } = toLab(hex)!
  return { L: l, C: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 }
}
const mixHex = (...parts: [string, number][]) =>
  mix(...parts.map(([hex, w]) => [new Color(hex), w] as [Color, number])).toString({ format: 'hex' }).toUpperCase()

const { red, yellow, blue } = palette.primaries
const r = palette.inkRatio

describe('welcome wordmark palette', () => {
  it('stores the mixes spectral.js actually makes', () => {
    expect(palette.mixes.orange).toBe(mixHex([red, 1], [yellow, 1]))
    expect(palette.mixes.green).toBe(mixHex([yellow, 1], [blue, 1]))
    expect(palette.mixes.violet).toBe(mixHex([blue, 1], [red, 1]))
    expect(palette.mixes.ink).toBe(mixHex([red, r.red], [yellow, r.yellow], [blue, r.blue]))
  })

  it('makes an ink that is dark and nearly neutral (L* <= 25, C* <= 8)', () => {
    const ink = lch(palette.mixes.ink)
    expect(ink.L).toBeLessThanOrEqual(25)
    expect(ink.C).toBeLessThanOrEqual(8)
  })

  it('keeps the primaries inside the brief hue limits', () => {
    const inRange = (h: number, lo: number, hi: number) => h >= lo && h <= hi
    expect(inRange(lch(red).h, 20, 35)).toBe(true)
    expect(inRange(lch(yellow).h, 85, 100)).toBe(true)
    expect(inRange(lch(blue).h, 250, 265)).toBe(true)
  })

  it('separates all eight colours (primaries, mixes, ink, paper) by CIEDE2000 >= 12', () => {
    const all = { ...palette.primaries, ...palette.mixes, paper: palette.paper }
    const names = Object.keys(all) as (keyof typeof all)[]
    const close: string[] = []
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        const d = de00(all[names[i]], all[names[j]])
        if (d < 12) close.push(`${names[i]}/${names[j]} ${d.toFixed(1)}`)
      }
    }
    expect(close).toEqual([])
  })
})
