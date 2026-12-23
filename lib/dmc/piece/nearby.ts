/** What a click can offer from the threads already in the piece. Pure and React-free. */

import { hexToRgb } from '@/lib/color/conversions'
import { deltaE, rgbToLab } from '@/lib/colorUtils'
import { findClosestOwnedThread } from '../studio'
import type { DMCThread, ScoredDMCThread } from '../types'
import type { RGB } from './brush'
import type { Piece, PieceSpot, PieceThread } from './piece'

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

const pixelsApart = (a: Place, b: Place, size: Size) => Math.hypot((a.x - b.x) * size.width, (a.y - b.y) * size.height)

/** The threads used nearest `at`, each at its nearest spot, measured in the picture's pixels. */
export function neighborThreads(piece: Piece, at: Place, size: Size, exclude: string, count = MAX_NEIGHBORS): PieceThread[] {
  return piece.threads
    .filter((thread) => thread.number !== exclude)
    .map((thread) => ({
      thread,
      distance: Math.min(...thread.spots.map((spot) => pixelsApart(spot, at, size))),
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

/** How different a picture color can be, in ΔE00, and still get the thread chosen for another. */
export const RECALL_DELTA_E = 12
/** How far away that choice can be, as a share of the picture's long side. */
export const RECALL_DISTANCE = 0.08
/** Keeps a spot exactly at the limit inside it, whatever the subtraction rounds to. */
const ROUNDING = 1e-9

export interface RecalledChoice {
  thread: PieceThread
  spot: PieceSpot
  /** Between the two picture colors, not to the thread. */
  deltaE00: number
}

/**
 * The choice she already made for a color like this one near this place, or null. `rgb` is corrected
 * already; stored colors are as sampled, so `correct` is applied to them before comparing.
 */
export function recallChoice(piece: Piece, rgb: RGB, at: Place, size: Size, correct: (rgb: RGB) => RGB): RecalledChoice | null {
  const lab = rgbToLab(rgb.r, rgb.g, rgb.b)
  const longSide = Math.max(size.width, size.height)
  const choices = piece.threads.flatMap((thread) => thread.spots.flatMap((spot) => {
    const distance = pixelsApart(spot, at, size) / longSide
    const stored = distance <= RECALL_DISTANCE + ROUNDING ? hexToRgb(spot.hex) : null
    if (!stored) return []
    const { r, g, b } = correct(stored)
    const deltaE00 = deltaE(lab, rgbToLab(r, g, b))
    return deltaE00 <= RECALL_DELTA_E ? [{ thread, spot, deltaE00, distance }] : []
  }))
  choices.sort((a, b) => a.deltaE00 - b.deltaE00 || a.distance - b.distance || b.spot.at - a.spot.at)
  if (choices.length === 0) return null
  const { thread, spot, deltaE00 } = choices[0]
  return { thread, spot, deltaE00 }
}
