import { describe, expect, it } from 'vitest'
import { groupPiece, pieceListText, threadsByValue } from './list'
import { emptyPiece, recordSpot, type Piece } from './piece'

const THREADS = {
  '310': { number: '310', name: 'Black', hex: '#161413', colorConfidence: 'measured' as const },
  '304': { number: '304', name: 'Christmas Red Medium', hex: '#B11F33', colorConfidence: 'measured' as const },
  White: { number: 'White', name: 'White', hex: '#F7F6F4', colorConfidence: 'measured' as const },
}

function pieceOf(...spots: [keyof typeof THREADS, string?][]): Piece {
  return spots.reduce(
    (piece, [number, label], index) => recordSpot(piece, THREADS[number], { id: `s${index}`, x: 0.5, y: 0.5, hex: '#A34628', label, at: index }),
    emptyPiece('A', 'Poppies.jpg', 0),
  )
}

const layout = (piece: Piece, order: 'value' | 'label') =>
  groupPiece(piece, order).map(({ label, rows }) => [label, rows.map(({ thread, spots }) => [thread.number, spots.map((spot) => spot.id)])])

describe('threadsByValue', () => {
  it('goes from light to dark', () => {
    expect(threadsByValue(pieceOf(['310'], ['304'], ['White'])).map((thread) => thread.number)).toEqual(['White', '304', '310'])
  })
})

describe('groupPiece', () => {
  it('keeps every spot together in value order', () => {
    expect(layout(pieceOf(['310'], ['304', 'hair'], ['White'], ['304']), 'value')).toEqual([
      [null, [['White', ['s2']], ['304', ['s1', 's3']], ['310', ['s0']]]],
    ])
  })

  it('puts a thread under each of its labels, light to dark, with unlabeled spots last', () => {
    expect(layout(pieceOf(['310'], ['304', 'hair'], ['304', 'shoulder'], ['304'], ['310', 'Hair']), 'label')).toEqual([
      ['Hair', [['304', ['s1']], ['310', ['s4']]]],
      ['shoulder', [['304', ['s2']]]],
      [null, [['304', ['s3']], ['310', ['s0']]]],
    ])
  })

  it('has no group for spots it does not have', () => {
    expect(groupPiece(pieceOf(['304', 'hair']), 'label').map((group) => group.label)).toEqual(['hair'])
    expect(groupPiece(pieceOf(), 'value')).toEqual([])
    expect(groupPiece(pieceOf(), 'label')).toEqual([])
  })
})

describe('pieceListText', () => {
  it('lists the threads light to dark under the picture’s name, with each label once', () => {
    expect(pieceListText(pieceOf(['310'], ['304', 'hair'], ['304', 'Hair'], ['304', 'shoulder'], ['White']))).toBe(
      'Poppies.jpg\nDMC White — White\nDMC 304 — Christmas Red Medium (hair, shoulder)\nDMC 310 — Black',
    )
  })
})
