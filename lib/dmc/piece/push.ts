/** Pushing from one thread to the next catalog thread in a direction. OKLCH, pure and React-free. */

import type { DMCThread } from '../types'

export type PushDirection = 'lighter' | 'darker' | 'brighter' | 'grayer' | 'warmer' | 'cooler'

export const PUSH_DIRECTIONS: readonly PushDirection[] = ['lighter', 'darker', 'brighter', 'grayer', 'warmer', 'cooler']

/** Less movement than this is hard to see. */
const MIN_MOVE = 0.015
/** Below this chroma a hue means little. */
const MIN_CHROMA = 0.02
const MAX_TURN = radians(40)
/** This near the hue it would turn toward, a thread is already as warm or cool as it gets. */
const AT_HUE = radians(5)
/** Toward orange and toward blue, the same hues as "Leans warmer" and "Leans cooler" in the color profile. */
const TARGET_HUE = { warmer: radians(55), cooler: radians(250) }

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180
}

/** The signed angle from one hue to another, the short way round. */
function turn(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from))
}

function lch({ oklab }: DMCThread) {
  return { L: oklab.L, C: Math.hypot(oklab.a, oklab.b), h: Math.atan2(oklab.b, oklab.a) }
}

/**
 * The catalog thread that moves the asked way with the least movement and drift, or null when none
 * moves far enough without drifting further than it moves.
 */
export function pushThread(from: DMCThread, direction: PushDirection, threads: readonly DMCThread[]): DMCThread | null {
  const start = lch(from)
  const byHue = direction === 'warmer' || direction === 'cooler'
  const toTarget = byHue ? turn(start.h, TARGET_HUE[direction]) : 0
  if (byHue && (start.C < MIN_CHROMA || Math.abs(toTarget) <= AT_HUE)) return null

  let best: DMCThread | null = null
  let bestCost = Infinity
  for (const thread of threads) {
    if (thread.id === from.id) continue
    const end = lch(thread)
    if (byHue && end.C < MIN_CHROMA) continue
    const dh = turn(start.h, end.h)
    if (start.C >= MIN_CHROMA && end.C >= MIN_CHROMA && Math.abs(dh) > MAX_TURN) continue

    const dL = end.L - start.L
    const dC = end.C - start.C
    // Turning past the target is only worth it while it still ends up nearer.
    if (byHue && Math.abs(turn(end.h, TARGET_HUE[direction])) >= Math.abs(toTarget)) continue
    // The hue difference as a distance, so it adds up with the other two.
    const dH = 2 * Math.sqrt(start.C * end.C) * Math.sin(dh / 2)
    const move = {
      lighter: dL,
      darker: -dL,
      brighter: dC,
      grayer: -dC,
      warmer: dH * Math.sign(toTarget),
      cooler: dH * Math.sign(toTarget),
    }[direction]
    if (move < MIN_MOVE) continue
    const drift = Math.sqrt(Math.max(0, dL * dL + dC * dC + dH * dH - move * move))
    if (drift > move) continue
    const cost = move + 2 * drift
    if (cost < bestCost) {
      best = thread
      bestCost = cost
    }
  }
  return best
}
