/**
 * Pure parts of the welcome's "Living word" wordmark (`LivingWordCanvas`): the opening's timeline,
 * where the loupe is at a given moment, which three spots of the letters it clicks, where the answer
 * tag goes, and how a recipe reads on the tag. No DOM, no React, so it can be tested.
 */
import type { SpectralRecipe } from '@/lib/spectral/types'

export interface Point { x: number; y: number }
export interface Box { x: number; y: number; w: number; h: number }

/** The opening, in seconds from its start. It plays once; after `end` nothing moves unless touched. */
export const OPENING = {
  enter: [0.25, 0.85] as const,
  clicks: [1.0, 2.35, 3.55] as const,
  moves: [[1.7, 2.25], [2.95, 3.45]] as const,
  rest: [4.6, 5.3] as const,
  hint: 5.4,
  end: 6.0,
}

/** How long a dropped mix takes to fall and merge into the palette. */
export const DROP_SECONDS = 1.0

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/**
 * Where the loupe is during the opening: it enters from the right edge, rests on each spot at its
 * click, hops between spots, and finally parks at `rest`. `resting` goes 0 → 1 on the way to the park.
 */
export function loupeAt(t: number, spots: readonly Point[], rest: Point, stageWidth: number): (Point & { resting: number }) | null {
  const [a, b] = OPENING.enter
  if (t < a || spots.length < 3) return null
  if (t < OPENING.moves[0][0]) {
    const m = ease(seg(t, a, b))
    return { x: lerp(stageWidth + 20, spots[0].x, m), y: lerp(spots[0].y - 40, spots[0].y, m), resting: 0 }
  }
  const hop = (i: number, m: number) => ({
    x: lerp(spots[i].x, spots[i + 1].x, m),
    y: lerp(spots[i].y, spots[i + 1].y, m) - Math.sin(m * Math.PI) * 14,
    resting: 0,
  })
  if (t < OPENING.moves[1][0]) return hop(0, ease(seg(t, ...OPENING.moves[0])))
  if (t < OPENING.rest[0]) return hop(1, ease(seg(t, ...OPENING.moves[1])))
  const m = ease(seg(t, ...OPENING.rest))
  return { x: lerp(spots[2].x, rest.x, m), y: lerp(spots[2].y, rest.y, m), resting: m }
}

/** Which scripted click's answer is showing at `t` (-1 for none), and how visible its tag is (0..1). */
export function openingTag(t: number): { index: number; alpha: number } {
  const index = OPENING.clicks.filter((c) => c <= t).length - 1
  if (index < 0) return { index, alpha: 0 }
  const click = OPENING.clicks[index]
  const next = index < 2 ? OPENING.moves[index][0] : OPENING.rest[0]
  const appear = 1 - (1 - seg(t, click + 0.05, click + 0.3)) ** 3
  return { index, alpha: appear * (1 - seg(t, next - 0.05, next + 0.2)) }
}

/**
 * The tag sits above the word (never over it, so the name always reads) and starts a little left
 * of the loupe, kept inside the stage. A leader line joins it to the loupe.
 */
export function tagRect(loupe: Point, word: Box, stageWidth: number, tw: number, th: number): Box {
  const x = clamp(loupe.x - 30, 4, Math.max(4, stageWidth - tw - 4))
  const y = Math.max(2, Math.min(loupe.y - 30, word.y) - th - 10)
  return { x, y, w: tw, h: th }
}

/** "5 Titanium White + 2 Ivory Black + 2 Phthalo Blue", or percentages when there is no clean ratio. */
export function recipeLine(recipe: Pick<SpectralRecipe, 'ingredients' | 'paintable'>): string {
  return [...recipe.ingredients]
    .sort((a, b) => b.weight - a.weight)
    .map((ing) => (recipe.paintable && ing.parts !== undefined ? `${ing.parts} ${ing.pigment.name}` : `${Math.round(ing.weight * 100)}% ${ing.pigment.name}`))
    .join(' + ')
}

/** The three colors the opening looks for: a deep blue, a green and a warm cream (sRGB). */
export const SPOT_GOALS: ReadonlyArray<{ from: number; to: number; rgb: [number, number, number] }> = [
  { from: 0.42, to: 0.62, rgb: [30, 70, 120] },
  { from: 0.0, to: 0.4, rgb: [110, 170, 140] },
  { from: 0.65, to: 1.0, rgb: [235, 205, 160] },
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
