import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { rankDmcThreadsByDeltaE } from '@/lib/dmc/match'
import type { DMCThread } from '@/lib/dmc/types'
import { hexToRgb } from '@/lib/paint/plan/color'
import { solveRecipe } from '@/lib/paint/solveRecipe'
import { CORE_SIX_PIGMENT_IDS } from '@/lib/spectral/palette'
import {
  buildAnswer,
  dabAtPoint,
  DEFAULT_OPENING_ANSWERS,
  DROP_SECONDS,
  dropletKinematics,
  isWebDefaultSolveOptions,
  loupeAt,
  OPENING,
  openingTag,
  pickSpots,
  pressProfile,
  recipeLine,
  SPOT_GOALS,
  springArcProgress,
  tagRect,
  WEB_DEFAULT_SOLVE_OPTIONS,
} from './livingWord'

const spots = [{ x: 140, y: 142 }, { x: 380, y: 138 }, { x: 610, y: 136 }]
const rest = { x: 700, y: 146 }

describe('loupeAt', () => {
  it('is not on stage before it enters', () => {
    expect(loupeAt(0.05, spots, rest)).toBeNull()
  })

  it('enters from the left and sits strictly on each spot at its click', () => {
    const start = loupeAt(OPENING.enter[0], spots, rest)!
    expect(start.x).toBeLessThan(spots[0].x)
    OPENING.clicks.forEach((c, i) => {
      const p = loupeAt(c, spots, rest)!
      expect(p.x).toBeCloseTo(spots[i].x, 6)
      expect(p.y).toBeCloseTo(spots[i].y, 6)
      expect(p.resting).toBe(0)
    })
  })

  it('uses anticipation before takeoff and subtle overshoot before settling', () => {
    expect(springArcProgress(0)).toBe(0)
    expect(springArcProgress(0.08)).toBeLessThan(0)
    expect(springArcProgress(0.72)).toBeGreaterThan(1)
    expect(springArcProgress(1)).toBe(1)
  })

  it('moves without jumps across the whole opening and parks cleanly at rest', () => {
    let prev = loupeAt(OPENING.enter[0], spots, rest)!
    for (let t = OPENING.enter[0] + 0.005; t <= OPENING.end; t += 0.005) {
      const p = loupeAt(t, spots, rest)!
      expect(Math.hypot(p.x - prev.x, p.y - prev.y)).toBeLessThan(25)
      prev = p
    }
    expect(prev.x).toBeCloseTo(rest.x, 6)
    expect(prev.y).toBeCloseTo(rest.y, 6)
    expect(prev.resting).toBe(1)
  })
})

describe('openingTag', () => {
  it('holds Beats 1 and 2 at full opacity for at least 1.1s so each card is readable', () => {
    expect(openingTag(OPENING.clicks[0] - 0.05).alpha).toBe(0)
    for (const beat of [0, 1] as const) {
      let fullSeconds = 0
      const dt = 0.01
      for (let t = OPENING.clicks[beat]; t < OPENING.clicks[beat + 1]; t += dt) {
        const tag = openingTag(t)
        if (tag.index === beat && tag.alpha >= 0.999) fullSeconds += dt
      }
      expect(fullSeconds).toBeGreaterThanOrEqual(1.1)
    }
    // Fades out cleanly between Beat 1 and Beat 2
    expect(openingTag(OPENING.moves[0][0] + 0.2).alpha).toBe(0)
  })

  it('keeps Beat 3 pinned at full opacity after the opening finishes', () => {
    expect(openingTag(OPENING.clicks[2] + 0.25)).toEqual({ index: 2, alpha: 1 })
    expect(openingTag(OPENING.end)).toEqual({ index: 2, alpha: 1 })
    expect(openingTag(OPENING.end + 10)).toEqual({ index: 2, alpha: 1 })
  })
})

describe('tagRect', () => {
  const word = { x: 60, y: 96, w: 620, h: 82 }
  it('never covers the word when there is room above it and stays inside the stage', () => {
    for (let x = 0; x <= 740; x += 37) {
      for (let y = word.y; y <= word.y + word.h; y += 20) {
        const r = tagRect({ x, y }, word, 740, 290, 64)
        expect(r.y + r.h).toBeLessThanOrEqual(word.y)
        expect(r.x).toBeGreaterThanOrEqual(6)
        expect(r.x + r.w).toBeLessThanOrEqual(734)
      }
    }
  })
})

describe('recipeLine', () => {
  const pig = (name: string) => ({ id: name, name, hex: '#000000', tintingStrength: 1 })
  it('reads whole parts, largest first', () => {
    expect(recipeLine({
      paintable: true,
      ingredients: [
        { pigment: pig('Ivory Black'), weight: 0.2, percentage: '20%', parts: 1 },
        { pigment: pig('Titanium White'), weight: 0.8, percentage: '80%', parts: 4 },
      ],
    })).toBe('4 Titanium White + 1 Ivory Black')
  })

  it('falls back to percentages when there is no clean ratio', () => {
    expect(recipeLine({
      paintable: false,
      ingredients: [
        { pigment: pig('Titanium White'), weight: 0.63, percentage: '63%' },
        { pigment: pig('Yellow Ochre'), weight: 0.37, percentage: '37%' },
      ],
    })).toBe('63% Titanium White + 37% Yellow Ochre')
  })
})

describe('SPOT_GOALS and pickSpots', () => {
  it('orders the three opening stretches strictly left-to-right', () => {
    expect(SPOT_GOALS).toHaveLength(3)
    expect(SPOT_GOALS[0].to).toBeLessThan(SPOT_GOALS[1].from)
    expect(SPOT_GOALS[1].to).toBeLessThan(SPOT_GOALS[2].from)
  })

  // A word box with a 40 px letter band: left indigo, middle green, right warm ochre
  const word = { x: 0, y: 0, w: 300, h: 60 }
  const inside = (x: number, y: number) => y >= 10 && y <= 50 && x >= 0 && x < 300
  const rgbAt = (x: number): [number, number, number] => (x < 100 ? [28, 60, 92] : x < 200 ? [80, 128, 108] : [196, 152, 104])
  const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

  it('finds each goal deep inside a letter in strict left-to-right order', () => {
    const s = pickSpots(word, 6, inside, (x) => rgbAt(x), dist)!
    expect(s).toHaveLength(3)
    expect(s[0].x).toBeLessThan(s[1].x)
    expect(s[1].x).toBeLessThan(s[2].x)
    expect(s[0].x).toBeLessThan(100)
    expect(s[1].x).toBeGreaterThanOrEqual(120)
    expect(s[1].x).toBeLessThan(200)
    expect(s[2].x).toBeGreaterThanOrEqual(210)
    s.forEach((p) => {
      expect(p.y).toBeGreaterThanOrEqual(16)
      expect(p.y).toBeLessThanOrEqual(44)
    })
  })

  it('gives up when a stretch has no letter', () => {
    expect(pickSpots(word, 6, (x, y) => inside(x, y) && x < 150, (x) => rgbAt(x), dist)).toBeNull()
  })
})

describe('DEFAULT_OPENING_ANSWERS consistency', () => {
  it('recognizes web default solve options and rejects custom or Core-six-only options', () => {
    expect(isWebDefaultSolveOptions(WEB_DEFAULT_SOLVE_OPTIONS)).toBe(true)
    expect(isWebDefaultSolveOptions({ paletteColorIds: [...WEB_DEFAULT_SOLVE_OPTIONS.paletteColorIds!].reverse() })).toBe(true)
    expect(isWebDefaultSolveOptions(undefined)).toBe(false)
    expect(isWebDefaultSolveOptions({ paletteColorIds: [...CORE_SIX_PIGMENT_IDS] })).toBe(false)
    expect(isWebDefaultSolveOptions({ pigments: [] })).toBe(false)
  })

  it('matches live solveRecipe + rankDmcThreadsByDeltaE for the web default palette', async () => {
    const raw = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'public/data/dmc-floss.json'), 'utf8'))
    const threads: DMCThread[] = raw.threads ?? raw
    expect(DEFAULT_OPENING_ANSWERS).toHaveLength(3)

    for (let i = 0; i < DEFAULT_OPENING_ANSWERS.length; i++) {
      const precomputed = DEFAULT_OPENING_ANSWERS[i]
      // Spot goal RGB must match the precomputed canonical hex
      const [r, g, b] = hexToRgb(precomputed.hex)
      expect(SPOT_GOALS[i].rgb).toEqual([r, g, b])

      const recipe = await solveRecipe(precomputed.hex, WEB_DEFAULT_SOLVE_OPTIONS)
      const thread = rankDmcThreadsByDeltaE({ r, g, b }, threads)[0]
      const live = buildAnswer(precomputed.hex, recipe, thread)
      expect(precomputed).toEqual(live)
    }
  })
})

describe('pressProfile, dropletKinematics, and dabAtPoint', () => {
  it('dips and rebounds cleanly during a click press', () => {
    expect(pressProfile(0).scale).toBe(1)
    expect(pressProfile(0.2).scale).toBeLessThan(1)
    expect(pressProfile(0.2).dy).toBeGreaterThan(0)
    expect(pressProfile(1).scale).toBe(1)
  })

  it('staggers droplets largest-first, accelerates under gravity, and coalesces within DROP_SECONDS', () => {
    const from = { x: 140, y: 140 }
    const target = { x: 300, y: 230 }
    // Index 0 launches before index 1
    expect(dropletKinematics(0.06, 0, 3, from, target, 15).visible).toBe(true)
    expect(dropletKinematics(0.06, 1, 3, from, target, 15).visible).toBe(false)
    // Gravity-accelerated downward velocity stretches droplet in flight
    const midFlight = dropletKinematics(0.28, 0, 3, from, target, 15)
    expect(midFlight.visible).toBe(true)
    expect(midFlight.scaleX).toBeGreaterThan(1)
    // Swirls inward toward target center during coalesce phase
    const earlySwirl = dropletKinematics(0.56, 0, 3, from, target, 15)
    const lateSwirl = dropletKinematics(0.84, 0, 3, from, target, 15)
    const dEarly = Math.hypot(earlySwirl.x - target.x, earlySwirl.y - target.y)
    const dLate = Math.hypot(lateSwirl.x - target.x, lateSwirl.y - target.y)
    expect(dLate).toBeLessThan(dEarly)
    // All droplets finish before DROP_SECONDS
    for (let j = 0; j < 4; j++) {
      expect(dropletKinematics(DROP_SECONDS, j, 4, from, target, 15).visible).toBe(false)
    }
  })

  it('hit-tests palette dabs accurately', () => {
    const centers = [{ x: 326, y: 230 }, { x: 370, y: 230 }, { x: 414, y: 230 }]
    expect(dabAtPoint({ x: 372, y: 232 }, centers, 23)).toBe(1)
    expect(dabAtPoint({ x: 320, y: 225 }, centers, 23)).toBe(0)
    expect(dabAtPoint({ x: 100, y: 100 }, centers, 23)).toBe(-1)
  })
})
