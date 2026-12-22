import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyPiece, recordSpot, type Piece } from '@/lib/dmc/piece/piece'
import { loadPieces, PIECES_KEY, savePiece } from '@/lib/dmc/piece/storage'
import { createPieceSession, persistPiece } from './usePiece'

const red = { number: '304', name: 'Christmas Red Medium', hex: '#B11F33', colorConfidence: 'measured' as const }
const addSpot = (id: string) => (piece: Piece) => recordSpot(piece, red, { id, x: 0.5, y: 0.5, hex: '#A34628', at: 10 })
const spotIds = (piece: Piece | null | undefined) => piece?.threads.flatMap((thread) => thread.spots.map((spot) => spot.id))

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => void data.set(key, value)),
  }
}

let storage: ReturnType<typeof memoryStorage>
beforeEach(() => { storage = memoryStorage() })
const full = () => { throw new Error('QuotaExceededError') }
const stored = (key: string) => loadPieces(storage).pieces.find((piece) => piece.pictureKey === key)

describe('persistPiece', () => {
  it('reports a failed write and leaves the piece alone', () => {
    const piece = addSpot('a')(emptyPiece('A', 'Poppies', 1))
    const before = structuredClone(piece)
    storage.setItem.mockImplementation(full)
    expect(persistPiece(storage, piece)).toBe('failed')
    expect(piece).toEqual(before)
  })

  it('reports a successful write', () => {
    expect(persistPiece(storage, emptyPiece('A', 'Poppies', 1))).toBe('saved')
    expect(stored('A')?.pictureName).toBe('Poppies')
  })
})

describe('the open piece', () => {
  const open = (key: string | null = 'A') => {
    const session = createPieceSession(storage)
    session.openFor(key, 'Poppies')
    return session
  }

  it('writes nothing until the first change, then brings the piece back', () => {
    const session = open()
    expect(session.getState()).toMatchObject({ piece: { pictureKey: 'A', threads: [] }, saveState: 'saved', canUndo: false })
    session.update((piece) => piece)
    expect(storage.setItem).not.toHaveBeenCalled()
    session.update(addSpot('a'))
    expect(spotIds(open().getState().piece)).toEqual(['a'])
  })

  it('builds a second quick change on the first', () => {
    const session = open()
    session.update(addSpot('a'))
    session.update(addSpot('b'))
    expect(spotIds(session.getState().piece)).toEqual(['a', 'b'])
    expect(spotIds(stored('A'))).toEqual(['a', 'b'])
  })

  it('undoes one change at a time and saves each result', () => {
    const session = open()
    session.update(addSpot('a'))
    session.update(addSpot('b'))
    session.undo()
    expect(spotIds(stored('A'))).toEqual(['a'])
    expect(session.getState().canUndo).toBe(true)
    session.undo()
    session.undo()
    expect(spotIds(stored('A'))).toEqual([])
    expect(session.getState().canUndo).toBe(false)
  })

  it('forgets the history when another picture opens', () => {
    const session = open()
    session.update(addSpot('a'))
    session.openFor('B', 'Bull')
    expect(session.getState()).toMatchObject({ piece: { pictureKey: 'B', threads: [] }, canUndo: false })
    session.undo()
    expect(spotIds(stored('A'))).toEqual(['a'])
  })

  it('keeps a picture without a key for this visit only', () => {
    const session = open(null)
    session.update(addSpot('a'))
    expect(session.getState()).toMatchObject({ saveState: 'session', canUndo: true })
    expect(spotIds(session.getState().piece)).toEqual(['a'])
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('keeps a change that could not be written, and saves it with the next one that can', () => {
    const session = open()
    storage.setItem.mockImplementationOnce(full)
    session.update(addSpot('a'))
    expect(session.getState().saveState).toBe('failed')
    expect(spotIds(session.getState().piece)).toEqual(['a'])
    session.update(addSpot('b'))
    expect(session.getState().saveState).toBe('saved')
    expect(spotIds(stored('A'))).toEqual(['a', 'b'])
  })

  it('never writes over saved pieces it cannot read', () => {
    storage.getItem.mockReturnValue('{"version":2}')
    const session = open()
    session.update(addSpot('a'))
    expect(session.getState().saveState).toBe('unreadable')
    expect(spotIds(session.getState().piece)).toEqual(['a'])
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('reports data found unreadable while writing as unreadable, and keeps the change', () => {
    const session = open()
    session.update(addSpot('a'))
    storage.getItem.mockReturnValue('damaged')
    storage.setItem.mockClear()
    session.update(addSpot('b'))
    expect(session.getState().saveState).toBe('unreadable')
    expect(spotIds(session.getState().piece)).toEqual(['a', 'b'])
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  describe('leaving a picture whose piece is not saved', () => {
    it('keeps the change for when it opens again, and saves it once storage works', () => {
      const session = open()
      session.update(addSpot('a'))
      const working = storage.setItem.getMockImplementation()!
      storage.setItem.mockImplementation(full)
      session.update(addSpot('b'))
      session.openFor('B', 'Bull')
      expect(session.getState()).toMatchObject({ piece: { pictureKey: 'B', threads: [] }, saveState: 'saved' })

      session.openFor('A', 'Poppies')
      expect(session.getState()).toMatchObject({ saveState: 'failed', canUndo: false })
      expect(spotIds(session.getState().piece)).toEqual(['a', 'b'])

      storage.setItem.mockImplementation(working)
      session.openFor('B', 'Bull')
      session.openFor('A', 'Poppies')
      expect(session.getState().saveState).toBe('saved')
      expect(spotIds(stored('A'))).toEqual(['a', 'b'])

      // Nothing is held back any more: what is stored is what opens.
      savePiece(storage, emptyPiece('A', 'Poppies', 1))
      session.openFor('A', 'Poppies')
      expect(spotIds(session.getState().piece)).toEqual([])
    })

    it('joins the kept change with a newer copy from another tab', () => {
      const session = open()
      session.update(addSpot('a'))
      storage.setItem.mockImplementationOnce(full)
      session.update(addSpot('b'))
      session.openFor('B', 'Bull')
      savePiece(storage, addSpot('c')(stored('A')!))
      session.openFor('A', 'Poppies')
      expect(session.getState().saveState).toBe('saved')
      expect(spotIds(stored('A'))).toEqual(['a', 'b', 'c'])
    })

    it('keeps a change made while storage was unreadable, and never writes it', () => {
      const readable = storage.getItem.getMockImplementation()!
      storage.getItem.mockReturnValue('damaged')
      const session = open()
      session.update(addSpot('a'))
      session.openFor('B', 'Bull')
      session.openFor('A', 'Poppies')
      expect(session.getState().saveState).toBe('unreadable')
      expect(spotIds(session.getState().piece)).toEqual(['a'])

      storage.getItem.mockImplementation(readable)
      session.openFor('B', 'Bull')
      expect(session.getState().saveState).toBe('saved')
      session.openFor('A', 'Poppies')
      session.update(addSpot('b'))
      expect(session.getState().saveState).toBe('unreadable')
      expect(spotIds(session.getState().piece)).toEqual(['a', 'b'])
      expect(storage.setItem).not.toHaveBeenCalled()
    })
  })

  describe('when another tab writes', () => {
    it('reloads the same picture’s piece and clears the history', () => {
      const session = open()
      session.update(addSpot('a'))
      savePiece(storage, addSpot('b')(stored('A')!))
      const seen = vi.fn()
      session.subscribe(seen)
      session.storageChanged(PIECES_KEY)
      expect(seen).toHaveBeenCalledOnce()
      expect(spotIds(session.getState().piece)).toEqual(['a', 'b'])
      expect(session.getState().canUndo).toBe(false)
      session.update(addSpot('c'))
      expect(spotIds(stored('A'))).toEqual(['a', 'b', 'c'])
    })

    it('joins a newer copy it was never told about instead of writing over it', () => {
      const session = open()
      session.update(addSpot('a'))
      savePiece(storage, addSpot('b')(stored('A')!)) // no storage event reaches this tab
      session.update(addSpot('c'))
      expect(spotIds(stored('A'))).toEqual(['a', 'c', 'b'])
      expect(session.getState().piece).toEqual(stored('A'))
      expect(session.getState().canUndo).toBe(false)
    })

    it('joins its own unsaved change with the other tab’s', () => {
      const session = open()
      session.update(addSpot('a'))
      storage.setItem.mockImplementationOnce(full)
      session.update(addSpot('b'))
      savePiece(storage, addSpot('c')(stored('A')!))
      session.storageChanged(PIECES_KEY)
      expect(session.getState().saveState).toBe('saved')
      expect(spotIds(stored('A'))).toEqual(['a', 'b', 'c'])
    })

    it('ignores another picture’s piece and other keys', () => {
      const session = open()
      session.update(addSpot('a'))
      storage.setItem.mockImplementationOnce(full)
      session.update(addSpot('b'))
      savePiece(storage, addSpot('z')(emptyPiece('B', 'Bull', 1)))
      const before = session.getState()
      session.storageChanged(PIECES_KEY)
      session.storageChanged('something-else')
      // The unsaved change is still there, and can still be undone.
      expect(session.getState()).toBe(before)
      expect(before).toMatchObject({ saveState: 'failed', canUndo: true })
    })

    it('keeps what is on screen when the data becomes unreadable', () => {
      const session = open()
      session.update(addSpot('a'))
      storage.getItem.mockReturnValue('damaged')
      storage.setItem.mockClear()
      session.storageChanged(PIECES_KEY)
      expect(session.getState().saveState).toBe('unreadable')
      session.update(addSpot('b'))
      expect(spotIds(session.getState().piece)).toEqual(['a', 'b'])
      expect(storage.setItem).not.toHaveBeenCalled()
    })
  })
})
