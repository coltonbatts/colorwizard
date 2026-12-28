import { describe, expect, it } from 'vitest'
import { coverage, dominant, recalled } from './living'
import { PALETTE } from '../spectral/palette'
const [white, black] = PALETTE
const trial = {
  id: '1',
  base: '#555555',
  target: '#dddddd',
  predicted: '#aaaaaa',
  actual: '#bbbbbb',
  note: '',
  steps: [{ p: white, parts: 8 }],
}
describe('Living Palette', () => {
  it('recalls only a matching base and tube strength', () => {
    expect(recalled([trial], trial.target, trial.base, [white])).toBe(trial)
    expect(recalled([trial], trial.target, trial.base, [black])).toBeUndefined()
    expect(recalled([trial], trial.target, '#575757', [white])).toBeUndefined()
    expect(
      recalled([trial], trial.target, trial.base, [
        { ...white, tintingStrength: 2 },
      ]),
    ).toBeUndefined()
  })
  it('does not reuse an older result when a repeat was worse', () => {
    expect(
      recalled(
        [{ ...trial, actual: '#000000' }, trial],
        trial.target,
        trial.base,
        [white],
      ),
    ).toBeUndefined()
  })
  it('finds the missing tube without recommending an active tube', () => {
    const result = coverage([white.hex, black.hex], [black], PALETTE)
    expect(result.extra?.p.id).toBe(white.id)
    expect(result.matches[1].error).toBe(0)
  })
  it('counts opaque samples by frequency', () => {
    expect(
      dominant(
        new Uint8ClampedArray([
          255, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 255, 0, 0,
        ]),
      ),
    ).toEqual(['#000000', '#ff0000'])
  })
})
