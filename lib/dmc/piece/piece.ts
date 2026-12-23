/**
 * What the stitcher chose for one picture: which threads, where, and for which picture color.
 * A thread is in the piece only while it has a spot. Edits return a new piece. Pure and React-free.
 */

import type { ColorConfidence } from '@/lib/dmc/types'

export interface PieceSpot {
  id: string
  /** Position in the picture, 0..1, so it holds at any working size. */
  x: number
  y: number
  /** The picture color as sampled, before any correction. */
  hex: string
  label?: string
  at: number
}

export interface PieceThread {
  number: string
  name: string
  hex: string
  colorConfidence: ColorConfidence
  spots: PieceSpot[]
}

/** The picture colors she marked as bare fabric and as black, both as sampled. */
export interface ColorCorrection {
  fabric: string
  black: string | null
}

export interface Piece {
  pictureKey: string
  pictureName: string
  correction: ColorCorrection | null
  correctionOn: boolean
  threads: PieceThread[]
  createdAt: number
  updatedAt: number
}

export const MAX_LABEL = 40

export function emptyPiece(pictureKey: string, pictureName: string, now: number): Piece {
  return { pictureKey, pictureName, correction: null, correctionOn: false, threads: [], createdAt: now, updatedAt: now }
}

/** Whether there is anything in the piece to lose. */
export const holdsAnything = (piece: Piece) => piece.threads.length > 0 || piece.correction !== null

/** The spot with its label trimmed and capped; a blank label is left off. */
function labelled(spot: PieceSpot, label: string | undefined): PieceSpot {
  const rest = { ...spot }
  delete rest.label
  const text = label?.trim().slice(0, MAX_LABEL).trim()
  return text ? { ...rest, label: text } : rest
}

export function recordSpot(piece: Piece, thread: Omit<PieceThread, 'spots'>, spot: PieceSpot): Piece {
  const added = labelled(spot, spot.label)
  // Callers pass whole catalog matches; only these fields belong in saved data.
  const { number, name, hex, colorConfidence } = thread
  const known = piece.threads.some(entry => entry.number === number)
  const threads = known
    ? piece.threads.map(entry => entry.number === number ? { ...entry, spots: [...entry.spots, added] } : entry)
    : [...piece.threads, { number, name, hex, colorConfidence, spots: [added] }]
  return { ...piece, threads, updatedAt: spot.at }
}

/** The same picture color at the same position. */
const samePlace = (a: Pick<PieceSpot, 'x' | 'y' | 'hex'>, b: Pick<PieceSpot, 'x' | 'y' | 'hex'>) =>
  a.x === b.x && a.y === b.y && a.hex === b.hex

const choiceAt = (piece: Piece, number: string, place: Pick<PieceSpot, 'x' | 'y' | 'hex'>) =>
  piece.threads.find(thread => thread.number === number)?.spots.find(spot => samePlace(spot, place))

/** Whether this thread is recorded for this color at this place. */
export function hasChoice(piece: Piece, number: string, place: Pick<PieceSpot, 'x' | 'y' | 'hex'>): boolean {
  return choiceAt(piece, number, place) !== undefined
}

/**
 * Records a choice she made. The same thread for the same color in the same place is one choice,
 * so a repeat only takes a newly typed label.
 */
export function recordChoice(piece: Piece, thread: Omit<PieceThread, 'spots'>, spot: PieceSpot): Piece {
  const same = choiceAt(piece, thread.number, spot)
  if (!same) return recordSpot(piece, thread, spot)
  const { label } = labelled(spot, spot.label)
  return label && label !== same.label ? relabelSpot(piece, same.id, label, spot.at) : piece
}

/** A choice that changed the piece, and when. */
export interface RecordedChoice {
  number: string
  spot: Pick<PieceSpot, 'x' | 'y' | 'hex'>
  at: number
}

/** Whether the piece's last change was recording this thread at this spot, so undoing it takes back nothing else. */
export function isLastChoice(piece: Piece, last: RecordedChoice | null, number: string, spot: RecordedChoice['spot']): boolean {
  return last !== null
    && last.at === piece.updatedAt
    && last.number === number
    && samePlace(last.spot, spot)
}

/** Whether the piece's last change was this removal, so undoing it brings back nothing else. */
export function isLastRemoval(piece: Piece, removal: { at: number } | null): boolean {
  return removal !== null && removal.at === piece.updatedAt
}

/** Whether this is another picture's piece just as it was copied here, so undoing the last change takes back the copy. */
export function isUnchangedCopy(piece: Piece): boolean {
  return piece.threads.length > 0 && piece.createdAt === piece.updatedAt
}

const hasSpot = (piece: Piece, spotId: string) =>
  piece.threads.some(thread => thread.spots.some(spot => spot.id === spotId))

export function removeSpot(piece: Piece, spotId: string, now: number): Piece {
  if (!hasSpot(piece, spotId)) return piece
  const threads = piece.threads
    .map(thread => ({ ...thread, spots: thread.spots.filter(spot => spot.id !== spotId) }))
    .filter(thread => thread.spots.length > 0)
  return { ...piece, threads, updatedAt: now }
}

export function removeThread(piece: Piece, number: string, now: number): Piece {
  const threads = piece.threads.filter(thread => thread.number !== number)
  return threads.length === piece.threads.length ? piece : { ...piece, threads, updatedAt: now }
}

export function relabelSpot(piece: Piece, spotId: string, label: string, now: number): Piece {
  if (!hasSpot(piece, spotId)) return piece
  const threads = piece.threads.map(thread => ({
    ...thread,
    spots: thread.spots.map(spot => spot.id === spotId ? labelled(spot, label) : spot),
  }))
  return { ...piece, threads, updatedAt: now }
}

/** Every label once, ignoring case, spelled as it first appears. */
export function pieceLabels(piece: Pick<Piece, 'threads'>): string[] {
  const labels = new Map<string, string>()
  for (const thread of piece.threads) {
    for (const { label } of thread.spots) {
      if (label && !labels.has(label.toLowerCase())) labels.set(label.toLowerCase(), label)
    }
  }
  return [...labels.values()]
}
