import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { DMCThread } from '../types'
import { PUSH_DIRECTIONS, pushThread } from './push'

const ALL: DMCThread[] = JSON.parse(readFileSync(path.join(process.cwd(), 'public/data/dmc-floss.json'), 'utf8'))
const by = (number: string) => ALL.find((thread) => thread.number === number)!

const chroma = ({ oklab }: DMCThread) => Math.hypot(oklab.a, oklab.b)
/** Signed angle from one thread's hue to another's, or to a hue in degrees, the short way round. */
const turn = (from: DMCThread, to: DMCThread | number) => {
  const hue = ({ oklab }: DMCThread) => (Math.atan2(oklab.b, oklab.a) * 180) / Math.PI
  return ((((typeof to === 'number' ? to : hue(to)) - hue(from)) % 360) + 540) % 360 - 180
}

describe('pushThread', () => {
  it.each([
    ['720', 'darker', '347'], ['720', 'grayer', '919'], ['720', 'cooler', '22'],
    ['347', 'cooler', '600'], ['310', 'lighter', '3799'], ['828', 'cooler', '519'],
  ] as const)('%s %s gives %s', (from, direction, to) => {
    expect(pushThread(by(from), direction, ALL)?.number).toBe(to)
  })

  it('has no warmer or cooler for near-neutrals', () => {
    for (const number of ['310', '927']) {
      expect(pushThread(by(number), 'warmer', ALL)).toBeNull()
      expect(pushThread(by(number), 'cooler', ALL)).toBeNull()
    }
  })

  it('moves the asked way, never to itself, within 40 degrees', () => {
    for (const from of ALL) {
      const moved: Record<(typeof PUSH_DIRECTIONS)[number], (to: DMCThread) => number> = {
        lighter: (to) => to.oklab.L - from.oklab.L,
        darker: (to) => from.oklab.L - to.oklab.L,
        brighter: (to) => chroma(to) - chroma(from),
        grayer: (to) => chroma(from) - chroma(to),
        warmer: (to) => turn(from, to) * Math.sign(turn(from, 55)),
        cooler: (to) => turn(from, to) * Math.sign(turn(from, 250)),
      }
      for (const direction of PUSH_DIRECTIONS) {
        const to = pushThread(from, direction, ALL)
        if (!to) continue
        const step = `${from.number} ${direction} ${to.number}`
        expect(to.number, step).not.toBe(from.number)
        expect(moved[direction](to), step).toBeGreaterThan(0)
        if (direction === 'warmer' || direction === 'cooler') {
          const target = direction === 'warmer' ? 55 : 250
          expect(Math.abs(turn(to, target)), step).toBeLessThan(Math.abs(turn(from, target)))
        }
        if (chroma(from) >= 0.02 && chroma(to) >= 0.02) expect(Math.abs(turn(from, to)), step).toBeLessThanOrEqual(40)
      }
    }
  })

  it('has nowhere to go when no other thread is that way', () => {
    expect(pushThread(by('720'), 'darker', [by('720')])).toBeNull()
  })
})
