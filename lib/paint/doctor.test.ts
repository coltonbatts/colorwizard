import { describe, it, expect } from 'vitest'
import {
  correct,
  compare,
  balance,
  simpleParts,
  halfTrial,
  recipeKey,
} from './doctor'
import { PALETTE } from '../spectral/palette'
describe('Color Doctor', () => {
  it('preserves a match', () =>
    expect(correct('#556677', '#556677', PALETTE).steps).toEqual([]))
  it('improves a warm target with available paints', () => {
    const r = correct('#DF946E', '#995454', PALETTE)
    expect(r.error).toBeLessThan(compare('#DF946E', '#995454').delta)
    expect(r.steps.length).toBeLessThanOrEqual(2)
    expect(r.steps.every((step) => PALETTE.includes(step.p))).toBe(true)
  })
  it('avoids unhelpful additions', () =>
    expect(correct('#ffffff', '#888888', [PALETTE[1]]).steps).toEqual([]))
  it('balances a gray reference', () =>
    expect(balance([90, 100, 110], [90, 100, 110])).toBe('#646464'))
})

it('simplifies without changing the dose and predicts half separately', () => {
  const steps = [
    { p: PALETTE[0], parts: 16 },
    { p: PALETTE[2], parts: 4 },
  ]
  const display = simpleParts(steps)
  expect(display.base).toBe(8)
  expect(display.steps.map((s) => s.parts)).toEqual([4, 1])
  const half = halfTrial('#995454', steps)
  expect(half.steps.map((s) => s.parts)).toEqual([8, 2])
  expect(half.predicted).not.toBe('#995454')
})
it('does not repeat an exact correction that led farther from target', () => {
  const first = correct('#df946e', '#995454', PALETTE)
  const key = recipeKey(first.steps)
  const second = correct(
    '#df946e',
    '#995454',
    PALETTE,
    new Map([[key, '#000000']]),
  )
  expect(recipeKey(second.steps)).not.toBe(key)
})
