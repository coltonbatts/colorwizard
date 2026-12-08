/**
 * Pure parts of the welcome's "Living word" wordmark (`LivingWordCanvas`):
 * 1980s Apple 6-band spectrum meets ultra-modern Liquid Glass.
 *
 * Contains the serene Apple-spring opening timeline, smooth in-place HUD morphing,
 * 3 left-to-right primary-to-secondary sample spots (Orange, Green, Violet), precomputed
 * opening answers for zero cold-start delay, precision register tile kinematics, and
 * swatch hit-testing. No DOM, no React.
 */
import { getPaletteSolveOptions } from '@/lib/paint/palettePigments'
import type { SolveOptions } from '@/lib/paint/solveRecipe'
import type { Pigment, SpectralRecipe } from '@/lib/spectral/types'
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
 * The opening, in seconds from its start. Glides serenely left-to-right across "ColorWizard":
 * Beat 1 Tangerine Orange (3 Yellow + 1 Red) -> Beat 2 Emerald Green (3 Yellow + 2 Blue)
 * -> Beat 3 Royal Violet (4 Red + 3 Blue). Beats 1 & 2 hold for 1.3s; Beat 3 stays pinned.
 */
export const OPENING = {
  enter: [0.10, 0.72] as const,
  clicks: [0.78, 2.86, 4.94] as const,
  moves: [[2.12, 2.80], [4.20, 4.88]] as const,
  rest: [6.05, 6.72] as const,
  hint: 6.30,
  end: 6.85,
}

/** Duration of a glass squircle swatch clicking quietly into the register below. */
export const REGISTER_SECONDS = 0.42

/** Duration of the subtle optical shutter press + refraction ring on sample click. */
export const SHUTTER_SECONDS = 0.34

/** Duration of the smooth in-place crossfade when the Liquid Glass HUD switches colors. */
export const HUD_MORPH_SECONDS = 0.26

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/**
 * Critically-damped Apple-style glide curve: smooth launch, long serene deceleration,
 * strictly monotonic from 0 to 1 with zero cartoonish bounce or overshoot.
 */
export function appleGlide(u: number): number {
  const t = clamp(u)
  const smoothstep = t * t * (3 - 2 * t)
  const longSettle = 1 - (1 - t) ** 3
  return lerp(smoothstep, longSettle, 0.48)
}

export interface LoupePose extends Point {
  resting: number
  alpha: number
}

/**
 * Where the Liquid Glass loupe is during the opening: fades in gently on the left,
 * glides effortlessly left-to-right across Spots 0 -> 1 -> 2, then parks serenely at `rest`.
 */
export function loupeAt(t: number, spots: readonly Point[], rest: Point): LoupePose | null {
  const [a, b] = OPENING.enter
  if (t < a || spots.length < 3) return null
  if (t < OPENING.moves[0][0]) {
    const u = seg(t, a, b)
    const m = appleGlide(u)
    return {
      x: lerp(spots[0].x - 64, spots[0].x, m),
      y: lerp(spots[0].y - 6, spots[0].y, m),
      resting: 0,
      alpha: 1 - (1 - seg(u, 0, 0.45)) ** 2,
    }
  }
  const glide = (i: number, u: number): LoupePose => {
    const m = appleGlide(u)
    // Whisper-gentle 4px curve — feels guided by a steady hand, never bouncy
    const arc = Math.sin(m * Math.PI) * 4
    return {
      x: lerp(spots[i].x, spots[i + 1].x, m),
      y: lerp(spots[i].y, spots[i + 1].y, m) - arc,
      resting: 0,
      alpha: 1,
    }
  }
  if (t < OPENING.moves[1][0]) return glide(0, seg(t, ...OPENING.moves[0]))
  if (t < OPENING.rest[0]) return glide(1, seg(t, ...OPENING.moves[1]))
  const u = seg(t, ...OPENING.rest)
  const m = appleGlide(u)
  return {
    x: lerp(spots[2].x, rest.x, m),
    y: lerp(spots[2].y, rest.y, m),
    resting: m,
    alpha: 1,
  }
}

export interface HudState {
  /** Active beat index (-1 before Beat 1 click). */
  index: number
  /** Previous beat index while crossfading in place (-1 when settled). */
  prevIndex: number
  /** Overall HUD opacity (0 before Beat 1, fades in once, stays at 1.0 seamlessly). */
  alpha: number
  /** 0 -> 1 crossfade progress from `prevIndex` to `index` inside the stationary glass HUD. */
  morph: number
}

/**
 * State of the single floating Liquid Glass HUD during the opening: appears cleanly once on
 * Beat 1 and morphs smoothly in place across Beats 1 -> 2 -> 3, staying pinned on Beat 3.
 */
export function openingHud(t: number): HudState {
  const index = OPENING.clicks.filter((c) => c <= t).length - 1
  if (index < 0) return { index: -1, prevIndex: -1, alpha: 0, morph: 1 }
  const firstClick = OPENING.clicks[0]
  const alpha = 1 - (1 - seg(t, firstClick + 0.02, firstClick + 0.24)) ** 3
  if (index === 0) return { index: 0, prevIndex: -1, alpha, morph: 1 }
  const click = OPENING.clicks[index]
  const morph = appleGlide(seg(t, click, click + HUD_MORPH_SECONDS))
  return { index, prevIndex: morph < 1 ? index - 1 : -1, alpha, morph }
}

/** Convenience wrapper returning active beat index and HUD visibility for test invariants. */
export function openingTag(t: number): { index: number; alpha: number } {
  const hud = openingHud(t)
  return { index: hud.index, alpha: hud.alpha }
}

/**
 * Subtle optical shutter micro-press on sample click (`p ∈ [0, 1]`):
 * crisp 6% tactile dip + clean expanding refraction ring, zero distortion.
 */
export function shutterProfile(p: number): { scale: number; ring: number } {
  const t = clamp(p)
  if (t <= 0 || t >= 1) return { scale: 1, ring: 0 }
  const dip = t < 0.35 ? Math.sin((t / 0.35) * Math.PI) : 0
  return {
    scale: 1 - 0.06 * dip,
    ring: 1 - (1 - t) ** 2.2,
  }
}

/**
 * Quiet optical exposure / key-click kinematics for a glass squircle swatch entering the register.
 */
export function registerTileKinematics(age: number): { scale: number; alpha: number; glint: number; settled: boolean } {
  if (age >= REGISTER_SECONDS) return { scale: 1, alpha: 1, glint: 0, settled: true }
  const u = clamp(age / REGISTER_SECONDS)
  return {
    scale: lerp(0.80, 1, appleGlide(u)),
    alpha: 1 - (1 - seg(u, 0, 0.45)) ** 2,
    glint: seg(u, 0.14, 0.92),
    settled: false,
  }
}

/**
 * Centered architectural placement for the floating Liquid Glass HUD cleanly above the word.
 */
export function hudRect(word: Box, stageWidth: number, tw: number, th: number): Box {
  const w = Math.min(tw, stageWidth - 12)
  const x = Math.round((stageWidth - w) / 2)
  const y = Math.max(6, Math.round(word.y - th - 16))
  return { x, y, w, h: th }
}

/** Concise pigment names for ultra-clean tabular HUD readouts. */
const SHORT_PIGMENT_NAMES: Record<string, string> = {
  'titanium-white': 'White',
  'ivory-black': 'Black',
  'cadmium-yellow': 'Yellow',
  'crimson-red': 'Red',
  'ultramarine-blue': 'Blue',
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

/** "3 Cadmium Yellow + 1 Crimson Red", or percentages when there is no clean ratio. */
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

/**
 * Welcome wordmark studio Primaries palette (Red, Yellow, Blue + White/Black) so visitors
 * see pure primaries mixing cleanly into vivid secondaries (Orange, Green, Violet).
 * Custom user palettes still override this when active.
 */
export const WELCOME_PRIMARIES_PIGMENTS: readonly Pigment[] = [
  { id: 'titanium-white', name: 'Titanium White', hex: '#FDFDFD', tintingStrength: 1.0, isValueAdjuster: true },
  { id: 'ivory-black', name: 'Ivory Black', hex: '#0B0B0B', tintingStrength: 5.0, isValueAdjuster: true },
  { id: 'cadmium-yellow', name: 'Cadmium Yellow', hex: '#F5C400', tintingStrength: 1.0 },
  { id: 'crimson-red', name: 'Crimson Red', hex: '#D91E48', tintingStrength: 1.8 },
  { id: 'ultramarine-blue', name: 'Ultramarine Blue', hex: '#183A9E', tintingStrength: 2.2 },
]

export const WELCOME_PRIMARIES_SOLVE_OPTIONS: SolveOptions = {
  pigments: [...WELCOME_PRIMARIES_PIGMENTS],
}

/** Solver options for the web default palette (Core six + Burnt Sienna). */
export const WEB_DEFAULT_SOLVE_OPTIONS: SolveOptions = getPaletteSolveOptions(WEB_DEFAULT_PALETTE)!

const WEB_DEFAULT_IDS = new Set(WEB_DEFAULT_PALETTE.colors.map((c) => c.id))

/** True when `options` represents the unmodified web default palette. */
export function isWebDefaultSolveOptions(options?: SolveOptions): boolean {
  if (!options || options.pigments || !options.paletteColorIds) return false
  if (options.paletteColorIds.length !== WEB_DEFAULT_IDS.size) return false
  return options.paletteColorIds.every((id) => WEB_DEFAULT_IDS.has(id))
}

/**
 * Three left-to-right secondary spots across the 1980s Apple 6-band spectrum wordmark:
 * 1. Band 3 Tangerine Orange (`#F8742C`) on o / l  -> 3 Yellow + 1 Red
 * 2. Band 1 Emerald Green    (`#3C8040`) on W      -> 3 Yellow + 2 Blue
 * 3. Band 5 Royal Violet     (`#502C58`) on a / r / d -> 4 Red + 3 Blue
 */
export const SPOT_GOALS: ReadonlyArray<{ from: number; to: number; rgb: [number, number, number] }> = [
  { from: 0.14, to: 0.30, rgb: [248, 116, 44] },
  { from: 0.42, to: 0.58, rgb: [60, 128, 64] },
  { from: 0.72, to: 0.90, rgb: [80, 44, 88] },
]

/**
 * Precomputed exact 2-primary -> secondary opening answers for `WELCOME_PRIMARIES_SOLVE_OPTIONS`
 * so the opening starts with zero cold-start delay. Verified live in `livingWord.test.ts`.
 */
export const DEFAULT_OPENING_ANSWERS: readonly Answer[] = [
  {
    hex: '#F8742C',
    mixHex: '#F77427',
    line: '3 Cadmium Yellow + 1 Crimson Red',
    tubes: [
      { id: 'cadmium-yellow', name: 'Cadmium Yellow', shortName: 'Yellow', hex: '#F5C400', amount: 3, isParts: true },
      { id: 'crimson-red', name: 'Crimson Red', shortName: 'Red', hex: '#D91E48', amount: 1, isParts: true },
    ],
    thread: { number: '740', name: 'Tangerine', hex: '#F66E1D' },
  },
  {
    hex: '#3C8040',
    mixHex: '#3F7F3F',
    line: '3 Cadmium Yellow + 2 Ultramarine Blue',
    tubes: [
      { id: 'cadmium-yellow', name: 'Cadmium Yellow', shortName: 'Yellow', hex: '#F5C400', amount: 3, isParts: true },
      { id: 'ultramarine-blue', name: 'Ultramarine Blue', shortName: 'Blue', hex: '#183A9E', amount: 2, isParts: true },
    ],
    thread: { number: '909', name: 'Emerald Green Vy Dk', hex: '#33793F' },
  },
  {
    hex: '#502C58',
    mixHex: '#522C56',
    line: '4 Crimson Red + 3 Ultramarine Blue',
    tubes: [
      { id: 'crimson-red', name: 'Crimson Red', shortName: 'Red', hex: '#D91E48', amount: 4, isParts: true },
      { id: 'ultramarine-blue', name: 'Ultramarine Blue', shortName: 'Blue', hex: '#183A9E', amount: 3, isParts: true },
    ],
    thread: { number: '550', name: 'Violet Very Dark', hex: '#462158' },
  },
]

/**
 * Picks the three opening spots: for each goal, the point in that horizontal stretch of the word
 * well inside a letter (`margin` px in four directions) closest to the goal's band color.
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

/** Returns the index of the closest register swatch tile within `hitRadius` of `p`, or -1 if none. */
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
