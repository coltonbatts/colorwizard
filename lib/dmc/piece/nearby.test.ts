import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { DMCThread } from '../types'
import type { RGB } from './brush'
import { besideThreads, closestInPiece, neighborThreads, RECALL_DELTA_E, recallChoice, swapNeighbor } from './nearby'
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

  it('counts threads recorded at the very spot clicked', () => {
    const piece = placed(['A', 0.6, 0.5], ['B', 0.5, 0.5], ['C', 0.5, 0.5])
    expect(numbers(neighborThreads(piece, at, square, ''))).toEqual(['B', 'C', 'A'])
  })
})

describe('besideThreads', () => {
  const spots: [string, number, number][] = [['A', 0.51, 0.5], ['B', 0.52, 0.5], ['C', 0.53, 0.5], ['D', 0.54, 0.5], ['E', 0.55, 0.5], ['F', 0.56, 0.5]]
  const piece = placed(...spots)
  const beside = (shown: string, swaps = {}, of = piece) =>
    besideThreads({ piece: of, at: { x: 0.5, y: 0.5 }, size: { width: 1000, height: 1000 }, shown, swaps }).map(({ thread }) => thread.number)

  it('leaves out only the thread shown, so one in the piece joins in its place when she pushes away and leaves when she is back', () => {
    expect(beside('A')).toEqual(['B', 'C', 'D', 'E'])
    expect(beside('X')).toEqual(['A', 'B', 'C', 'D'])
    expect(beside('Y')).toEqual(['A', 'B', 'C', 'D'])
    expect(beside('B')).toEqual(['A', 'C', 'D', 'E'])
  })

  it('shows the only thread in the piece beside a pushed one', () => {
    const single = placed(['A', 0.5, 0.5])
    expect(beside('A', {}, single)).toEqual([])
    expect(beside('X', {}, single)).toEqual(['A'])
  })

  it('stays as it is when the shown thread is recorded', () => {
    expect(beside('X', {}, placed(...spots, ['X', 0.5, 0.5]))).toEqual(beside('X'))
    expect(beside('B', {}, placed(...spots, ['B', 0.5, 0.5]))).toEqual(beside('B'))
  })

  it('keeps a swapped thread in the place it was put in, whatever is shown', () => {
    expect(beside('X', { B: 'F' })).toEqual(['A', 'F', 'C', 'D'])
    expect(beside('A', { B: 'F' })).toEqual(['F', 'C', 'D', 'E'])
    expect(beside('B', { B: 'F' })).toEqual(['A', 'F', 'C', 'D'])
  })

  it('leaves out a swapped thread while it is the one shown', () => {
    expect(beside('F', { B: 'F' })).toEqual(['A', 'B', 'C', 'D'])
    expect(beside('F', { A: 'F', D: 'A' })).toEqual(['B', 'C', 'A', 'E'])
  })

  it('lets go of a swap whose thread has left the piece, and shows each thread once', () => {
    expect(beside('X', { A: 'gone' })).toEqual(['A', 'B', 'C', 'D'])
    expect(beside('X', { A: 'gone', B: 'A' })).toEqual(['A', 'C', 'D', 'E'])
  })

  it('moves a thread swapped in twice to the later place', () => {
    const swaps = swapNeighbor(swapNeighbor({}, 'D', 'F'), 'B', 'F')
    expect(swaps).toEqual({ B: 'F' })
    expect(beside('X', swaps)).toEqual(['A', 'F', 'C', 'D'])
  })
})

describe('recallChoice', () => {
  const RED = '#A5192E'
  const red = sample
  const tall = { width: 1000, height: 2000 }
  const at = { x: 0.5, y: 0.5 }
  const asSampled = (rgb: RGB) => rgb
  /** One choice each: the thread, where, for which picture color, and when. */
  const chosen = (...choices: [number: string, x: number, y: number, hex: string, at?: number][]) => choices.reduce((piece, [number, x, y, hex, when = 0], i) => recordSpot(
    piece,
    { number, name: `Thread ${number}`, hex: '#808080', colorConfidence: 'measured' },
    { id: `${i}`, x, y, hex, label: `label ${i}`, at: when },
  ), emptyPiece('key', 'Poppies', 0))
  const recalled = (piece: Piece, rgb = red, size = tall, correct = asSampled) => recallChoice(piece, rgb, at, size, correct)?.thread.number

  it('offers the same color up to 8% of the long side away, both ways', () => {
    expect(recalled(chosen(['304', 0.5, 0.57, RED]))).toBe('304')
    expect(recalled(chosen(['304', 0.5, 0.59, RED]))).toBeUndefined()
    expect(recalled(chosen(['304', 0.64, 0.5, RED]))).toBe('304')
    expect(recalled(chosen(['304', 0.68, 0.5, RED]))).toBeUndefined()
  })

  it('counts a spot exactly at the limit, on either side', () => {
    for (const y of [0.42, 0.58]) expect(recalled(chosen(['304', 0.5, y, RED]))).toBe('304')
    for (const x of [0.34, 0.66]) expect(recalled(chosen(['304', x, 0.5, RED]))).toBe('304')
  })

  it('leaves out a color more than 12 ΔE00 away, even at the same spot', () => {
    // Grays, where a step in lightness is the whole difference.
    const gray = (value: number) => ({ r: value, g: value, b: value })
    const piece = chosen(['415', 0.5, 0.5, '#808080'])
    const found = (value: number) => recallChoice(piece, gray(value), at, tall, asSampled)
    const near = Array.from({ length: 128 }, (_, i) => 128 + i).filter((value) => found(value))
    const last = near[near.length - 1]
    expect(near).toHaveLength(last - 127)
    expect(found(last)!.deltaE00).toBeLessThanOrEqual(RECALL_DELTA_E)
    expect(found(last)!.deltaE00).toBeGreaterThan(RECALL_DELTA_E - 1.5)
    expect(recalled(chosen(['3810', 0.5, 0.5, '#3B7C86']))).toBeUndefined()
  })

  it('prefers the nearest color, then the nearest spot, then the newest', () => {
    expect(recalled(chosen(['near', 0.5, 0.5, '#B02A3C'], ['same', 0.5, 0.56, RED]))).toBe('same')
    expect(recalled(chosen(['far', 0.5, 0.56, RED, 9], ['close', 0.5, 0.52, RED, 1]))).toBe('close')
    expect(recalled(chosen(['new', 0.5, 0.52, RED, 9], ['old', 0.5, 0.52, RED, 1]))).toBe('new')
    expect(recalled(chosen(['old', 0.5, 0.52, RED, 1], ['new', 0.5, 0.52, RED, 9]))).toBe('new')
  })

  it('gives the spot it was chosen for, with its label', () => {
    const piece = chosen(['304', 0.5, 0.9, RED], ['304', 0.5, 0.51, RED])
    expect(recallChoice(piece, red, at, tall, asSampled)).toMatchObject({ thread: { number: '304' }, spot: { label: 'label 1' }, deltaE00: 0 })
  })

  it('corrects the stored colors before comparing', () => {
    const swapRedAndBlue = ({ r, g, b }: RGB) => ({ r: b, g, b: r })
    const piece = chosen(['304', 0.5, 0.5, RED], ['798', 0.5, 0.5, '#2E19A5'])
    expect(recalled(piece)).toBe('304')
    expect(recalled(piece, red, tall, swapRedAndBlue)).toBe('798')
  })

  it('gives the same answer at 1597 × 2000 and 799 × 1000', () => {
    for (const [x, y, number] of [[0.59, 0.5, '304'], [0.61, 0.5, undefined], [0.5, 0.57, '304'], [0.5, 0.59, undefined]] as const) {
      const piece = chosen(['304', x, y, RED])
      expect(recalled(piece, red, { width: 1597, height: 2000 })).toBe(number)
      expect(recalled(piece, red, { width: 799, height: 1000 })).toBe(number)
    }
  })

  it('has nothing to offer from an empty piece', () => {
    expect(recallChoice(chosen(), red, at, tall, asSampled)).toBeNull()
  })
})
