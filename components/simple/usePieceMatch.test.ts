import { describe, expect, it } from 'vitest'
import type { RGB } from '@/lib/dmc/piece/brush'
import { emptyPiece, recordSpot, removeSpot } from '@/lib/dmc/piece/piece'
import type { DMCThread } from '@/lib/dmc/types'
import { chosenFor, heldFor, recalledFor, secondAnswer, type AnsweredSample, type SecondChoice } from './usePieceMatch'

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

  it('compares under the correction in use', () => {
    // The clicked color as corrected; the stored one only comes near it once corrected too.
    const corrected = '#2846A3'
    const swapRedAndBlue = ({ r, g, b }: RGB) => ({ r: b, g, b: r })
    expect(recalledFor(match, corrected, corrected, catalog)).toBeNull()
    expect(recalledFor({ ...match, correct: swapRedAndBlue }, corrected, corrected, catalog)).toMatchObject({ thread: { number: '304' } })
    expect(recalledFor({ ...match, correct: swapRedAndBlue }, HEX, HEX, catalog)).toBeNull()
  })
})

const shownThread = (number: string) => ({ number, name: `Thread ${number}`, hex: '#B11F33', deltaE00: 3, colorConfidence: 'measured' as const })

describe('secondAnswer', () => {
  const primary = shownThread('720')

  it('is the closest thread in the piece unless she chose one nearby', () => {
    expect(secondAnswer(null, shownThread('304'), primary)).toEqual({ kind: 'closest', thread: shownThread('304') })
    const recalled: SecondChoice = { kind: 'nearby', thread: shownThread('498'), spotId: 'a' }
    expect(secondAnswer(recalled, shownThread('304'), primary)).toBe(recalled)
  })

  it('is left out when it is the closest match, without falling back to another', () => {
    expect(secondAnswer(null, primary, primary)).toBeNull()
    expect(secondAnswer({ kind: 'nearby', thread: primary, spotId: 'a' }, shownThread('304'), primary)).toBeNull()
    expect(secondAnswer(null, null, primary)).toBeNull()
  })
})

describe('heldFor', () => {
  const at = { x: 0.5, y: 0.5, hex: '#A34628' }
  const piece = recordSpot(emptyPiece('key', 'Poppies', 0), shownThread('304'), { ...at, id: 'a', at: 1 })
  const nearby: SecondChoice = { kind: 'nearby', thread: shownThread('304'), spotId: 'a' }
  const last: AnsweredSample = { pictureKey: 'key', hex: '#A34628', spot: at, second: nearby, shown: shownThread('304'), used: '304' }

  it('keeps what was on screen until the next match arrives', () => {
    expect(heldFor(last, piece)).toEqual({ second: nearby, shown: shownThread('304'), used: '304' })
    const closest: SecondChoice = { kind: 'closest', thread: shownThread('304') }
    expect(heldFor({ ...last, second: closest }, piece)?.second).toBe(closest)
  })

  it('stays without a second answer if there was none, as when the closest in the piece is the closest match', () => {
    const second = secondAnswer(null, shownThread('304'), shownThread('304'))
    expect(heldFor({ ...last, second }, piece)?.second).toBeNull()
  })

  it('lets go at once when the choice is undone or removed', () => {
    const elsewhere = recordSpot(piece, shownThread('304'), { x: 0.9, y: 0.9, hex: '#A34628', id: 'b', at: 2 })
    expect(heldFor(last, removeSpot(elsewhere, 'a', 3))).toMatchObject({ second: null, used: null })
    const closest: SecondChoice = { kind: 'closest', thread: shownThread('304') }
    expect(heldFor({ ...last, second: closest }, removeSpot(piece, 'a', 3))?.second).toBeNull()
  })

  it('holds nothing for another picture', () => {
    expect(heldFor(last, { ...piece, pictureKey: 'other' })).toBeNull()
    expect(heldFor(last, null)).toBeNull()
    expect(heldFor(null, piece)).toBeNull()
  })
})
