/**
 * Pure parts of the welcome's "Living word" wordmark (`LivingWordCanvas`): the opening's timeline,
 * where the loupe is at a given moment (with anticipation, asymmetric arc, and settle), which three
 * left-to-right spots of the letters it samples, precomputed web-default opening answers for zero
 * cold-start delay, where the answer card goes, ballistic + swirl droplet physics, and palette dab
 * hit-testing. No DOM, no React, so it can be thoroughly tested.
 */
import { getPaletteSolveOptions } from '@/lib/paint/palettePigments'
import type { SolveOptions } from '@/lib/paint/solveRecipe'
import type { SpectralRecipe } from '@/lib/spectral/types'
import { WEB_DEFAULT_PALETTE } from '@/lib/types/palette'

export interface Point { x: number; y: number }
export interface Box { x: number; y: number; w: number; h: number }

export interface AnswerTube {
  id: string
  name: string
  shortName: string
  hex: string
  amount: number
  isParts: boolean
}

export interface Answer {
  hex: string
  mixHex: string
  line: string
  tubes: AnswerTube[]
  thread: { number: string; name: string; hex: string }
}

/**
 * The opening, in seconds from its start. Plays once left-to-right across "ColorWizard":
 * Beats 1 and 2 hold their answer cards at full opacity for 1.2s so every pigment & DMC thread
 * is genuinely readable; Beat 3 stays pinned at full opacity after the opening finishes until
 * the visitor interacts.
 */
export const OPENING = {
  enter: [0.12, 0.72] as const,
  clicks: [0.80, 2.92, 5.04] as const,
  moves: [[2.25, 2.85], [4.37, 4.97]] as const,
  rest: [6.15, 6.75] as const,
  hint: 6.45,
  end: 7.0,
}

/** How long a dropped mix takes to launch (staggered), arc under gravity, squash, and swirl into a dab. */
export const DROP_SECONDS = 1.25

/** Duration of the tactile press dip, rebound, and pigment ripple on each sample click. */
export const PRESS_SECONDS = 0.38

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/**
 * Smooth anticipation → energetic travel → subtle 3% overshoot → cushioned settle.
 * Returns 0 at u=0, dips slightly negative around u=0.09 (anticipation), overshoots ~1.03 around
 * u=0.72, and lands strictly at 1.0 at u=1.0.
 */
export function springArcProgress(u: number): number {
  const t = clamp(u)
  if (t <= 0) return 0
  if (t >= 1) return 1
  if (t < 0.16) {
    const p = t / 0.16
    return -0.042 * Math.sin(p * Math.PI)
  }
  const v = (t - 0.16) / 0.84
  return 1 - (1 - v) ** 3 * Math.cos(v * Math.PI * 1.15)
}

/** Smooth entry curve with gentle overshoot and settle (no backward anticipation off-stage). */
export function settleProgress(u: number): number {
  const v = clamp(u)
  if (v <= 0) return 0
  if (v >= 1) return 1
  return 1 - (1 - v) ** 3 * Math.cos(v * Math.PI * 1.1)
}

/**
 * Where the loupe is during the opening: it glides in from the left onto Spot 0, hops left-to-right
 * across Spots 0 → 1 → 2 with anticipation, asymmetric arcs, and subtle settle, then glides gently
 * to its resting perch beside the word. `resting` goes 0 → 1 on the way to the park.
 */
export function loupeAt(t: number, spots: readonly Point[], rest: Point): (Point & { resting: number }) | null {
  const [a, b] = OPENING.enter
  if (t < a || spots.length < 3) return null
  if (t < OPENING.moves[0][0]) {
    const u = seg(t, a, b)
    const m = settleProgress(u)
    const arc = Math.sin(Math.pow(u, 0.78) * Math.PI) * 18
    return {
      x: lerp(-24, spots[0].x, m),
      y: lerp(spots[0].y - 30, spots[0].y, m) - arc,
      resting: 0,
    }
  }
  const hop = (i: number, u: number) => {
    const m = springArcProgress(u)
    const flight = seg(u, 0.16, 1)
    // Asymmetric parabola peaks early (~41% of flight) for energetic takeoff and graceful landing;
    // small downward anticipation crouch during u < 0.16.
    const crouch = u < 0.16 ? Math.sin((u / 0.16) * Math.PI) * 4.5 : 0
    const lift = flight > 0 ? Math.sin(Math.pow(flight, 0.76) * Math.PI) * 24 : 0
    return {
      x: lerp(spots[i].x, spots[i + 1].x, m),
      y: lerp(spots[i].y, spots[i + 1].y, m) + crouch - lift,
      resting: 0,
    }
  }
  if (t < OPENING.moves[1][0]) return hop(0, seg(t, ...OPENING.moves[0]))
  if (t < OPENING.rest[0]) return hop(1, seg(t, ...OPENING.moves[1]))
  const u = seg(t, ...OPENING.rest)
  const m = settleProgress(u)
  const lift = Math.sin(Math.pow(u, 0.8) * Math.PI) * 10
  return {
    x: lerp(spots[2].x, rest.x, m),
    y: lerp(spots[2].y, rest.y, m) - lift,
    resting: ease(u),
  }
}

/**
 * Which scripted click's answer is showing at `t` (-1 for none), and how visible its card is (0..1).
 * Beats 1 and 2 appear crisply after click, hold at full opacity (1.0) for 1.20s, and fade out as
 * the loupe lifts off. Beat 3 stays pinned at full opacity (1.0) indefinitely after it appears.
 */
export function openingTag(t: number): { index: number; alpha: number } {
  const index = OPENING.clicks.filter((c) => c <= t).length - 1
  if (index < 0) return { index, alpha: 0 }
  const click = OPENING.clicks[index]
  const appear = 1 - (1 - seg(t, click + 0.02, click + 0.20)) ** 3
  if (index === 2) return { index: 2, alpha: appear }
  const next = OPENING.moves[index][0]
  const fadeOut = 1 - seg(t, next - 0.05, next + 0.13)
  return { index, alpha: appear * fadeOut }
}

/**
 * Tactile click-press profile for `p ∈ [0, 1]`: quick downward press dip followed by elastic rebound.
 * Returns lens scale multiplier and vertical press offset (px).
 */
export function pressProfile(p: number): { scale: number; dy: number; ripple: number } {
  const t = clamp(p)
  if (t <= 0 || t >= 1) return { scale: 1, dy: 0, ripple: 0 }
  if (t < 0.28) {
    const u = t / 0.28
    const dip = Math.sin(u * Math.PI * 0.5)
    return { scale: 1 - 0.13 * dip, dy: 2.5 * dip, ripple: u * 0.3 }
  }
  const u = (t - 0.28) / 0.72
  // Damped elastic rebound back to 1.0
  const wave = Math.cos(u * Math.PI * 1.5) * Math.pow(1 - u, 2.2)
  return {
    scale: 1 - 0.13 * wave,
    dy: 2.5 * Math.max(0, wave),
    ripple: 0.3 + u * 0.7,
  }
}

/**
 * The card sits cleanly above the word (never covering the letters, so the name always reads),
 * horizontally balanced near its anchor and kept inside the stage.
 */
export function tagRect(anchor: Point, word: Box, stageWidth: number, tw: number, th: number): Box {
  const x = clamp(anchor.x - tw * 0.36, 6, Math.max(6, stageWidth - tw - 6))
  const y = Math.max(4, Math.min(anchor.y - 34, word.y) - th - 12)
  return { x, y, w: tw, h: th }
}

/** Concise pigment names for 0.5-second scannable card pills. */
const SHORT_PIGMENT_NAMES: Record<string, string> = {
  'titanium-white': 'White',
  'ivory-black': 'Black',
  'yellow-ochre': 'Ochre',
  'cadmium-red': 'Red',
  'phthalo-green': 'Green',
  'phthalo-blue': 'Blue',
  'burnt-sienna': 'Sienna',
  'burnt-umber': 'Umber',
  'raw-umber': 'Raw Umber',
}

export function shortPigmentName(id: string, fullName: string): string {
  return SHORT_PIGMENT_NAMES[id] ?? fullName
}

/** "5 Titanium White + 2 Ivory Black + 2 Phthalo Blue", or percentages when there is no clean ratio. */
export function recipeLine(recipe: Pick<SpectralRecipe, 'ingredients' | 'paintable'>): string {
  return [...recipe.ingredients]
    .sort((a, b) => b.weight - a.weight)
    .map((ing) => (recipe.paintable && ing.parts !== undefined ? `${ing.parts} ${ing.pigment.name}` : `${Math.round(ing.weight * 100)}% ${ing.pigment.name}`))
    .join(' + ')
}

/** Builds a normalized `Answer` from a live `solveRecipe` + DMC thread match. */
export function buildAnswer(
  hex: string,
  recipe: Pick<SpectralRecipe, 'ingredients' | 'paintable' | 'predictedHex'>,
  thread: { number: string; name: string; hex: string },
): Answer {
  const sorted = [...recipe.ingredients].sort((x, y) => y.weight - x.weight)
  const tubes: AnswerTube[] = sorted.map((ing) => {
    const isParts = Boolean(recipe.paintable && ing.parts !== undefined)
    return {
      id: ing.pigment.id,
      name: ing.pigment.name,
      shortName: shortPigmentName(ing.pigment.id, ing.pigment.name),
      hex: ing.pigment.hex,
      amount: isParts ? ing.parts! : ing.weight,
      isParts,
    }
  })
  return {
    hex: hex.toUpperCase(),
    mixHex: recipe.predictedHex.toUpperCase(),
    line: recipeLine(recipe),
    tubes,
    thread: { number: thread.number, name: thread.name, hex: thread.hex.toUpperCase() },
  }
}

/** Solver options for the web default palette (Core six + Burnt Sienna). */
export const WEB_DEFAULT_SOLVE_OPTIONS: SolveOptions = getPaletteSolveOptions(WEB_DEFAULT_PALETTE)!

const WEB_DEFAULT_IDS = new Set(WEB_DEFAULT_PALETTE.colors.map((c) => c.id))

/** True when `options` represents the web default palette (Core six + Burnt Sienna). */
export function isWebDefaultSolveOptions(options?: SolveOptions): boolean {
  if (!options || options.pigments || !options.paletteColorIds) return false
  if (options.paletteColorIds.length !== WEB_DEFAULT_IDS.size) return false
  return options.paletteColorIds.every((id) => WEB_DEFAULT_IDS.has(id))
}

/**
 * The three opening spots, strictly left-to-right across "ColorWizard" in `welcome-word-fill.webp`:
 * 1. Deep Prussian indigo on C / o / l (`#1C3C5C`)
 * 2. Verdant Hokusai hill green on W / i (`#50806C`)
 * 3. Warm golden ochre cloud on a / r / d (`#C49868`)
 */
export const SPOT_GOALS: ReadonlyArray<{ from: number; to: number; rgb: [number, number, number] }> = [
  { from: 0.03, to: 0.30, rgb: [28, 60, 92] },
  { from: 0.40, to: 0.62, rgb: [80, 128, 108] },
  { from: 0.70, to: 0.96, rgb: [196, 152, 104] },
]

/**
 * Precomputed exact default-palette (`WEB_DEFAULT_PALETTE`) recipes and DMC thread matches for the
 * 3 opening spots so the opening starts with zero cold-start worker delay. Verified in
 * `livingWord.test.ts` against live `solveRecipe` + `rankDmcThreadsByDeltaE`.
 */
export const DEFAULT_OPENING_ANSWERS: readonly Answer[] = [
  {
    hex: '#1C3C5C',
    mixHex: '#183D61',
    line: '3 Titanium White + 2 Phthalo Blue + 1 Ivory Black',
    tubes: [
      { id: 'titanium-white', name: 'Titanium White', shortName: 'White', hex: '#FDFDFD', amount: 3, isParts: true },
      { id: 'phthalo-blue', name: 'Phthalo Blue', shortName: 'Blue', hex: '#0F2E53', amount: 2, isParts: true },
      { id: 'ivory-black', name: 'Ivory Black', shortName: 'Black', hex: '#0B0B0B', amount: 1, isParts: true },
    ],
    thread: { number: '517', name: 'Wedgewood Dark', hex: '#213D60' },
  },
  {
    hex: '#50806C',
    mixHex: '#52836E',
    line: '5 Titanium White + 1 Ivory Black + 1 Phthalo Green',
    tubes: [
      { id: 'titanium-white', name: 'Titanium White', shortName: 'White', hex: '#FDFDFD', amount: 5, isParts: true },
      { id: 'ivory-black', name: 'Ivory Black', shortName: 'Black', hex: '#0B0B0B', amount: 1, isParts: true },
      { id: 'phthalo-green', name: 'Phthalo Green', shortName: 'Green', hex: '#123524', amount: 1, isParts: true },
    ],
    thread: { number: '163', name: 'Celadon Green Md', hex: '#4D755F' },
  },
  {
    hex: '#C49868',
    mixHex: '#C4986F',
    line: '7 Titanium White + 6 Yellow Ochre + 2 Cadmium Red + 1 Ivory Black',
    tubes: [
      { id: 'titanium-white', name: 'Titanium White', shortName: 'White', hex: '#FDFDFD', amount: 7, isParts: true },
      { id: 'yellow-ochre', name: 'Yellow Ochre', shortName: 'Ochre', hex: '#CC8E35', amount: 6, isParts: true },
      { id: 'cadmium-red', name: 'Cadmium Red', shortName: 'Red', hex: '#E52B21', amount: 2, isParts: true },
      { id: 'ivory-black', name: 'Ivory Black', shortName: 'Black', hex: '#0B0B0B', amount: 1, isParts: true },
    ],
    thread: { number: '3856', name: 'Mahogany Ult Vy Lt', hex: '#C89C74' },
  },
]

/**
 * The opening's three spots: for each goal, the point in that stretch of the word that is well inside
 * a letter (at least `margin` px of letter in four directions) and closest to the goal color.
 * `distance` compares two sRGB colors; returns null when a stretch has no such point.
 */
export function pickSpots(
  word: Box,
  margin: number,
  inside: (x: number, y: number) => boolean,
  rgbAt: (x: number, y: number) => [number, number, number],
  distance: (a: [number, number, number], b: [number, number, number]) => number,
  step = 2,
): Point[] | null {
  const deep = (x: number, y: number) => [[0, 0], [margin, 0], [-margin, 0], [0, margin], [0, -margin]].every(([dx, dy]) => inside(x + dx, y + dy))
  const spots: Point[] = []
  for (const goal of SPOT_GOALS) {
    let best: Point | null = null
    let bestD = Infinity
    for (let y = word.y; y < word.y + word.h; y += step) {
      for (let x = word.x + goal.from * word.w; x < word.x + goal.to * word.w; x += step) {
        if (!deep(x, y)) continue
        const d = distance(rgbAt(x, y), goal.rgb)
        if (d < bestD) { bestD = d; best = { x, y } }
      }
    }
    if (!best) return null
    spots.push(best)
  }
  return spots
}

export interface DropletFrame {
  visible: boolean
  x: number
  y: number
  scaleX: number
  scaleY: number
  angle: number
  alpha: number
  radiusScale: number
}

/**
 * Pure ballistic + impact-squash + orbital-swirl kinematics for pigment droplet `index` of `count`
 * (sorted largest-first so the largest pigment launches first).
 */
export function dropletKinematics(
  age: number,
  index: number,
  count: number,
  from: Point,
  target: Point,
  dabRadius: number,
): DropletFrame {
  const launchDelay = 0.04 + index * 0.075
  const flightDur = 0.44
  const swirlDur = 0.46
  if (age < launchDelay || age >= launchDelay + flightDur + swirlDur) {
    return { visible: false, x: target.x, y: target.y, scaleX: 1, scaleY: 1, angle: 0, alpha: 0, radiusScale: 0 }
  }

  const angle0 = (index / Math.max(1, count)) * Math.PI * 2 - Math.PI / 2
  const orbitR = dabRadius * 1.18
  const landX = target.x + Math.cos(angle0) * orbitR
  const landY = target.y + Math.sin(angle0) * orbitR * 0.62

  if (age < launchDelay + flightDur) {
    const u = (age - launchDelay) / flightDur
    const pop = 1 - (1 - seg(u, 0, 0.22)) ** 3
    // Ballistic gravity-accelerated arc: y(u) = y0 + vy0*u + 0.5*g*u^2
    const dy = landY - from.y
    const g = Math.max(220, Math.abs(dy) * 2.6 + 140)
    const vy0 = dy - 0.5 * g
    const x = lerp(from.x, landX, u)
    const y = from.y + vy0 * u + 0.5 * g * u * u
    const vx = landX - from.x
    const vy = vy0 + g * u
    const speed = Math.hypot(vx, vy)
    const stretch = 1 + clamp(speed / 460, 0, 0.48)
    return {
      visible: true,
      x,
      y,
      scaleX: stretch,
      scaleY: 1 / Math.sqrt(stretch),
      angle: Math.atan2(vy, vx),
      alpha: 1,
      radiusScale: pop,
    }
  }

  // Impact squash + curved inward orbital swirl into the central dab
  const w = (age - launchDelay - flightDur) / swirlDur
  const impact = w < 0.24 ? Math.sin((w / 0.24) * Math.PI) : 0
  const swirl = ease(seg(w, 0.1, 1))
  const theta = angle0 + swirl * 2.55
  const rNow = orbitR * (1 - swirl)
  const x = target.x + Math.cos(theta) * rNow
  const y = target.y + Math.sin(theta) * rNow * 0.68
  const tangAngle = theta + Math.PI / 2
  const swirlStretch = 1 + Math.sin(swirl * Math.PI) * 0.34
  return {
    visible: true,
    x,
    y,
    scaleX: impact > 0 ? 1 + 0.32 * impact : swirlStretch,
    scaleY: impact > 0 ? 1 - 0.26 * impact : 1 / Math.sqrt(swirlStretch),
    angle: impact > 0 ? 0 : tangAngle,
    alpha: 1 - seg(w, 0.72, 1),
    radiusScale: 1 - swirl * 0.55,
  }
}

/** Returns the index of the closest palette dab within `hitRadius` of `p`, or -1 if none. */
export function dabAtPoint(p: Point, centers: readonly Point[], hitRadius: number): number {
  let best = -1
  let bestDist = hitRadius
  for (let i = 0; i < centers.length; i++) {
    const d = Math.hypot(p.x - centers[i].x, p.y - centers[i].y)
    if (d <= bestDist) {
      bestDist = d
      best = i
    }
  }
  return best
}
