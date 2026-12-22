import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { emptyPiece, recordSpot, type Piece } from '@/lib/dmc/piece/piece'
import { ContinuePiece, PieceList, type PieceListProps } from './PieceList'

const NAMES = { White: ['White', '#F7F6F4'], 304: ['Christmas Red Medium', '#B11F33'], 310: ['Black', '#161413'] } as const

function pieceOf(...spots: [keyof typeof NAMES, string?][]): Piece {
  return spots.reduce((piece, [number, label], index) => {
    const [name, hex] = NAMES[number]
    return recordSpot(piece, { number: String(number), name, hex, colorConfidence: 'measured' }, { id: `s${index}`, x: 0.5, y: 0.5, hex: '#A34628', label, at: index })
  }, emptyPiece('A', 'Poppies.jpg', 0))
}

const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()

describe('PieceList', () => {
  const render = (piece: Piece, props: Partial<PieceListProps> = {}) => renderToStaticMarkup(createElement(PieceList, {
    piece, order: 'value', shownSpots: null,
    onOrder: () => {}, onRelabel: () => {}, onRemoveSpot: () => {}, onRemoveThread: () => {}, onShowSpots: () => {}, onCopy: () => {}, ...props,
  }))
  const inOrder = (html: string, ...parts: string[]) => {
    const at = parts.map((part) => html.indexOf(part))
    expect(at).not.toContain(-1)
    expect(at).toEqual([...at].sort((a, b) => a - b))
  }

  it('shows each thread’s number, name and spots, light to dark', () => {
    const html = text(render(pieceOf([310], [304, 'hair'], ['White'], [304])))
    inOrder(html, 'DMC White', 'DMC 304', 'DMC 310')
    expect(html).toMatch(/DMC 304 Christmas Red Medium hair 2 spots/)
    expect(html).toMatch(/DMC 310 Black 1 spot /)
    expect(html).not.toContain('No label')
  })

  it('repeats a thread under each of its labels and says how many of its spots are there', () => {
    const html = text(render(pieceOf([310], [304, 'hair'], [304, 'shoulder']), { order: 'label' }))
    inOrder(html, 'hair DMC 304', 'shoulder DMC 304', 'No label DMC 310')
    expect(html.match(/1 of 2 spots/g)).toHaveLength(2)
    expect(html).toMatch(/DMC 310 Black 1 spot /)
  })

  it('says which order is on and whose spots are on the picture', () => {
    const html = render(pieceOf([310], [304]), { order: 'label', shownSpots: '304' })
    expect(html).toMatch(/aria-pressed="false"[^>]*>Light to dark</)
    expect(html).toMatch(/aria-pressed="true"[^>]*>By label</)
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*aria-label="Show on picture, DMC 304"/)
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*aria-label="Show on picture, DMC 310"/)
  })

  it('says when nothing is left', () => {
    expect(text(render(pieceOf()))).toContain('No threads in this piece.')
  })
})

describe('ContinuePiece', () => {
  const render = (pieces: Piece[], keepsCorrection = false) => renderToStaticMarkup(createElement(ContinuePiece, {
    pieces: pieces.map((piece, index) => ({ piece, changed: `Dec ${index + 1}` })), keepsCorrection, onChoose: () => {},
  }))

  it('offers each piece by picture name, thread count and when it last changed', () => {
    const html = text(render([pieceOf([304], [310], [304]), { ...pieceOf([304]), pictureKey: 'B', pictureName: 'Bull.png' }]))
    expect(html).toContain('Continue a saved piece')
    expect(html).toMatch(/Poppies\.jpg 2 threads · Dec 1 Bull\.png 1 thread · Dec 2$/)
  })

  it('says what is copied', () => {
    expect(render([pieceOf([304])])).toContain('Copies its threads and color correction to this picture. The saved piece stays as it is.')
    expect(render([pieceOf([304])], true)).toContain('Copies its threads to this picture. The saved piece stays as it is.')
  })

  it('is absent when there is nothing to continue', () => {
    expect(render([])).toBe('')
  })
})
