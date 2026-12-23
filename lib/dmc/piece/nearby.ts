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

/** The threads used nearest `at`, each at its nearest spot, measured in the picture's pixels. */
export function neighborThreads(piece: Piece, at: Place, size: Size, exclude: string, count = MAX_NEIGHBORS): PieceThread[] {
  return piece.threads
    .filter((thread) => thread.number !== exclude)
    .map((thread) => ({
      thread,
      distance: Math.min(...thread.spots.map((spot) => Math.hypot((spot.x - at.x) * size.width, (spot.y - at.y) * size.height))),
    }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, count)
    .map(({ thread }) => thread)
}

export interface BesideInput {
  piece: Piece
  at: Place
  size: Size
  shown: string
  /** Her swaps for this sample: the neighbor she swapped, and the thread she put in its place. */
  swaps: Readonly<Record<string, string>>
}

export interface BesidePlace {
  /** The neighbor this place belongs to, whatever is in it now. */
  neighbor: string
  thread: PieceThread
}

/** What stands beside the shown thread: the nearest others, with her swaps in their places. Each thread appears once. */
export function besideThreads({ piece, at, size, shown, swaps }: BesideInput): BesidePlace[] {
  const swappedIn = (neighbor: PieceThread) => {
    const number = swaps[neighbor.number]
    return number === shown ? undefined : piece.threads.find((thread) => thread.number === number)
  }
  const ranked = neighborThreads(piece, at, size, '', Infinity)
  const taken = new Set([shown, ...ranked.flatMap((neighbor) => swappedIn(neighbor)?.number ?? [])])
  return ranked
    .flatMap((neighbor) => {
      const thread = swappedIn(neighbor) ?? (taken.has(neighbor.number) ? null : neighbor)
      return thread ? [{ neighbor: neighbor.number, thread }] : []
    })
    .slice(0, MAX_NEIGHBORS)
}

/** A thread stands in one place, so putting it in another takes it out of the first. */
export function swapNeighbor(swaps: Readonly<Record<string, string>>, neighbor: string, to: string): Record<string, string> {
  return { ...Object.fromEntries(Object.entries(swaps).filter(([, number]) => number !== to)), [neighbor]: to }
}
