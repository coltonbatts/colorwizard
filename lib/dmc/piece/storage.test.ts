import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyPiece, recordSpot, relabelSpot, removeSpot, type Piece } from './piece'
import { copyPiece, emptyPieceStore, joinPieces, loadPieces, mergePieces, parsePieces, PIECES_KEY, savePiece, storePieces, type PieceStore } from './storage'

const red = { number: '304', name: 'Christmas Red Medium', hex: '#B11F33', colorConfidence: 'measured' as const }

const piece = (pictureKey: string): Piece => ({
  ...recordSpot(emptyPiece(pictureKey, `Picture ${pictureKey}`, 1), red, { id: `${pictureKey}-1`, x: 0, y: 1, hex: '#A34628', label: 'Hair', at: 2 }),
  correction: { fabric: '#F0E8D8', black: null },
  correctionOn: true,
})

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => void data.set(key, value)),
  }
}

/** A stored store with one good piece, with the value at `path` replaced; undefined removes it. */
function damaged(path: string, value: unknown): string {
  const store = { version: 1, pieces: [piece('A')] }
  const keys = path.split('.')
  const last = keys.pop() as string
  let target = store as unknown as Record<string, unknown>
  for (const key of keys) target = target[key] as Record<string, unknown>
  target[last] = value
  return JSON.stringify(store)
}

describe('piece storage', () => {
  let storage: ReturnType<typeof memoryStorage>
  beforeEach(() => { storage = memoryStorage() })

  it('round-trips a piece', () => {
    savePiece(storage, piece('A'))
    expect(loadPieces(storage)).toEqual({ version: 1, pieces: [piece('A')] })
    storePieces(storage, emptyPieceStore())
    expect(loadPieces(storage).pieces).toEqual([])
    expect(storage.setItem).toHaveBeenLastCalledWith(PIECES_KEY, expect.any(String))
  })

  it('round-trips a black tap, an unlabeled spot and a piece with no correction', () => {
    const black = { ...piece('A'), correction: { fabric: '#F0E8D8', black: '#161B13' } }
    const plain = {
      ...recordSpot(emptyPiece('B', 'Picture B', 1), red, { id: 'b-1', x: 0.25, y: 0.75, hex: '#A34628', at: 2 }),
      correction: null,
    }
    savePiece(storage, black)
    savePiece(storage, plain)
    expect(loadPieces(storage).pieces).toEqual([black, plain])
    expect(loadPieces(storage).pieces[1].threads[0].spots[0]).not.toHaveProperty('label')
  })

  it('lets a failed write reach the caller', () => {
    storage.setItem.mockImplementation(() => { throw new Error('QuotaExceededError') })
    expect(() => savePiece(storage, piece('A'))).toThrow('QuotaExceededError')
    expect(() => storePieces(storage, emptyPieceStore())).toThrow('QuotaExceededError')
  })

  it('parses the same stored text once, and any other text again', () => {
    storePieces(storage, { version: 1, pieces: [piece('A')] })
    const parse = vi.spyOn(JSON, 'parse')
    const first = loadPieces(storage)
    expect(loadPieces(storage)).toBe(first)
    expect(parse).not.toHaveBeenCalled()
    parse.mockRestore()

    const changed = { ...piece('A'), updatedAt: 9 }
    storage.setItem(PIECES_KEY, JSON.stringify({ version: 1, pieces: [changed] })) // another tab
    expect(loadPieces(storage).pieces).toEqual([changed])
    storage.setItem(PIECES_KEY, 'damaged')
    expect(() => loadPieces(storage)).toThrow()
    expect(() => loadPieces(storage)).toThrow()
  })

  it('goes on reading what is stored after a write fails', () => {
    storePieces(storage, { version: 1, pieces: [piece('A')] })
    storage.setItem.mockImplementationOnce(() => { throw new Error('QuotaExceededError') })
    expect(() => storePieces(storage, { version: 1, pieces: [piece('B')] })).toThrow()
    expect(loadPieces(storage).pieces).toEqual([piece('A')])
  })

  it('returns an empty store when nothing is saved', () => {
    expect(loadPieces(storage)).toEqual({ version: 1, pieces: [] })
  })

  const first = 'pieces.0'
  const thread = `${first}.threads.0`
  const spot = `${thread}.spots.0`
  const goodThread = piece('A').threads[0]
  const goodSpot = goodThread.spots[0]
  const rejects = (cases: [string, unknown][]) => {
    for (const [path, value] of cases) {
      expect(() => parsePieces(damaged(path, value)), `${path} = ${JSON.stringify(value)}`).toThrow()
    }
  }

  it('throws on a wrong version, bad hex, a position outside 0..1, a duplicate picture key or a duplicate spot id', () => {
    rejects([
      ['version', 2],
      [`${spot}.hex`, '#12345'],
      [`${spot}.x`, 1.01],
      [`${spot}.y`, -0.01],
      ['pieces.1', piece('A')],
      [`${thread}.spots.1`, goodSpot],
      // The same spot id under a second thread.
      [`${first}.threads.1`, { ...goodThread, number: '720' }],
    ])
  })

  it('throws on any other damaged field', () => {
    rejects([
      ['pieces', {}],
      [first, null],
      [`${first}.pictureKey`, ''],
      [`${first}.pictureName`, 3],
      [`${first}.correction`, undefined],
      [`${first}.correction.fabric`, 'white'],
      [`${first}.correction.black`, undefined],
      [`${first}.correction.black`, '#000'],
      [`${first}.correctionOn`, 'yes'],
      [`${first}.threads`, null],
      [`${first}.createdAt`, null],
      [`${first}.updatedAt`, undefined],
      [`${thread}.number`, ''],
      [`${thread}.name`, 1],
      [`${thread}.hex`, 'red'],
      [`${thread}.colorConfidence`, 'verified'],
      [`${thread}.spots`, []],
      [spot, null],
      [`${first}.threads.1`, { ...goodThread, spots: [{ ...goodSpot, id: 'other' }] }],
      [`${spot}.id`, ''],
      [`${spot}.x`, '0.5'],
      [`${spot}.label`, 'x'.repeat(41)],
      [`${spot}.label`, ''],
      [`${spot}.label`, ' Hair '],
      [`${spot}.label`, 4],
      [`${spot}.at`, null],
    ])
    for (const raw of ['', 'not json', 'null', '[]']) expect(() => parsePieces(raw), raw).toThrow()
    // JSON can't hold NaN, but an overflowing number parses as Infinity.
    expect(() => parsePieces(JSON.stringify({ version: 1, pieces: [piece('A')] }).replace('"at":2', '"at":1e999'))).toThrow()
  })

  it('does not write when what is stored cannot be read', () => {
    storage.getItem.mockReturnValue('{"version":2}')
    expect(() => savePiece(storage, piece('A'))).toThrow()
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('does not write a piece that could not be read back, and keeps what was stored', () => {
    savePiece(storage, piece('A'))
    const stored = storage.getItem(PIECES_KEY)
    storage.setItem.mockClear()

    const outside = piece('B')
    outside.threads[0].spots[0].x = 1.2
    const twice = piece('A')
    twice.threads[0].spots.push({ ...twice.threads[0].spots[0] })

    for (const bad of [outside, twice]) expect(() => savePiece(storage, bad)).toThrow()
    expect(() => storePieces(storage, { version: 1, pieces: [outside] })).toThrow()

    expect(storage.setItem).not.toHaveBeenCalled()
    expect(storage.getItem(PIECES_KEY)).toBe(stored)
    expect(loadPieces(storage).pieces).toEqual([piece('A')])
  })

  it('keeps a piece another tab saved since this one loaded', () => {
    savePiece(storage, piece('A'))
    savePiece(storage, piece('B')) // another tab
    savePiece(storage, { ...piece('A'), updatedAt: 9 })
    expect(loadPieces(storage).pieces.map(p => p.pictureKey).sort()).toEqual(['A', 'B'])
    expect(loadPieces(storage).pieces.find(p => p.pictureKey === 'A')?.updatedAt).toBe(9)
  })

  describe('joining two changed copies of a piece', () => {
    const blue = { number: '825', name: 'Blue Dark', hex: '#47759E', colorConfidence: 'measured' as const }
    const at = (id: string) => ({ id, x: 0.5, y: 0.5, hex: '#A34628', at: 5 })
    const base = recordSpot(recordSpot(emptyPiece('A', 'Poppies', 1), red, at('a')), red, at('b'))
    const spots = (from: Piece) => from.threads.flatMap(thread => thread.spots.map(spot => `${thread.number}:${spot.id}`))

    it('keeps the spots added on either side', () => {
      const joined = joinPieces(base, recordSpot(base, red, at('mine')), recordSpot(base, blue, at('theirs')))
      expect(spots(joined)).toEqual(['304:a', '304:b', '304:mine', '825:theirs'])
      expect(joinPieces(null, recordSpot(emptyPiece('A', 'P', 1), red, at('m')), base).threads[0].spots.map(s => s.id)).toEqual(['m', 'a', 'b'])
    })

    it('drops a spot one side removed, unless the other side changed it', () => {
      expect(spots(joinPieces(base, removeSpot(base, 'a', 9), base))).toEqual(['304:b'])
      expect(spots(joinPieces(base, base, removeSpot(base, 'a', 9)))).toEqual(['304:b'])
      expect(spots(joinPieces(base, removeSpot(base, 'a', 9), relabelSpot(base, 'a', 'Hair', 9)))).toEqual(['304:b', '304:a'])
    })

    it('takes a label or correction from the side that changed it, and mine when both did', () => {
      const label = (from: Piece) => from.threads[0].spots.find(spot => spot.id === 'a')?.label
      expect(label(joinPieces(base, base, relabelSpot(base, 'a', 'Hair', 9)))).toBe('Hair')
      expect(label(joinPieces(base, relabelSpot(base, 'a', 'Bull', 9), relabelSpot(base, 'a', 'Hair', 9)))).toBe('Bull')

      const corrected = (fabric: string) => ({ ...base, correction: { fabric, black: null }, correctionOn: true })
      expect(joinPieces(base, base, corrected('#F0E8D8'))).toMatchObject({ correction: { fabric: '#F0E8D8' }, correctionOn: true })
      expect(joinPieces(null, base, corrected('#F0E8D8')).correction?.fabric).toBe('#F0E8D8')
      expect(joinPieces(base, corrected('#EEEEEE'), corrected('#F0E8D8')).correction?.fabric).toBe('#EEEEEE')
    })
  })

  describe('merging pieces from a backup', () => {
    const blue = { number: '825', name: 'Blue Dark', hex: '#47759E', colorConfidence: 'measured' as const }
    const spotAt = (id: string, x: number, label?: string) => ({ id, x, y: 0.5, hex: '#A34628', at: 5, ...(label && { label }) })
    const store = (...pieces: Piece[]): PieceStore => ({ version: 1, pieces })
    const spots = (from: Piece) => from.threads.flatMap(thread => thread.spots.map(spot => `${thread.number}:${spot.id}`))
    const empty = emptyPiece('A', 'Here', 1)
    let next = 0
    const makeId = () => `new-${++next}`
    beforeEach(() => { next = 0 })

    it('adds a new picture’s piece exactly, after the ones here', () => {
      const merged = mergePieces(store(piece('A')), store(piece('B')), makeId)
      expect(merged).toEqual({ store: store(piece('A'), piece('B')), piecesAdded: 1, spotsAdded: 1, labelsAdded: 0, correctionsAdded: 0 })
    })

    it('keeps the spots from both copies, and stores the same thread, position and color once', () => {
      const here = recordSpot(recordSpot(empty, red, spotAt('a', 0.1)), red, spotAt('b', 0.2))
      const file = [
        [red, spotAt('x', 0.2)], // the same choice as b
        [red, { ...spotAt('y', 0.2), hex: '#a34628' }], // and again: a hex is the same in either case
        [red, { ...spotAt('z', 0.2), hex: '#111111' }],
        [blue, spotAt('w', 0.2)],
      ] as const
      const incoming = file.reduce((into, [thread, spot]) => recordSpot(into, thread, spot), emptyPiece('A', 'File', 9))
      const merged = mergePieces(store(here), store(incoming), makeId)
      expect(spots(merged.store.pieces[0])).toEqual(['304:a', '304:b', '304:z', '825:w'])
      expect(merged).toMatchObject({ piecesAdded: 0, spotsAdded: 2 })
    })

    it('keeps the local correction, labels, name and dates', () => {
      const here = { ...recordSpot(empty, red, spotAt('a', 0.1, 'Hair')), correction: { fabric: '#EEEEEE', black: null }, correctionOn: false }
      const file = { ...recordSpot(emptyPiece('A', 'File', 50), red, spotAt('x', 0.1, 'Bull')), correction: { fabric: '#F0E8D8', black: '#111111' }, correctionOn: true }
      const merged = mergePieces(store(here), store(file), makeId)
      expect(merged).toEqual({ store: store(here), piecesAdded: 0, spotsAdded: 0, labelsAdded: 0, correctionsAdded: 0 })
    })

    it('takes the file’s label and correction where there is none here, and counts them', () => {
      const file = { ...recordSpot(emptyPiece('A', 'File', 50), red, spotAt('x', 0.1, 'Bull')), correction: { fabric: '#F0E8D8', black: null }, correctionOn: true }
      const merged = mergePieces(store(recordSpot(empty, red, spotAt('a', 0.1))), store(file), makeId)
      expect(merged).toMatchObject({ spotsAdded: 0, labelsAdded: 1, correctionsAdded: 1 })
      expect(merged.store.pieces[0]).toMatchObject({ correction: file.correction, correctionOn: true })
      expect(merged.store.pieces[0].threads[0].spots).toEqual([spotAt('a', 0.1, 'Bull')])
    })

    it('gives a colliding spot id a new one, under any thread', () => {
      const here = recordSpot(empty, red, spotAt('a', 0.1))
      const file = recordSpot(emptyPiece('A', 'File', 9), blue, spotAt('a', 0.9))
      const merged = mergePieces(store(here), store(file), makeId).store
      expect(spots(merged.pieces[0])).toEqual(['304:a', '825:new-1'])
      expect(parsePieces(JSON.stringify(merged))).toEqual(merged)
    })

    it('never loses a spot, changes nothing the second time, and always parses', () => {
      let seed = 20261222
      const random = () => { // mulberry32
        seed = (seed + 0x6d2b79f5) | 0
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
      }
      const pick = <T,>(from: T[]): T => from[Math.floor(random() * from.length)]
      const maybe = <T,>(value: T) => random() < 0.5 ? value : null
      // Few places and ids, so choices repeat and ids collide within and across pictures.
      const randomPiece = (key: string): Piece => {
        let made = emptyPiece(key, pick(['One', 'Two']), Math.floor(random() * 9))
        for (let id = 1; id <= 7; id++) {
          if (random() < 0.5) made = recordSpot(made, pick([red, blue]), { ...spotAt(String(id), pick([0, 0.5, 1]), pick(['Hair', 'Bull', undefined])), hex: pick(['#A34628', '#a34628', '#112233']) })
        }
        return { ...made, correction: maybe({ fabric: pick(['#EEEEEE', '#F0E8D8']), black: maybe('#111111') }), correctionOn: random() < 0.5 }
      }
      const randomStore = () => store(...['A', 'B', 'C'].filter(() => random() < 0.6).map(randomPiece))
      const flat = (from: PieceStore) => from.pieces.flatMap(p => p.threads.flatMap(t => t.spots.map(spot =>
        ({ spot, place: [p.pictureKey, t.number, spot.x, spot.y, spot.hex.toLowerCase()].join() }))))

      for (let round = 0; round < 400; round++) {
        const here = randomStore(), file = randomStore()
        const before = JSON.stringify([here, file])
        let id = 0
        const ids = () => String(++id) // the first ones are often taken
        const first = mergePieces(here, file, ids)
        const kept = flat(first.store)

        expect(parsePieces(JSON.stringify(first.store))).toEqual(first.store)
        for (const { spot, place } of flat(here)) {
          const found = kept.find(entry => entry.place === place && entry.spot.id === spot.id)
          expect(found?.spot).toMatchObject(spot)
        }
        const places = new Set(kept.map(entry => entry.place))
        for (const { place } of flat(file)) expect(places.has(place)).toBe(true)
        expect(kept).toHaveLength(flat(here).length + first.spotsAdded)

        const nothing = { piecesAdded: 0, spotsAdded: 0, labelsAdded: 0, correctionsAdded: 0 }
        expect(mergePieces(first.store, file, ids)).toEqual({ store: first.store, ...nothing })
        expect(mergePieces(here, here, ids)).toEqual({ store: here, ...nothing })
        expect(JSON.stringify([here, file])).toBe(before)
      }
    })
  })

  it('copies a piece to a new picture and leaves the first alone', () => {
    const original = piece('A')
    let next = 0
    const copy = copyPiece(original, 'B', 'Picture B', 50, () => `new-${++next}`)

    expect(copy).toMatchObject({ pictureKey: 'B', pictureName: 'Picture B', createdAt: 50, updatedAt: 50, correctionOn: true })
    expect(copy.threads[0].spots).toEqual([{ ...original.threads[0].spots[0], id: 'new-1' }])
    expect(copy.correction).toEqual(original.correction)
    expect(copy.correction).not.toBe(original.correction)
    expect(original).toEqual(piece('A'))
  })
})
