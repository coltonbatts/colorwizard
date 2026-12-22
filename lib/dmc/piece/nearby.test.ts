import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { DMCThread } from '../types'
import { closestInPiece } from './nearby'
import { emptyPiece, recordSpot, type Piece } from './piece'

const catalog: DMCThread[] = JSON.parse(readFileSync(path.join(process.cwd(), 'public/data/dmc-floss.json'), 'utf8'))
const sample = { r: 0xa5, g: 0x19, b: 0x2e }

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
