/** What a click can offer from the threads already in the piece. Pure and React-free. */

import { findClosestOwnedThread } from '../studio'
import type { DMCThread, ScoredDMCThread } from '../types'
import type { RGB } from './brush'
import type { Piece } from './piece'

/** The thread in the piece whose catalog color is nearest `rgb`, or null while it has none. */
export function closestInPiece(rgb: RGB, piece: Piece, catalog: readonly DMCThread[]): ScoredDMCThread | null {
  return findClosestOwnedThread(rgb, catalog, piece.threads.map((thread) => thread.number))
}
