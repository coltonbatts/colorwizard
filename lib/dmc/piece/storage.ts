/**
 * Saved pieces, one per picture. Loading is strict: anything unreadable throws, so the caller
 * can keep the data instead of overwriting it.
 */

import { MAX_LABEL, type ColorCorrection, type Piece, type PieceSpot, type PieceThread } from './piece'

export const PIECES_KEY = 'colorwizard-pieces-v1'

export interface PieceStore {
  version: 1
  pieces: Piece[]
}

export const emptyPieceStore = (): PieceStore => ({ version: 1, pieces: [] })

const isHex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const fraction = (value: unknown) => finite(value) && value >= 0 && value <= 1
const filled = (value: unknown): value is string => typeof value === 'string' && value.length > 0
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const unique = (values: string[]) => new Set(values).size === values.length

/** A label is stored trimmed, or not at all. */
const isLabel = (value: unknown) =>
  value === undefined || (filled(value) && value.length <= MAX_LABEL && value === value.trim())

function isSpot(value: unknown): value is PieceSpot {
  return record(value) && filled(value.id) && fraction(value.x) && fraction(value.y) &&
    isHex(value.hex) && isLabel(value.label) && finite(value.at)
}

function isThread(value: unknown): value is PieceThread {
  return record(value) && filled(value.number) && typeof value.name === 'string' && isHex(value.hex) &&
    (value.colorConfidence === 'measured' || value.colorConfidence === 'approximate') &&
    Array.isArray(value.spots) && value.spots.length > 0 && value.spots.every(isSpot)
}

function isCorrection(value: unknown): value is ColorCorrection | null {
  return value === null || (record(value) && isHex(value.fabric) && (value.black === null || isHex(value.black)))
}

function isPiece(value: unknown): value is Piece {
  if (!record(value) || !filled(value.pictureKey) || typeof value.pictureName !== 'string' ||
      !isCorrection(value.correction) || typeof value.correctionOn !== 'boolean' ||
      !finite(value.createdAt) || !finite(value.updatedAt) ||
      !Array.isArray(value.threads) || !value.threads.every(isThread)) return false
  return unique(value.threads.map(thread => thread.number)) &&
    unique(value.threads.flatMap(thread => thread.spots.map(spot => spot.id)))
}

export function parsePieces(raw: string): PieceStore {
  const parsed: unknown = JSON.parse(raw)
  if (!record(parsed) || parsed.version !== 1 || !Array.isArray(parsed.pieces) || !parsed.pieces.every(isPiece)) {
    throw new Error('Unrecognized saved pieces')
  }
  if (!unique(parsed.pieces.map(piece => piece.pictureKey))) throw new Error('Duplicate piece')
  return { version: 1, pieces: parsed.pieces }
}

/** The last text parsed. Every load still reads storage, and only the very same text gives this copy. */
let lastParsed: { raw: string; store: PieceStore } | null = null

function parseOnce(raw: string): PieceStore {
  if (lastParsed?.raw !== raw) lastParsed = { raw, store: parsePieces(raw) }
  return lastParsed.store
}

/** The result can be shared between callers, so it must not be changed in place. */
export function loadPieces(storage: Pick<Storage, 'getItem'>): PieceStore {
  const raw = storage.getItem(PIECES_KEY)
  return raw === null ? emptyPieceStore() : parseOnce(raw)
}

/**
 * Write before acknowledging success. Quota and privacy errors must reach the caller.
 * One invalid value would make every saved piece unreadable, so what can't be read back
 * throws without being written.
 */
export function storePieces(storage: Pick<Storage, 'setItem'>, store: PieceStore): void {
  const raw = JSON.stringify(store)
  parseOnce(raw)
  storage.setItem(PIECES_KEY, raw)
}

/** Reads again first, so a piece saved by another tab is kept. Only this picture's piece is replaced. */
export function savePiece(storage: Pick<Storage, 'getItem' | 'setItem'>, piece: Piece): PieceStore {
  const { pieces } = loadPieces(storage)
  const known = pieces.some(entry => entry.pictureKey === piece.pictureKey)
  const store: PieceStore = {
    version: 1,
    pieces: known ? pieces.map(entry => entry.pictureKey === piece.pictureKey ? piece : entry) : [...pieces, piece],
  }
  storePieces(storage, store)
  return store
}

/** The same choices on another picture, with spot ids of their own. */
export function copyPiece(from: Piece, pictureKey: string, pictureName: string, now: number, makeId: () => string): Piece {
  return {
    ...from,
    pictureKey,
    pictureName,
    correction: from.correction && { ...from.correction },
    threads: from.threads.map(thread => ({ ...thread, spots: thread.spots.map(spot => ({ ...spot, id: makeId() })) })),
    createdAt: now,
    updatedAt: now,
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * One piece from two copies of it changed apart, such as in two tabs. `base` is the last copy both
 * sides knew, or null. Spots added on either side stay. A spot one side removed goes, unless the
 * other side changed it. Where both sides changed the same label or the correction, `mine` wins.
 */
export function joinPieces(base: Piece | null, mine: Piece, theirs: Piece): Piece {
  type Placed = { thread: Omit<PieceThread, 'spots'>; spot: PieceSpot }
  const placed = (piece: Piece | null) => new Map<string, Placed>(
    (piece?.threads ?? []).flatMap(({ spots, ...thread }) => spots.map(spot => [spot.id, { thread, spot }] as const)),
  )
  const before = placed(base), ours = placed(mine), others = placed(theirs)

  const threads = new Map<string, PieceThread>()
  for (const id of new Set([...ours.keys(), ...others.keys()])) {
    const known = before.get(id), our = ours.get(id), other = others.get(id)
    const kept = our && other ? (same(our, known) ? other : our) : our ?? other
    if (!kept || (known && !(our && other) && same(kept, known))) continue
    const thread = threads.get(kept.thread.number) ?? { ...kept.thread, spots: [] }
    thread.spots.push(kept.spot)
    threads.set(thread.number, thread)
  }

  const correctionOf = (piece: Piece | null) => ({ correction: piece?.correction ?? null, correctionOn: piece?.correctionOn ?? false })
  return {
    ...mine,
    ...correctionOf(same(correctionOf(mine), correctionOf(base)) ? theirs : mine),
    threads: [...threads.values()],
    createdAt: Math.min(mine.createdAt, theirs.createdAt),
    updatedAt: Math.max(mine.updatedAt, theirs.updatedAt),
  }
}

export interface PieceMerge {
  store: PieceStore
  /** Pictures that had no piece here. Their spots are counted in `spotsAdded` too. */
  piecesAdded: number
  spotsAdded: number
  /** Spots here that had no label and took the file's. */
  labelsAdded: number
  /** Pieces here that had no color correction and took the file's. */
  correctionsAdded: number
}

/**
 * Merges a backup's pieces into the ones here and never removes anything; joinPieces, for two tabs,
 * honors removals. Pieces match by picture. The same thread for the same color in the same place is
 * one spot. What both have stays as it is here; the file fills in only what is missing.
 */
export function mergePieces(local: PieceStore, incoming: PieceStore, makeId: () => string): PieceMerge {
  const merge: PieceMerge = { store: local, piecesAdded: 0, spotsAdded: 0, labelsAdded: 0, correctionsAdded: 0 }
  const pieces = new Map(local.pieces.map(piece => [piece.pictureKey, piece]))

  for (const theirs of incoming.pieces) {
    const mine = pieces.get(theirs.pictureKey)
    if (!mine) {
      pieces.set(theirs.pictureKey, theirs)
      merge.piecesAdded++
      merge.spotsAdded += theirs.threads.reduce((sum, thread) => sum + thread.spots.length, 0)
      continue
    }

    const ids = new Set(mine.threads.flatMap(thread => thread.spots.map(spot => spot.id)))
    const threads = new Map(mine.threads.map(thread => [thread.number, { ...thread, spots: [...thread.spots] }]))
    for (const { spots, ...details } of theirs.threads) {
      const thread = threads.get(details.number) ?? { ...details, spots: [] }
      threads.set(details.number, thread)
      for (const spot of spots) {
        const here = thread.spots.filter(own => own.x === spot.x && own.y === spot.y && own.hex.toLowerCase() === spot.hex.toLowerCase())
        if (here.length === 0) {
          let { id } = spot
          while (ids.has(id)) id = makeId()
          ids.add(id)
          thread.spots.push({ ...spot, id })
          merge.spotsAdded++
        } else if (spot.label && !here.some(own => own.label)) {
          thread.spots[thread.spots.indexOf(here[0])] = { ...here[0], label: spot.label }
          merge.labelsAdded++
        }
      }
    }

    const takesCorrection = !mine.correction && !!theirs.correction
    if (takesCorrection) merge.correctionsAdded++
    pieces.set(mine.pictureKey, {
      ...mine,
      ...(takesCorrection && { correction: theirs.correction, correctionOn: theirs.correctionOn }),
      threads: [...threads.values()],
    })
  }

  return { ...merge, store: { version: 1, pieces: [...pieces.values()] } }
}
