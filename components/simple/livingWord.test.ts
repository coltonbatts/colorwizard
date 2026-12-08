import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { rankDmcThreadsByDeltaE } from '@/lib/dmc/match'
import type { DMCThread } from '@/lib/dmc/types'
import { hexToRgb } from '@/lib/paint/plan/color'
import { solveRecipe } from '@/lib/paint/solveRecipe'
import { CORE_SIX_PIGMENT_IDS } from '@/lib/spectral/palette'
import {
  appleGlide,
  buildAnswer,
  dabAtPoint,
  DEFAULT_OPENING_ANSWERS,
  hudRect,
  isWebDefaultSolveOptions,
  loupeAt,
  OPENING,
  openingHud,
  openingTag,
  pickSpots,
  recipeLine,
  REGISTER_SECONDS,
  registerTileKinematics,
  shutterProfile,
  SPOT_GOALS,
  WEB_DEFAULT_SOLVE_OPTIONS,
  WELCOME_PRIMARIES_SOLVE_OPTIONS,
} from './livingWord'

const spots = [{ x: 145, y: 138 }, { x: 380, y: 108 }, { x: 600, y: 158 }]
const rest = { x: 700, y: 142 }

describe('loupeAt and appleGlide', () => {
  it('is not on stage before it enters', () => {
    expect(loupeAt(0.05, spots, rest)).toBeNull()
  })

  it('glides monotonically without overshoot (critically-damped Apple spring)', () => {
    let prev = appleGlide(0)
    expect(prev).toBe(0)
    for (let u = 0.02; u <= 1; u += 0.02) {
      const cur = appleGlide(u)
      expect(cur).toBeGreaterThanOrEqual(prev)
      expect(cur).toBeLessThanOrEqual(1)
      prev = cur
    }
    expect(appleGlide(1)).toBe(1)
  })

  it('fades in from the left and rests strictly on each spot at its click', () => {
    const start = loupeAt(OPENING.enter[0], spots, rest)!
    expect(start.x).toBeLessThan(spots[0].x)
    expect(start.alpha).toBe(0)
    OPENING.clicks.forEach((c, i) => {
      const p = loupeAt(c, spots, rest)!
      expect(p.x).toBeCloseTo(spots[i].x, 6)
      expect(p.y).toBeCloseTo(spots[i].y, 6)
      expect(p.resting).toBe(0)
      expect(p.alpha).toBe(1)
    })
  })

  it('moves without jumps across the whole opening and parks cleanly at rest', () => {
    let prev = loupeAt(OPENING.enter[0], spots, rest)!
    for (let t = OPENING.enter[0] + 0.005; t <= OPENING.end; t += 0.005) {
      const p = loupeAt(t, spots, rest)!
      expect(Math.hypot(p.x - prev.x, p.y - prev.y)).toBeLessThan(20)
      prev = p
    }
    expect(prev.x).toBeCloseTo(rest.x, 6)
    expect(prev.y).toBeCloseTo(rest.y, 6)
    expect(prev.resting).toBe(1)
  })
})

describe('openingHud and openingTag', () => {
  it('fades in once on Beat 1, holds Beats 1 & 2 for >= 1.1s, morphs smoothly in place, and pins Beat 3', () => {
    expect(openingHud(OPENING.clicks[0] - 0.05).alpha).toBe(0)
    for (const beat of [0, 1] as const) {
      let fullSeconds = 0
      const dt = 0.01
      for (let t = OPENING.clicks[beat]; t < OPENING.clicks[beat + 1]; t += dt) {
        const h = openingHud(t)
        if (h.index === beat && h.alpha >= 0.999 && h.morph >= 0.999) fullSeconds += dt
      }
      expect(fullSeconds).toBeGreaterThanOrEqual(1.1)
    }
    // Crossfades smoothly in place at Beat 2 click without ever dropping HUD opacity
    const midMorph = openingHud(OPENING.clicks[1] + 0.1)
    expect(midMorph.alpha).toBe(1)
    expect(midMorph.index).toBe(1)
    expect(midMorph.prevIndex).toBe(0)
    expect(midMorph.morph).toBeGreaterThan(0)
    expect(midMorph.morph).toBeLessThan(1)
    // Stays pinned on Beat 3 indefinitely
    expect(openingTag(OPENING.end)).toEqual({ index: 2, alpha: 1 })
    expect(openingTag(OPENING.end + 10)).toEqual({ index: 2, alpha: 1 })
  })
})

describe('hudRect', () => {
  const word = { x: 70, y: 96, w: 600, h: 82 }
  it('centers the Liquid Glass HUD cleanly above the word without ever overlapping letters', () => {
    for (const stageW of [375, 500, 740]) {
      const r = hudRect(word, stageW, 434, 58)
      expect(r.y + r.h).toBeLessThanOrEqual(word.y)
      expect(r.x).toBeGreaterThanOrEqual(6)
      expect(r.x + r.w).toBeLessThanOrEqual(stageW - 6)
    }
  })
})

describe('recipeLine', () => {
  const pig = (name: string) => ({ id: name, name, hex: '#000000', tintingStrength: 1 })
  it('reads whole parts, largest first', () => {
    expect(recipeLine({
      paintable: true,
      ingredients: [
        { pigment: pig('Crimson Red'), weight: 0.25, percentage: '25%', parts: 1 },
        { pigment: pig('Cadmium Yellow'), weight: 0.75, percentage: '75%', parts: 3 },
      ],
    })).toBe('3 Cadmium Yellow + 1 Crimson Red')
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
  it('orders the three secondary stretches strictly left-to-right (Orange -> Green -> Violet)', () => {
    expect(SPOT_GOALS).toHaveLength(3)
    expect(SPOT_GOALS[0].to).toBeLessThan(SPOT_GOALS[1].from)
    expect(SPOT_GOALS[1].to).toBeLessThan(SPOT_GOALS[2].from)
  })

  const word = { x: 0, y: 0, w: 300, h: 60 }
  const inside = (x: number, y: number) => y >= 10 && y <= 50 && x >= 0 && x < 300
  const rgbAt = (x: number): [number, number, number] => (x < 100 ? [248, 116, 44] : x < 200 ? [60, 128, 64] : [80, 44, 88])
  const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

  it('finds each secondary goal deep inside a letter in strict left-to-right order', () => {
    const s = pickSpots(word, 6, inside, (x) => rgbAt(x), dist)!
    expect(s).toHaveLength(3)
    expect(s[0].x).toBeLessThan(s[1].x)
    expect(s[1].x).toBeLessThan(s[2].x)
    expect(s[0].x).toBeLessThan(100)
    expect(s[1].x).toBeGreaterThanOrEqual(120)
    expect(s[1].x).toBeLessThan(200)
    expect(s[2].x).toBeGreaterThanOrEqual(210)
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

  it('matches live solveRecipe + rankDmcThreadsByDeltaE for pure 2-primary -> secondary mixes', async () => {
    const raw = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'public/data/dmc-floss.json'), 'utf8'))
    const threads: DMCThread[] = raw.threads ?? raw
    expect(DEFAULT_OPENING_ANSWERS).toHaveLength(3)

    for (let i = 0; i < DEFAULT_OPENING_ANSWERS.length; i++) {
      const precomputed = DEFAULT_OPENING_ANSWERS[i]
      // Every opening secondary uses purely two primaries (no mud, no white/black)
      expect(precomputed.tubes).toHaveLength(2)
      const [r, g, b] = hexToRgb(precomputed.hex)
      expect(SPOT_GOALS[i].rgb).toEqual([r, g, b])

      const recipe = await solveRecipe(precomputed.hex, WELCOME_PRIMARIES_SOLVE_OPTIONS)
      const thread = rankDmcThreadsByDeltaE({ r, g, b }, threads)[0]
      const live = buildAnswer(precomputed.hex, recipe, thread)
      expect(precomputed).toEqual(live)
    }
  })
})

describe('shutterProfile, registerTileKinematics, and dabAtPoint', () => {
  it('provides a subtle micro-press and expanding shutter ring', () => {
    expect(shutterProfile(0)).toEqual({ scale: 1, ring: 0 })
    expect(shutterProfile(0.18).scale).toBeLessThan(1)
    expect(shutterProfile(0.18).scale).toBeGreaterThan(0.92)
    expect(shutterProfile(0.5).ring).toBeGreaterThan(0.5)
    expect(shutterProfile(1)).toEqual({ scale: 1, ring: 0 })
  })

  it('scales register squircles quietly into place within REGISTER_SECONDS', () => {
    const early = registerTileKinematics(0.08)
    const done = registerTileKinematics(REGISTER_SECONDS)
    expect(early.settled).toBe(false)
    expect(early.scale).toBeGreaterThan(0.8)
    expect(early.scale).toBeLessThan(1)
    expect(done).toEqual({ scale: 1, alpha: 1, glint: 0, settled: true })
  })

  it('hit-tests register squircle tiles accurately', () => {
    const centers = [{ x: 326, y: 230 }, { x: 370, y: 230 }, { x: 414, y: 230 }]
    expect(dabAtPoint({ x: 372, y: 232 }, centers, 23)).toBe(1)
    expect(dabAtPoint({ x: 320, y: 226 }, centers, 23)).toBe(0)
    expect(dabAtPoint({ x: 100, y: 100 }, centers, 23)).toBe(-1)
  })
})
