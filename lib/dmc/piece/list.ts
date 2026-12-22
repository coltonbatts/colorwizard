/** How a piece's threads are laid out as a list, on screen and as text. Pure and React-free. */

import { hexToRgb } from '@/lib/color/conversions'
import { rgbToOklabL } from '@/lib/color/oklab'
import { formatThreadList, sortThreadsByValue } from '../studio'
import { pieceLabels, type Piece, type PieceSpot, type PieceThread } from './piece'

/** Light to dark, or under each label. */
export type PieceOrder = 'value' | 'label'

export interface PieceRow {
  thread: PieceThread
  /** The thread's spots in this group. */
  spots: PieceSpot[]
}

export interface PieceGroup {
  /** Null for spots without a label, and for the one group in value order. */
  label: string | null
  rows: PieceRow[]
}

/** Lightest first. */
export function threadsByValue(piece: Pick<Piece, 'threads'>): PieceThread[] {
  const placed = piece.threads.map((thread) => {
    const rgb = hexToRgb(thread.hex)
    return { number: thread.number, oklab: { L: rgb ? rgbToOklabL(rgb) : 0 }, thread }
  })
  return sortThreadsByValue(placed).map(({ thread }) => thread)
}

/** A thread appears under each label it has; spots without one come last. */
export function groupPiece(piece: Piece, order: PieceOrder): PieceGroup[] {
  const threads = threadsByValue(piece)
  const labels = order === 'label' ? pieceLabels(piece) : []
  return [...labels, null]
    .map((label) => ({
      label,
      rows: threads
        .map((thread) => ({
          thread,
          spots: order === 'value' ? thread.spots : thread.spots.filter((spot) => spot.label?.toLowerCase() === label?.toLowerCase()),
        }))
        .filter((row) => row.spots.length > 0),
    }))
    .filter((group) => group.rows.length > 0)
}

/** The list to paste into a note or take to the shop. */
export function pieceListText(piece: Piece): string {
  const items = threadsByValue(piece).map((thread) => ({
    number: thread.number,
    name: thread.name,
    note: pieceLabels({ threads: [thread] }).join(', '),
  }))
  return formatThreadList(items, { title: piece.pictureName })
}
