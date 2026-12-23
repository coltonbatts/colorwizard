import { describe, expect, it } from 'vitest'
import { emptyPiece, recordSpot } from '@/lib/dmc/piece/piece'
import type { DMCThread } from '@/lib/dmc/types'
import { chosenFor, recalledFor } from './usePieceMatch'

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

describe('recalledFor', () => {
  const HEX = '#A34628'
  const catalog = [{ number: '304', name: 'Red Medium', hex: '#B11F33', rgb: { r: 0xb1, g: 0x1f, b: 0x33 }, colorConfidence: 'measured' }] as DMCThread[]
  const piece = recordSpot(emptyPiece('key', 'Poppies', 0), { number: '304', name: 'Red Medium', hex: '#B11F33', colorConfidence: 'measured' }, { id: 'a', x: 0.5, y: 0.5, hex: HEX, label: 'hair flowers', at: 1 })
  const match = { piece, spot: { x: 0.52, y: 0.5, hex: HEX }, size: { width: 1000, height: 1000 }, correct: <T,>(rgb: T) => rgb }

  it('offers the thread with its label, measured against the clicked color', () => {
    const recalled = recalledFor(match, HEX, HEX, catalog)
    expect(recalled).toMatchObject({ thread: { number: '304' }, label: 'hair flowers' })
    expect(recalled!.thread.deltaE00).toBeGreaterThan(5)
  })

  it('waits for the match for this color, so an earlier spot’s choice never stands beside it', () => {
    expect(recalledFor(match, HEX, '#112233', catalog)).toBeNull()
  })

  it('needs a clicked spot', () => {
    expect(recalledFor({ ...match, spot: null }, HEX, HEX, catalog)).toBeNull()
  })

  it('lets go as soon as the choice leaves the piece', () => {
    expect(recalledFor({ ...match, piece: emptyPiece('key', 'Poppies', 0) }, HEX, HEX, catalog)).toBeNull()
    expect(recalledFor({ ...match, piece: null }, HEX, HEX, catalog)).toBeNull()
  })
})
