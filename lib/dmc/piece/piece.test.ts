import { describe, expect, it } from 'vitest'
import { emptyPiece, hasChoice, isLastChoice, isLastRemoval, isUnchangedCopy, MAX_LABEL, pieceLabels, recordChoice, recordSpot, relabelSpot, removeSpot, removeThread, type Piece, type PieceSpot, type RecordedChoice } from './piece'
import { copyPiece } from './storage'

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

describe('isLastChoice', () => {
  /** Presses "Use in this piece" the way SimpleApp does, remembering only a press that changed the piece. */
  const press = (state: { piece: Piece; last: RecordedChoice | null }, thread: typeof red | typeof copper, over: Partial<PieceSpot>) => {
    const chosen = spot(`s${over.at}`, over)
    const piece = recordChoice(state.piece, thread, chosen)
    return { piece, last: piece === state.piece ? state.last : { number: thread.number, spot: chosen, at: chosen.at } }
  }
  const undoable = ({ piece, last }: ReturnType<typeof press>, number: string, over: Partial<PieceSpot> = {}) =>
    isLastChoice(piece, last, number, spot('any', over))

  it('names only the choice the last change recorded', () => {
    let state = press({ piece: start(), last: null }, copper, { at: 10 })
    expect(undoable(state, '720')).toBe(true)
    state = press(state, red, { at: 20 })
    expect(undoable(state, '304')).toBe(true)
    // Pressing 720 again changes nothing, so an undo would take 304 away.
    state = press(state, copper, { at: 30 })
    expect(undoable(state, '720')).toBe(false)
    expect(undoable(state, '304')).toBe(true)
  })

  it('keeps a choice pressed twice in a row', () => {
    const once = press({ piece: start(), last: null }, red, { at: 10 })
    expect(undoable(press(once, red, { at: 20 }), '304')).toBe(true)
  })

  it('tells the same thread at two places or for two colors apart', () => {
    let state = press({ piece: start(), last: null }, red, { at: 10 })
    state = press(state, red, { at: 20, x: 0.7 })
    expect(undoable(state, '304')).toBe(false)
    expect(undoable(state, '304', { x: 0.7 })).toBe(true)
    expect(undoable(state, '304', { x: 0.7, hex: '#000000' })).toBe(false)
  })

  it('is over once anything else changes the piece', () => {
    const state = press({ piece: start(), last: null }, red, { at: 10 })
    expect(undoable({ ...state, piece: { ...state.piece, updatedAt: 20 } }, '304')).toBe(false)
    expect(isLastChoice(state.piece, null, '304', spot('any'))).toBe(false)
  })
})

describe('hasChoice', () => {
  it('is true only while the thread has a spot at that place', () => {
    const at = { x: 0.2, y: 0.3, hex: '#A34628' }
    const thread = { number: '304', name: 'Red', hex: '#B11F33', colorConfidence: 'measured' as const }
    const piece = recordChoice(emptyPiece('A', 'Poppies', 0), thread, { ...at, id: 'only', at: 5 })
    expect(hasChoice(piece, '304', at)).toBe(true)
    expect(hasChoice(piece, '310', at)).toBe(false)
    expect(hasChoice(piece, '304', { ...at, x: 0.21 })).toBe(false)
    expect(hasChoice(removeSpot(piece, 'only', 6), '304', at)).toBe(false)
  })
})

describe('isLastRemoval', () => {
  it('holds until the piece changes again', () => {
    const piece = recordSpot(recordSpot(start(), red, spot('a')), copper, spot('b'))
    const removed = removeSpot(piece, 'a', 20)
    expect(isLastRemoval(removed, { at: 20 })).toBe(true)
    expect(isLastRemoval(removed, null)).toBe(false)
    expect(isLastRemoval(relabelSpot(removed, 'b', 'hair', 30), { at: 20 })).toBe(false)
    expect(isLastRemoval(piece, { at: 20 })).toBe(false)
  })
})

describe('isUnchangedCopy', () => {
  it('holds for a copy until it changes, and never for a piece begun on its own picture', () => {
    const piece = recordSpot(start(), red, spot('a'))
    const copy = copyPiece(piece, 'B', 'Copy.png', 50, () => 'new')
    expect(isUnchangedCopy(copy)).toBe(true)
    expect(isUnchangedCopy(recordSpot(copy, copper, { ...spot('b'), at: 60 }))).toBe(false)
    expect(isUnchangedCopy(piece)).toBe(false)
    expect(isUnchangedCopy(start())).toBe(false)
  })
})
