import { describe, expect, it } from 'vitest'
import { chosenFor } from './usePieceMatch'

describe('chosenFor', () => {
  const thread = { number: '304', name: 'Red', hex: '#B11F33', deltaE00: 3, colorConfidence: 'measured' as const }
  const sample = {}
  const chosen = { sample, hex: '#A34628', thread, pushed: false }

  it('keeps the thread she is trying while the sample is the same', () => {
    expect(chosenFor(chosen, sample, '#A34628')).toBe(chosen)
  })

  it('starts over when the same color is opened again', () => {
    expect(chosenFor(chosen, {}, '#A34628')).toBeNull()
  })

  it('starts over when a correction changes the color', () => {
    expect(chosenFor(chosen, sample, '#A34629')).toBeNull()
  })

  it('has nothing to keep before a color or a choice', () => {
    expect(chosenFor(null, sample, '#A34628')).toBeNull()
    expect(chosenFor(chosen, null, null)).toBeNull()
  })
})
