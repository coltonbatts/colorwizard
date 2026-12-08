import { describe, expect, it } from 'vitest'
import { loupeAt, openingTag, OPENING, pickSpots, recipeLine, tagRect } from './livingWord'

const spots = [{ x: 300, y: 120 }, { x: 120, y: 130 }, { x: 600, y: 110 }]
const rest = { x: 700, y: 60 }

describe('loupeAt', () => {
  it('is not on stage before it enters', () => {
    expect(loupeAt(0.1, spots, rest, 740)).toBeNull()
  })

  it('sits exactly on each spot at its click', () => {
    OPENING.clicks.forEach((c, i) => {
      const p = loupeAt(c, spots, rest, 740)!
      expect(p.x).toBeCloseTo(spots[i].x, 6)
      expect(p.y).toBeCloseTo(spots[i].y, 6)
    })
  })

  it('moves without jumps across the whole opening', () => {
    let prev = loupeAt(OPENING.enter[0], spots, rest, 740)!
    for (let t = OPENING.enter[0] + 0.005; t <= OPENING.end; t += 0.005) {
      const p = loupeAt(t, spots, rest, 740)!
      expect(Math.hypot(p.x - prev.x, p.y - prev.y)).toBeLessThan(25)
      prev = p
    }
    expect(prev.x).toBeCloseTo(rest.x, 6)
    expect(prev.resting).toBe(1)
  })
})

describe('openingTag', () => {
  it('shows each answer after its click and hides it before the next move ends', () => {
    expect(openingTag(0.9).alpha).toBe(0)
    expect(openingTag(1.5)).toEqual({ index: 0, alpha: 1 })
    expect(openingTag(2.1).alpha).toBe(0)
    expect(openingTag(4.0).index).toBe(2)
    expect(openingTag(OPENING.end).alpha).toBe(0)
  })
})

describe('tagRect', () => {
  const word = { x: 60, y: 90, w: 620, h: 120 }
  it('never covers the word when there is room above it', () => {
    for (let x = 0; x <= 740; x += 37) for (let y = word.y; y <= word.y + word.h; y += 20) {
      const r = tagRect({ x, y }, word, 740, 228, 46)
      expect(r.y + r.h).toBeLessThanOrEqual(word.y)
      expect(r.x).toBeGreaterThanOrEqual(4)
      expect(r.x + r.w).toBeLessThanOrEqual(736)
    }
  })
})

describe('recipeLine', () => {
  const pig = (name: string) => ({ id: name, name, hex: '#000000', tintingStrength: 1 })
  it('reads whole parts, largest first', () => {
    expect(recipeLine({ paintable: true, ingredients: [
      { pigment: pig('Ivory Black'), weight: 0.2, percentage: '20%', parts: 1 },
      { pigment: pig('Titanium White'), weight: 0.8, percentage: '80%', parts: 4 },
    ] })).toBe('4 Titanium White + 1 Ivory Black')
  })
  it('falls back to percentages when there is no clean ratio', () => {
    expect(recipeLine({ paintable: false, ingredients: [
      { pigment: pig('Titanium White'), weight: 0.63, percentage: '63%' },
      { pigment: pig('Yellow Ochre'), weight: 0.37, percentage: '37%' },
    ] })).toBe('63% Titanium White + 37% Yellow Ochre')
  })
})

describe('pickSpots', () => {
  // a word box with a 40 px letter band; left third blue-green, middle deep blue, right cream
  const word = { x: 0, y: 0, w: 300, h: 60 }
  const inside = (x: number, y: number) => y >= 10 && y <= 50 && x >= 0 && x < 300
  const rgbAt = (x: number): [number, number, number] => (x < 100 ? [110, 170, 140] : x < 200 ? [30, 70, 120] : [235, 205, 160])
  const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

  it('finds each goal deep inside a letter, in its own stretch of the word', () => {
    const s = pickSpots(word, 6, inside, (x) => rgbAt(x), dist)!
    expect(s).toHaveLength(3)
    expect(s[0].x).toBeGreaterThanOrEqual(126); expect(s[0].x).toBeLessThan(186)
    expect(s[1].x).toBeLessThan(100)
    expect(s[2].x).toBeGreaterThanOrEqual(200)
    s.forEach((p) => { expect(p.y).toBeGreaterThanOrEqual(16); expect(p.y).toBeLessThanOrEqual(44) })
  })

  it('gives up when a stretch has no letter', () => {
    expect(pickSpots(word, 6, (x, y) => inside(x, y) && x < 150, (x) => rgbAt(x), dist)).toBeNull()
  })
})
