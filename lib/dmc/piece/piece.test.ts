import { describe, expect, it } from 'vitest'
import { emptyPiece, MAX_LABEL, pieceLabels, recordChoice, recordSpot, relabelSpot, removeSpot, removeThread, type PieceSpot } from './piece'

const red = { number: '304', name: 'Christmas Red Medium', hex: '#B11F33', colorConfidence: 'measured' as const }
const copper = { number: '720', name: 'Orange Spice Dark', hex: '#E55C1F', colorConfidence: 'approximate' as const }
const spot = (id: string, over: Partial<PieceSpot> = {}): PieceSpot => ({ id, x: 0.5, y: 0.5, hex: '#A34628', at: 10, ...over })
const start = () => emptyPiece('key', 'Poppies', 1)

describe('the piece record', () => {
  it('starts empty', () => {
    expect(start()).toEqual({
      pictureKey: 'key', pictureName: 'Poppies', correction: null, correctionOn: false,
      threads: [], createdAt: 1, updatedAt: 1,
    })
  })

  it('adds a spot to a thread already in the piece', () => {
    const before = recordSpot(start(), red, spot('a'))
    const piece = recordSpot(before, red, spot('b', { at: 20 }))
    expect(piece.threads).toHaveLength(1)
    expect(piece.threads[0].spots.map(s => s.id)).toEqual(['a', 'b'])
    expect(piece.updatedAt).toBe(20)
    expect(before.threads[0].spots).toHaveLength(1)
  })

  it('keeps the same picture color under two threads', () => {
    const piece = recordSpot(recordSpot(start(), red, spot('a')), copper, spot('b'))
    expect(piece.threads.map(t => [t.number, t.spots.length, t.spots[0].hex])).toEqual([
      ['304', 1, '#A34628'],
      ['720', 1, '#A34628'],
    ])
  })

  it('stores only what a piece needs from the thread it is given', () => {
    const match = { ...red, id: 'dmc:304', deltaE00: 1.2, oklab: { L: 0.5, a: 0.1, b: 0.1 } }
    const { spots, ...thread } = recordSpot(start(), match, spot('a')).threads[0]
    expect(thread).toEqual(red)
    expect(spots).toHaveLength(1)
  })

  it('drops a thread when its last spot is removed', () => {
    const two = recordSpot(recordSpot(recordSpot(start(), red, spot('a')), red, spot('b')), copper, spot('c'))
    const one = removeSpot(two, 'a', 30)
    expect(one.threads.map(t => t.number)).toEqual(['304', '720'])
    expect(one.updatedAt).toBe(30)
    expect(removeSpot(one, 'b', 40).threads.map(t => t.number)).toEqual(['720'])
    expect(two.threads[0].spots).toHaveLength(2)
  })

  it('removes a whole thread', () => {
    const piece = recordSpot(recordSpot(start(), red, spot('a')), copper, spot('b'))
    const next = removeThread(piece, '304', 30)
    expect(next.threads.map(t => t.number)).toEqual(['720'])
    expect(next.updatedAt).toBe(30)
    expect(piece.threads).toHaveLength(2)
  })

  it('leaves the piece alone when there is nothing to edit', () => {
    const piece = recordSpot(start(), red, spot('a'))
    expect(removeSpot(piece, 'zz', 30)).toBe(piece)
    expect(removeThread(piece, '999', 30)).toBe(piece)
    expect(relabelSpot(piece, 'zz', 'Hair', 30)).toBe(piece)
  })

  it('trims labels, caps them at 40 and lists each once ignoring case', () => {
    let piece = recordSpot(start(), red, spot('a', { label: ' Hair ' }))
    piece = recordSpot(piece, copper, spot('b', { label: 'hair' }))
    expect(pieceLabels(piece)).toEqual(['Hair'])

    piece = relabelSpot(piece, 'b', ` ${'x'.repeat(MAX_LABEL + 5)} `, 30)
    expect(piece.threads[1].spots[0].label).toBe('x'.repeat(40))
    expect(piece.updatedAt).toBe(30)

    piece = relabelSpot(piece, 'a', '   ', 40)
    expect(piece.threads[0].spots[0]).not.toHaveProperty('label')
    expect(recordSpot(start(), red, spot('c', { label: '  ' })).threads[0].spots[0]).not.toHaveProperty('label')
  })
})

describe('recordChoice', () => {
  const chosen = () => recordChoice(start(), red, spot('a', { label: 'Hair' }))

  it('does not record one choice twice', () => {
    const piece = chosen()
    expect(recordChoice(piece, red, spot('b', { at: 20 }))).toBe(piece)
    expect(recordChoice(piece, red, spot('b', { at: 20, label: ' Hair ' }))).toBe(piece)
  })

  it('takes a newly typed label for a choice already recorded', () => {
    const piece = recordChoice(chosen(), red, spot('b', { at: 20, label: 'Flowers' }))
    expect(piece.threads[0].spots).toEqual([spot('a', { label: 'Flowers' })])
    expect(piece.updatedAt).toBe(20)
  })

  it('adds a choice that differs in thread, place or picture color', () => {
    expect(recordChoice(chosen(), copper, spot('b')).threads.map(t => t.number)).toEqual(['304', '720'])
    expect(recordChoice(chosen(), red, spot('b', { x: 0.51 })).threads[0].spots).toHaveLength(2)
    expect(recordChoice(chosen(), red, spot('b', { hex: '#A34629' })).threads[0].spots).toHaveLength(2)
  })
})
