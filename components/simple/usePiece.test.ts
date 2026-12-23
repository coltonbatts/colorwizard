import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyPiece, isUnchangedCopy, recordSpot, type Piece } from '@/lib/dmc/piece/piece'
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

  describe('continuing a saved piece on another picture', () => {
    const save = (key: string, at: number, ...ids: string[]) =>
      savePiece(storage, { ...ids.reduce((piece, id) => addSpot(id)(piece), emptyPiece(key, `${key}.jpg`, 1)), updatedAt: at })
    const offered = (session: ReturnType<typeof open>) => session.getState().otherPieces.map((piece) => piece.pictureKey)

    it('offers other pieces with threads, newest first, only while this one has none', () => {
      save('old', 10, 'a')
      save('new', 20, 'b')
      save('blank', 30)
      const session = open()
      expect(offered(session)).toEqual(['new', 'old'])
      session.update(addSpot('c'))
      expect(offered(session)).toEqual([])
      session.undo()
      expect(offered(session)).toEqual(['new', 'old'])
    })

    it('offers nothing to a picture that can’t be recognized', () => {
      save('old', 10, 'a')
      const session = open(null)
      expect(offered(session)).toEqual([])
      session.continueFrom('old')
      expect(session.getState().piece?.threads).toEqual([])
    })

    it('copies the piece and leaves the one it came from unchanged', () => {
      save('old', 10, 'a', 'b')
      const before = structuredClone(stored('old'))
      const session = open()
      session.continueFrom('old')
      expect(session.getState()).toMatchObject({ piece: { pictureKey: 'A', pictureName: 'Poppies' }, saveState: 'saved', otherPieces: [] })
      expect(stored('A')).toEqual(session.getState().piece)
      expect(stored('A')?.threads[0].spots).toHaveLength(2)
      expect(spotIds(stored('A'))).not.toContain('a')
      session.update((piece) => ({ ...piece, threads: [] }))
      expect(stored('old')).toEqual(before)
    })

    it('can be taken back straight after, which leaves the saved piece and offers it again', () => {
      save('old', 10, 'a')
      const before = structuredClone(stored('old'))
      const session = open()
      session.continueFrom('old')
      expect(session.getState().canUndo && isUnchangedCopy(session.getState().piece!)).toBe(true)
      session.undo()
      expect(session.getState()).toMatchObject({ piece: { pictureKey: 'A', threads: [] }, canUndo: false })
      expect(offered(session)).toEqual(['old'])
      expect(stored('old')).toEqual(before)
    })

    it('brings the correction along only when this picture has none of its own', () => {
      const correction = { fabric: '#F2ECE7', black: null }, mine = { fabric: '#E0D8C8', black: null }
      save('plain', 10, 'a')
      savePiece(storage, { ...addSpot('b')(emptyPiece('cast', 'cast.jpg', 1)), correction, correctionOn: true })
      const session = open()
      session.continueFrom('cast')
      expect(session.getState().piece).toMatchObject({ correction, correctionOn: true })
      session.undo()
      // Switched off is a choice about this picture too.
      session.update((piece) => ({ ...piece, correction: mine, correctionOn: false }))
      for (const from of ['plain', 'cast']) {
        session.continueFrom(from)
        expect(session.getState().piece).toMatchObject({ correction: mine, correctionOn: false, threads: [{ number: '304' }] })
        session.undo()
      }
    })

    it('offers a piece that could not be saved', () => {
      const session = open()
      const working = storage.setItem.getMockImplementation()!
      storage.setItem.mockImplementation(full)
      session.update(addSpot('a'))
      session.openFor('B', 'Bull')
      expect(offered(session)).toEqual(['A'])
      storage.setItem.mockImplementation(working)
      session.continueFrom('A')
      expect(stored('B')?.threads).toHaveLength(1)
      session.openFor('A', 'Poppies')
      expect(spotIds(session.getState().piece)).toEqual(['a'])
    })

    it('never replaces threads already recorded', () => {
      save('old', 10, 'a')
      const session = open()
      session.update(addSpot('c'))
      session.continueFrom('old')
      expect(spotIds(session.getState().piece)).toEqual(['c'])
    })

    it('hears of a piece another tab saves', () => {
      const session = open()
      save('old', 10, 'a')
      session.storageChanged(PIECES_KEY)
      expect(offered(session)).toEqual(['old'])
    })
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
      const { piece } = session.getState()
      session.storageChanged(PIECES_KEY)
      // The unsaved change is still there, and can still be undone.
      const heard = session.getState()
      expect(heard.piece).toBe(piece)
      expect(heard).toMatchObject({ saveState: 'failed', canUndo: true })
      session.storageChanged('something-else')
      expect(session.getState()).toBe(heard)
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

  describe('backing up and importing', () => {
    const file = (...pieces: Piece[]) => ({ version: 1 as const, pieces })
    const made = (key: string, id: string, x = 0.1) =>
      recordSpot(emptyPiece(key, `${key}.jpg`, 1), red, { id, x, y: 0.5, hex: '#A34628', at: 10 })
    const allSpots = (session: ReturnType<typeof open>) =>
      session.getState().allPieces.pieces.map((piece) => `${piece.pictureKey}:${spotIds(piece)}`)

    it('lists what is stored before any picture opens, and what another tab saves', () => {
      savePiece(storage, made('B', 'b'))
      const session = createPieceSession(storage)
      session.refresh()
      expect(allSpots(session)).toEqual(['B:b'])
      savePiece(storage, made('C', 'c'))
      session.storageChanged(PIECES_KEY)
      expect(allSpots(session)).toEqual(['B:b', 'C:c'])
      expect(session.getState().savedPieces?.pieces).toHaveLength(2)
    })

    it('lists unsaved pieces on top of stored ones, joined with a newer stored copy', () => {
      const session = open()
      session.update(addSpot('a'))
      storage.setItem.mockImplementationOnce(full)
      session.update(addSpot('b'))
      expect(allSpots(session)).toEqual(['A:a,b'])
      expect(spotIds(session.getState().savedPieces?.pieces[0])).toEqual(['a'])
      session.openFor('B', 'Bull')
      savePiece(storage, addSpot('c')(stored('A')!))
      session.storageChanged(PIECES_KEY)
      expect(allSpots(session)).toEqual(['A:a,b,c'])
    })

    it('leaves out a picture that can’t be recognized, and keeps its piece and undo through an import', () => {
      const session = open(null)
      session.update(addSpot('a'))
      expect(allSpots(session)).toEqual([])
      expect(session.importPieces(file(made('B', 'b')))).toBe(true)
      expect(session.getState()).toMatchObject({ saveState: 'session', canUndo: true })
      expect(spotIds(session.getState().piece)).toEqual(['a'])
    })

    it('says when stored pieces can’t be read, lists only this visit’s, and refuses an import', () => {
      storage.getItem.mockReturnValue('damaged')
      const session = open()
      session.update(addSpot('a'))
      expect(session.getState().savedPieces).toBeNull()
      expect(allSpots(session)).toEqual(['A:a'])
      expect(session.importPieces(file(made('B', 'b')))).toBe(false)
      expect(storage.setItem).not.toHaveBeenCalled()
    })

    it('shows the open picture’s merged piece and clears the history', () => {
      const session = open()
      session.update(addSpot('a'))
      expect(session.importPieces(file(made('A', 'x'), made('B', 'b')))).toBe(true)
      expect(session.getState()).toMatchObject({ saveState: 'saved', canUndo: false, piece: { pictureName: 'Poppies' } })
      expect(spotIds(session.getState().piece)).toEqual(['a', 'x'])
      expect(stored('A')).toEqual(session.getState().piece)
      session.update(addSpot('b'))
      expect(spotIds(stored('A'))).toEqual(['a', 'x', 'b'])
      expect(spotIds(stored('B'))).toEqual(['b'])
    })

    it('merges with what another tab stored a moment ago', () => {
      const session = open()
      session.update(addSpot('a'))
      savePiece(storage, addSpot('t')(stored('A')!)) // no storage event reaches this tab
      savePiece(storage, made('C', 'c'))
      session.importPieces(file(made('A', 'x')))
      expect(spotIds(stored('A'))).toEqual(['a', 't', 'x'])
      expect(spotIds(stored('C'))).toEqual(['c'])
    })

    it('saves unsaved pieces with the import, open or not', () => {
      const session = open()
      const working = storage.setItem.getMockImplementation()!
      storage.setItem.mockImplementation(full)
      session.update(addSpot('a'))
      session.openFor('B', 'Bull')
      session.update(addSpot('b'))
      storage.setItem.mockImplementation(working)
      expect(session.importPieces(file(made('A', 'x')))).toBe(true)
      expect(spotIds(stored('A'))).toEqual(['a', 'x'])
      expect(spotIds(stored('B'))).toEqual(['b'])
      expect(session.getState()).toMatchObject({ saveState: 'saved', piece: { pictureKey: 'B' } })
    })

    it('changes nothing when the import can’t be written', () => {
      const session = open()
      session.update(addSpot('a'))
      storage.setItem.mockImplementation(full)
      session.update(addSpot('b'))
      const before = session.getState()
      expect(session.importPieces(file(made('A', 'x')))).toBe(false)
      expect(session.getState()).toBe(before)
      expect(spotIds(stored('A'))).toEqual(['a'])
      session.undo()
      expect(spotIds(session.getState().piece)).toEqual(['a'])
    })

    it('adds the file’s spots to a piece that must never be written, and doesn’t write that piece', () => {
      const readable = storage.getItem.getMockImplementation()!
      storage.getItem.mockReturnValue('damaged')
      const session = open()
      session.update(addSpot('a'))
      storage.getItem.mockImplementation(readable)
      expect(session.importPieces(file(made('A', 'x')))).toBe(true)
      expect(spotIds(stored('A'))).toEqual(['x'])
      expect(session.getState().saveState).toBe('unreadable')
      expect(spotIds(session.getState().piece)).toEqual(['a', 'x'])
      session.openFor('B', 'Bull')
      session.openFor('A', 'Poppies')
      expect(spotIds(session.getState().piece)).toEqual(['a', 'x'])
    })

    it('lets go of a piece emptied while storage was unreadable, so the picture can be saved again', () => {
      const readable = storage.getItem.getMockImplementation()!
      storage.getItem.mockReturnValue('damaged')
      const session = open()
      session.update(addSpot('a'))
      session.undo()
      storage.getItem.mockImplementation(readable)
      expect(session.importPieces(file(made('A', 'x')))).toBe(true)
      expect(session.getState().saveState).toBe('saved')
      session.openFor('B', 'Bull')
      session.openFor('A', 'Poppies')
      expect(session.getState().saveState).toBe('saved')
      session.update(addSpot('b'))
      expect(spotIds(stored('A'))).toEqual(['x', 'b'])
    })

    it('does not take back an earlier import after an empty one', () => {
      const session = open()
      session.importPieces(file(made('A', 'x')))
      session.update(addSpot('a'))
      const before = session.getState()
      const raw = storage.getItem(PIECES_KEY)
      expect(session.importPieces(file())).toBe(true)
      expect(session.takeBackImport()).toBe(true)
      expect(session.getState()).toBe(before)
      expect(storage.getItem(PIECES_KEY)).toBe(raw)
    })

    it('keeps a piece still on screen after storage was cleared', () => {
      const session = open()
      session.update(addSpot('a'))
      storage.setItem(PIECES_KEY, JSON.stringify(file()))
      session.storageChanged(null)
      expect(allSpots(session)).toEqual(['A:a'])
      session.importPieces(file(made('A', 'x')))
      expect(spotIds(stored('A'))).toEqual(['a', 'x'])
    })

    it('takes an import back: storage, unsaved changes, screen and undo', () => {
      const session = open()
      session.update(addSpot('a'))
      storage.setItem.mockImplementationOnce(full)
      session.update(addSpot('b'))
      const before = session.getState()
      const raw = storage.getItem(PIECES_KEY)
      session.importPieces(file(made('A', 'x'), made('B', 'b')))
      expect(session.takeBackImport()).toBe(true)
      expect(storage.getItem(PIECES_KEY)).toBe(raw)
      expect(session.getState()).toEqual(before)
      session.undo()
      expect(spotIds(session.getState().piece)).toEqual(['a'])
    })

    it('takes back an import into a browser with no pieces', () => {
      const session = open()
      session.importPieces(file(made('B', 'b')))
      expect(session.takeBackImport()).toBe(true)
      expect(loadPieces(storage).pieces).toEqual([])
    })

    it('says when an import can’t be taken back, and keeps showing what is stored', () => {
      const session = open()
      session.importPieces(file(made('A', 'x')))
      storage.setItem.mockImplementation(full)
      expect(session.takeBackImport()).toBe(false)
      expect(spotIds(session.getState().piece)).toEqual(['x'])
      expect(stored('A')).toEqual(session.getState().piece)
    })
  })
})
