import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { emptyLibrary, saveColor } from '@/lib/colorLibrary'
import { emptyPiece, recordSpot } from '@/lib/dmc/piece/piece'
import { emptyPieceStore, type PieceStore } from '@/lib/dmc/piece/storage'
import LibraryTools from './LibraryTools'

const thread = { number: '304', name: 'Christmas Red Medium', hex: '#B11F33', colorConfidence: 'measured' as const }
const store = (...pieces: PieceStore['pieces']): PieceStore => ({ version: 1, pieces })
const blank = emptyPiece('A', 'Poppies.jpg', 1)
const used = recordSpot(blank, thread, { id: 's', x: 0.5, y: 0.5, hex: '#A34628', at: 2 })
const library = saveColor(emptyLibrary(), { id: 'c', hex: '#A34628', name: 'Rust', now: 1 }).library

const render = (props: Partial<Parameters<typeof LibraryTools>[0]> = {}) => renderToStaticMarkup(createElement(LibraryTools, {
  library: emptyLibrary(), libraryReadable: true, pieces: emptyPieceStore(), savedPieces: emptyPieceStore(), onImport: () => 'saved' as const, ...props,
}))

describe('LibraryTools', () => {
  it('offers a download for colors or pieces, but not for nothing', () => {
    expect(render({ library })).toContain('Download a backup')
    expect(render({ pieces: store(used) })).toContain('Download a backup')
    expect(render()).not.toContain('Download a backup')
    expect(render({ pieces: store(blank) })).not.toContain('Download a backup')
  })

  it('turns restoring off, and says why, when saved colors or pieces can’t be read', () => {
    const off = /disabled="">Restore from a backup…/
    expect(render()).not.toMatch(off)
    const pieces = render({ savedPieces: null })
    expect(pieces).toMatch(off)
    expect(pieces).toContain('Saved pieces can’t be read in this browser, so restoring is off to protect what is there.')
    const colors = render({ libraryReadable: false })
    expect(colors).toMatch(off)
    expect(colors).toContain('Saved colors can’t be read in this browser, so restoring is off to protect what is there.')
  })
})
