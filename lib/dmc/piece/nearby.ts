/** What a click can offer from the threads already in the piece. Pure and React-free. */

import { findClosestOwnedThread } from '../studio'
import type { DMCThread, ScoredDMCThread } from '../types'
import type { RGB } from './brush'
import type { Piece, PieceThread } from './piece'

/** The thread in the piece whose catalog color is nearest `rgb`, or null while it has none. */
export function closestInPiece(rgb: RGB, piece: Piece, catalog: readonly DMCThread[]): ScoredDMCThread | null {
  return findClosestOwnedThread(rgb, catalog, piece.threads.map((thread) => thread.number))
}

/** 0..1 on the picture, as spots are stored. */
interface Place {
  x: number
  y: number
}

interface Size {
  width: number
  height: number
}

const MAX_NEIGHBORS = 4

/**
 * The threads used nearest `at`, each at its nearest spot, measured in the picture's pixels.
 * A choice made at this very spot is not a neighbor, so recording one moves nothing.
 */
export function neighborThreads(piece: Piece, at: Place, size: Size, exclude: string, count = MAX_NEIGHBORS): PieceThread[] {
  return piece.threads
    .filter((thread) => thread.number !== exclude)
    .map((thread) => ({
      thread,
      distance: Math.min(...thread.spots
        .filter((spot) => spot.x !== at.x || spot.y !== at.y)
        .map((spot) => Math.hypot((spot.x - at.x) * size.width, (spot.y - at.y) * size.height))),
    }))
    .filter(({ distance }) => Number.isFinite(distance))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, count)
    .map(({ thread }) => thread)
}

export interface BesideInput {
  piece: Piece
  at: Place
  size: Size
  /** The thread this sample started from, which picks the neighbors, so they stay while she pushes. */
  from: string
  shown: string
  /** Her swaps for this sample: the neighbor she swapped, and the thread she put in its place. */
  swaps: Readonly<Record<string, string>>
}

export interface BesidePlace {
  /** The neighbor this place belongs to, whatever is in it now. */
  neighbor: string
  thread: PieceThread
}

/** What stands beside the shown thread. Each thread appears once; the next nearest fills in for one that can't. */
export function besideThreads({ piece, at, size, from, shown, swaps }: BesideInput): BesidePlace[] {
  const used = new Set([shown])
  const take = (thread: PieceThread | undefined) => {
    if (!thread || used.has(thread.number)) return null
    used.add(thread.number)
    return thread
  }
  const places = neighborThreads(piece, at, size, from).map((neighbor) => ({
    neighbor: neighbor.number,
    thread: take(piece.threads.find((thread) => thread.number === swaps[neighbor.number]) ?? neighbor),
  }))
  const byDistance = neighborThreads(piece, at, size, shown, Infinity)
  return places.flatMap(({ neighbor, thread }) => {
    const filled = thread ?? take(byDistance.find((next) => !used.has(next.number)))
    return filled ? [{ neighbor, thread: filled }] : []
  })
}
