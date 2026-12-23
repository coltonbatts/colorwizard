import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { DMCThread } from '../types'
import { besideThreads, closestInPiece, neighborThreads } from './nearby'
import { emptyPiece, recordSpot, type Piece } from './piece'

const catalog: DMCThread[] = JSON.parse(readFileSync(path.join(process.cwd(), 'public/data/dmc-floss.json'), 'utf8'))
const sample = { r: 0xa5, g: 0x19, b: 0x2e }

/** Threads at the given places, one spot each; a number may repeat. */
const placed = (...spots: [number: string, x: number, y: number][]): Piece => spots.reduce((piece, [number, x, y], i) => recordSpot(
  piece,
  { number, name: `Thread ${number}`, hex: '#808080', colorConfidence: 'measured' },
  { id: `${i}`, x, y, hex: '#808080', at: i },
), emptyPiece('key', 'Poppies', 0))
const numbers = (threads: { number: string }[]) => threads.map((thread) => thread.number)

function pieceOf(...numbers: string[]): Piece {
  return numbers.reduce((piece, number, i) => {
    const thread = catalog.find((entry) => entry.number === number)!
    return recordSpot(piece, thread, { id: number, x: 0.1 * i, y: 0.5, hex: '#808080', at: i })
  }, emptyPiece('key', 'Poppies', 0))
}

describe('closestInPiece', () => {
  it('finds the nearest thread among those in the piece, scored against the sample', () => {
    const closest = closestInPiece(sample, pieceOf('310', '304'), catalog)
    expect(closest?.number).toBe('304')
    expect(closest?.deltaE00).toBeGreaterThan(0)
  })

  it('has no answer for an empty piece', () => {
    expect(closestInPiece(sample, pieceOf(), catalog)).toBeNull()
  })
})

describe('neighborThreads', () => {
  const square = { width: 1000, height: 1000 }
  const at = { x: 0.5, y: 0.5 }

  it('orders threads by their nearest spot, each once', () => {
    const piece = placed(['A', 0.9, 0.5], ['B', 0.7, 0.5], ['C', 0.5, 0.4], ['A', 0.45, 0.5])
    expect(numbers(neighborThreads(piece, at, square, ''))).toEqual(['A', 'C', 'B'])
  })

  it('leaves out the thread asked about, and gives four at most unless told otherwise', () => {
    const piece = placed(['A', 0.51, 0.5], ['B', 0.52, 0.5], ['C', 0.53, 0.5], ['D', 0.54, 0.5], ['E', 0.55, 0.5], ['F', 0.56, 0.5])
    expect(numbers(neighborThreads(piece, at, square, 'B'))).toEqual(['A', 'C', 'D', 'E'])
    expect(numbers(neighborThreads(piece, at, square, 'B', 2))).toEqual(['A', 'C'])
  })

  it('measures in picture pixels, so a tall picture counts for more up and down', () => {
    const piece = placed(['down', 0.5, 0.65], ['across', 0.7, 0.5])
    expect(numbers(neighborThreads(piece, at, { width: 1000, height: 2000 }, ''))).toEqual(['across', 'down'])
    expect(numbers(neighborThreads(piece, at, square, ''))).toEqual(['down', 'across'])
  })

  it('leaves out a choice made at this very spot, so recording one moves nothing', () => {
    const before = placed(['A', 0.6, 0.5], ['B', 0.7, 0.5])
    const after = placed(['A', 0.6, 0.5], ['B', 0.7, 0.5], ['N', 0.5, 0.5], ['B', 0.5, 0.5])
    expect(numbers(neighborThreads(after, at, square, ''))).toEqual(numbers(neighborThreads(before, at, square, '')))
  })
})

describe('besideThreads', () => {
  const piece = placed(['A', 0.51, 0.5], ['B', 0.52, 0.5], ['C', 0.53, 0.5], ['D', 0.54, 0.5], ['E', 0.55, 0.5], ['F', 0.56, 0.5])
  const beside = (from: string, shown: string, swaps = {}, of = piece) =>
    besideThreads({ piece: of, at: { x: 0.5, y: 0.5 }, size: { width: 1000, height: 1000 }, from, shown, swaps }).map(({ thread }) => thread.number)

  it('keeps the same neighbors while she pushes', () => {
    expect(beside('X', 'X')).toEqual(['A', 'B', 'C', 'D'])
    expect(beside('X', 'Y')).toEqual(['A', 'B', 'C', 'D'])
    expect(beside('A', 'A')).toEqual(['B', 'C', 'D', 'E'])
    expect(beside('A', 'Y')).toEqual(['B', 'C', 'D', 'E'])
  })

  it('never shows a thread beside itself: the next nearest stands in, and the rest stay put', () => {
    expect(beside('X', 'B')).toEqual(['A', 'E', 'C', 'D'])
    expect(beside('X', 'B', {}, placed(['A', 0.51, 0.5], ['B', 0.52, 0.5]))).toEqual(['A'])
  })

  it('shows a swapped thread in the place it was swapped into', () => {
    expect(beside('X', 'X', { B: 'F' })).toEqual(['A', 'F', 'C', 'D'])
    // Once she pushes onto that thread itself, the one it replaced comes back.
    expect(beside('X', 'F', { B: 'F' })).toEqual(['A', 'B', 'C', 'D'])
  })

  it('shows each thread once, and lets go of a swap whose thread has left the piece', () => {
    expect(beside('X', 'X', { A: 'gone', B: 'A' })).toEqual(['A', 'B', 'C', 'D'])
  })
})
