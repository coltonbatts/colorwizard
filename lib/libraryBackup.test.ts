import { describe, expect, it } from 'vitest'
import {
  backupFileName, buildBackup, describeDownload, describeImported, describeMerge, importInOrder, MAX_BACKUP_BYTES, mergeLibraries, nothingToImport, parseBackup,
} from './libraryBackup'
import { createCollection, emptyLibrary, MAX_COLLECTIONS, parseLibrary, saveColor, setMembership, setNote, type ColorLibrary } from './colorLibrary'
import { emptyPiece, recordSpot } from './dmc/piece/piece'
import { emptyPieceStore, type PieceStore } from './dmc/piece/storage'
import type { SpectralRecipe } from './spectral/types'

const recipe = (hex: string): SpectralRecipe => ({
  ingredients: [{ pigment: { id: 'p', name: 'Pigment', hex, tintingStrength: 1 }, weight: 1, percentage: '100%', parts: 1 }],
  totalParts: 1, paintable: true, predictedHex: hex, error: 0, error00: 0, matchQuality: 'Excellent', steps: ['Start.'],
})
const thread = { number: '921', name: 'Copper', hex: '#C45C3E', deltaE00: 1.4, colorConfidence: 'measured' as const }

function library(spec: { hex: string; id: string; at: number; note?: string; inCollections?: string[] }[], collections: [string, string][] = []): ColorLibrary {
  let lib = emptyLibrary()
  collections.forEach(([id, name], i) => { lib = createCollection(lib, { id, name, now: i }).library })
  for (const c of spec) {
    lib = saveColor(lib, { id: c.id, hex: c.hex, name: c.hex, now: c.at, paint: { paletteName: 'Core six', recipe: recipe(c.hex) }, thread }).library
    if (c.note) lib = setNote(lib, c.id, c.note, c.at)
    for (const k of c.inCollections ?? []) lib = setMembership(lib, c.id, k, true, c.at)
  }
  return lib
}
const pieces: PieceStore = { version: 1, pieces: [{
  ...recordSpot(emptyPiece('A', 'Poppies.jpg', 1), thread, { id: 's1', x: 0.25, y: 0.75, hex: '#A34628', label: 'Hair', at: 2 }),
  correction: { fabric: '#F0E8D8', black: null }, correctionOn: true,
}] }
let n = 0
const makeId = () => `new-${++n}`

describe('backup file', () => {
  const lib = library([{ hex: '#C45C3E', id: 'a', at: 5, note: 'roof', inCollections: ['k1'] }], [['k1', 'Roof']])

  it('round-trips every color, recipe, thread, note and collection', () => {
    const parsed = parseBackup(buildBackup(lib, emptyPieceStore(), Date.UTC(2026, 9, 13)))
    expect(parsed).toEqual({ ok: true, library: lib, pieces: emptyPieceStore(), exportedAt: '2026-10-13T00:00:00.000Z' })
  })

  it('round-trips pieces in version 2', () => {
    const text = buildBackup(emptyLibrary(), pieces, 0)
    expect(JSON.parse(text).formatVersion).toBe(2)
    expect(parseBackup(text)).toMatchObject({ ok: true, library: emptyLibrary(), pieces })
  })

  it('restores a version 1 backup with no pieces', () => {
    const text = JSON.stringify({ format: 'colorwizard-library', formatVersion: 1, exportedAt: 'then', library: lib })
    expect(parseBackup(text)).toEqual({ ok: true, library: lib, pieces: emptyPieceStore(), exportedAt: 'then' })
  })

  it('refuses the whole file when its pieces are damaged', () => {
    const file = JSON.parse(buildBackup(lib, pieces, 0))
    file.pieces.pieces[0].threads[0].spots[0].x = 2
    expect(parseBackup(JSON.stringify(file))).toEqual({ ok: false, problem: 'damaged' })
    delete file.pieces
    expect(parseBackup(JSON.stringify(file))).toEqual({ ok: false, problem: 'damaged' })
  })

  it('refuses version 3', () => {
    const file = { ...JSON.parse(buildBackup(lib, pieces, 0)), formatVersion: 3 }
    expect(parseBackup(JSON.stringify(file))).toEqual({ ok: false, problem: 'newer-version' })
  })

  it('can restore a backup made when this browser’s storage was full', () => {
    // Browsers keep about 5 million characters for a site.
    const spot = (i: number) => ({ id: `6f1c0f0e-5b0f-4c55-9a51-${String(i).padStart(12, '0')}`, x: 0.123456789, y: 0.987654321, hex: '#A34628', at: 1790000000000 })
    const spots = Array.from({ length: Math.ceil(5_300_000 / JSON.stringify(spot(0)).length) }, (_, i) => spot(i))
    const full: PieceStore = { version: 1, pieces: [{ ...pieces.pieces[0], threads: [{ ...pieces.pieces[0].threads[0], spots }] }] }
    const text = buildBackup(emptyLibrary(), full, 0)
    // The size of the file is checked before it is read, in bytes.
    expect(new TextEncoder().encode(text).length).toBeLessThan(MAX_BACKUP_BYTES)
    const parsed = parseBackup(text)
    expect(parsed.ok && parsed.pieces).toEqual(full)
  })

  it('names the file by local date', () => {
    expect(backupFileName(new Date(2026, 9, 3, 12).getTime())).toBe('colorwizard-colors-2026-10-03.json')
  })

  it.each([
    ['not json', '{nope', 'not-json'],
    ['an empty file', '', 'not-json'],
    ['json that is not ours', JSON.stringify({ colors: [] }), 'not-colorwizard'],
    ['a list', '[]', 'not-colorwizard'],
    ['null', 'null', 'not-colorwizard'],
    ['a raw library without the wrapper', JSON.stringify(emptyLibrary()), 'not-colorwizard'],
    ['a newer format', JSON.stringify({ format: 'colorwizard-library', formatVersion: 99, library: emptyLibrary() }), 'newer-version'],
    ['no format version', JSON.stringify({ format: 'colorwizard-library', library: emptyLibrary() }), 'damaged'],
    ['format version 0', JSON.stringify({ format: 'colorwizard-library', formatVersion: 0, library: emptyLibrary() }), 'damaged'],
    ['a missing library', JSON.stringify({ format: 'colorwizard-library', formatVersion: 1 }), 'damaged'],
    ['a damaged library', JSON.stringify({ format: 'colorwizard-library', formatVersion: 1, library: { version: 2, colors: [{ id: 'x', hex: 'red' }] } }), 'damaged'],
    ['a color in an unknown collection', JSON.stringify({ format: 'colorwizard-library', formatVersion: 1, library: { ...lib, collections: [] } }), 'damaged'],
  ])('refuses %s whole', (_name, text, problem) => {
    expect(parseBackup(text)).toEqual({ ok: false, problem })
  })

  it('refuses a file that is too large before parsing it', () => {
    expect(parseBackup('x'.repeat(MAX_BACKUP_BYTES + 1))).toEqual({ ok: false, problem: 'too-large' })
  })
})

describe('mergeLibraries', () => {
  it('restores into an empty library exactly, collections included', () => {
    const file = library([{ hex: '#C45C3E', id: 'a', at: 5, note: 'roof', inCollections: ['k1'] }, { hex: '#397DA8', id: 'b', at: 6 }], [['k1', 'Roof']])
    const { library: merged, report } = mergeLibraries(emptyLibrary(), file, makeId)
    expect(merged).toEqual(file)
    expect(report).toEqual({ added: 2, updated: 0, kept: 0, collectionsAdded: 1, collectionsSkipped: 0 })
  })

  it('imports the same file twice with no change', () => {
    const file = library([{ hex: '#C45C3E', id: 'a', at: 5, inCollections: ['k1'] }], [['k1', 'Roof']])
    const once = mergeLibraries(emptyLibrary(), file, makeId).library
    const twice = mergeLibraries(once, file, makeId)
    expect(twice.library).toEqual(once)
    expect(nothingToImport(twice.report)).toBe(true)
    expect(twice.report.kept).toBe(1)
  })

  it('adds what is new and never removes what is only here', () => {
    const here = library([{ hex: '#111111', id: 'h', at: 1 }])
    const file = library([{ hex: '#222222', id: 'f', at: 2 }])
    const { library: merged, report } = mergeLibraries(here, file, makeId)
    expect(merged.colors.map(c => c.hex)).toEqual(['#111111', '#222222'])
    expect(report).toMatchObject({ added: 1, updated: 0, kept: 0 })
  })

  it('lets the newer version of a color win whole, keeping your id and the union of collections', () => {
    const here = library([{ hex: '#C45C3E', id: 'mine', at: 5, note: 'old note', inCollections: ['k1'] }], [['k1', 'Roof']])
    const file = library([{ hex: '#C45C3E', id: 'theirs', at: 9, note: 'new note', inCollections: ['k9'] }], [['k9', 'Walls']])
    const { library: merged, report } = mergeLibraries(here, file, makeId)
    expect(report).toMatchObject({ added: 0, updated: 1, kept: 0, collectionsAdded: 1 })
    expect(merged.colors).toHaveLength(1)
    expect(merged.colors[0]).toMatchObject({ id: 'mine', note: 'new note', updatedAt: 9 })
    const names = merged.colors[0].collectionIds.map(id => merged.collections.find(c => c.id === id)!.name).sort()
    expect(names).toEqual(['Roof', 'Walls'])
  })

  it('keeps your version when it is newer, or equally recent', () => {
    const here = library([{ hex: '#C45C3E', id: 'mine', at: 9, note: 'mine' }, { hex: '#397DA8', id: 'tie', at: 4, note: 'mine too' }])
    const file = library([{ hex: '#C45C3E', id: 'theirs', at: 5, note: 'theirs' }, { hex: '#397DA8', id: 'tie2', at: 4, note: 'theirs too' }])
    const { library: merged, report } = mergeLibraries(here, file, makeId)
    expect(merged).toEqual(here)
    expect(report).toMatchObject({ added: 0, updated: 0, kept: 2 })
  })

  it('matches collections by name ignoring case, and does not duplicate them', () => {
    const here = library([{ hex: '#111111', id: 'h', at: 1 }], [['k1', 'Roof']])
    const file = library([{ hex: '#222222', id: 'f', at: 2, inCollections: ['z'] }], [['z', 'ROOF']])
    const { library: merged, report } = mergeLibraries(here, file, makeId)
    expect(merged.collections.map(c => c.name)).toEqual(['Roof'])
    expect(merged.colors.find(c => c.hex === '#222222')!.collectionIds).toEqual(['k1'])
    expect(report.collectionsAdded).toBe(0)
  })

  it('gives an imported color a new id when its id is already used here for something else', () => {
    const here = library([{ hex: '#111111', id: 'same', at: 1 }])
    const file = library([{ hex: '#222222', id: 'same', at: 2 }])
    const { library: merged } = mergeLibraries(here, file, makeId)
    expect(new Set(merged.colors.map(c => c.id)).size).toBe(2)
    expect(merged.colors[0].id).toBe('same')
  })

  it('does the same for a collection id that is already taken', () => {
    const here = library([{ hex: '#111111', id: 'h', at: 1 }], [['k1', 'Roof']])
    const file = library([{ hex: '#222222', id: 'f', at: 2, inCollections: ['k1'] }], [['k1', 'Walls']])
    const { library: merged } = mergeLibraries(here, file, makeId)
    expect(merged.collections.map(c => c.name)).toEqual(['Roof', 'Walls'])
    expect(new Set(merged.collections.map(c => c.id)).size).toBe(2)
    const walls = merged.collections.find(c => c.name === 'Walls')!
    expect(merged.colors.find(c => c.hex === '#222222')!.collectionIds).toEqual([walls.id])
  })

  it('stops at the collection limit but still imports the colors', () => {
    let here = emptyLibrary()
    for (let i = 0; i < MAX_COLLECTIONS; i++) here = createCollection(here, { id: `k${i}`, name: `Group ${i}`, now: i }).library
    const file = library([{ hex: '#222222', id: 'f', at: 2, inCollections: ['x'] }], [['x', 'One too many']])
    const { library: merged, report } = mergeLibraries(here, file, makeId)
    expect(merged.collections).toHaveLength(MAX_COLLECTIONS)
    expect(report).toMatchObject({ added: 1, collectionsAdded: 0, collectionsSkipped: 1 })
    expect(merged.colors[0].collectionIds).toEqual([])
  })

  it('always produces a library the app can read back, and never changes its inputs', () => {
    const here = library([{ hex: '#C45C3E', id: 'a', at: 5, inCollections: ['k1'] }, { hex: '#111111', id: 'h', at: 1 }], [['k1', 'Roof']])
    const file = library([{ hex: '#C45C3E', id: 'b', at: 9, inCollections: ['k2'] }, { hex: '#222222', id: 'c', at: 3 }], [['k2', 'Walls'], ['k3', 'Roof']])
    const hereBefore = JSON.stringify(here)
    const fileBefore = JSON.stringify(file)
    const { library: merged } = mergeLibraries(here, file, makeId)
    expect(parseLibrary(JSON.stringify(merged))).toEqual(merged)
    expect(JSON.stringify(here)).toBe(hereBefore)
    expect(JSON.stringify(file)).toBe(fileBefore)
  })
})

describe('describeMerge', () => {
  const file = { colors: 3, collections: 1 }
  it('says what will be added, replaced and left alone, and that nothing is deleted', () => {
    const text = describeMerge({ added: 2, updated: 1, kept: 1, collectionsAdded: 1, collectionsSkipped: 0 }, file)
    expect(text).toBe('This file has 3 colors and 1 collection. Importing will add 2 new colors, replace 1 color with the file’s newer version and add 1 collection. 1 color you already have stays as it is. Nothing is deleted.')
  })
  it('uses singular and plural forms', () => {
    expect(describeMerge({ added: 1, updated: 0, kept: 2, collectionsAdded: 0, collectionsSkipped: 0 }, { colors: 3, collections: 0 }))
      .toBe('This file has 3 colors and 0 collections. Importing will add 1 new color. 2 colors you already have stay as they are. Nothing is deleted.')
  })
  it('explains skipped collections', () => {
    expect(describeMerge({ added: 1, updated: 0, kept: 0, collectionsAdded: 0, collectionsSkipped: 2 }, file)).toContain('2 collections can’t be added')
  })

  it('says what pieces it adds, and still that nothing is deleted', () => {
    const none = { added: 0, updated: 0, kept: 0, collectionsAdded: 0, collectionsSkipped: 0 }
    expect(describeMerge(none, { colors: 0, collections: 0, pieces: 1 }, { piecesAdded: 1, spotsAdded: 3 }))
      .toBe('This file has 0 colors, 0 collections and 1 piece. Importing will add 1 piece and 3 thread spots. Nothing is deleted.')
    expect(describeMerge({ ...none, added: 2 }, { ...file, pieces: 2 }, { piecesAdded: 0, spotsAdded: 1, labelsAdded: 2, correctionsAdded: 1 }))
      .toBe('This file has 3 colors, 1 collection and 2 pieces. Importing will add 2 new colors, add 1 thread spot, fill in 2 missing labels and add 1 color correction. Nothing is deleted.')
    expect(describeMerge(none, { ...file, pieces: 1 }, { piecesAdded: 0, spotsAdded: 0 })).toContain('Importing will change nothing.')
  })
})

describe('what the library says afterwards', () => {
  const report = { added: 2, updated: 0, kept: 0, collectionsAdded: 1, collectionsSkipped: 0 }
  it('counts what was imported', () => {
    const nothing = { piecesAdded: 0, spotsAdded: 0, labelsAdded: 0, correctionsAdded: 0 }
    expect(describeImported(report, nothing)).toBe('Imported: 2 added, 0 updated, 1 collection added.')
    expect(describeImported(report, { ...nothing, piecesAdded: 1, spotsAdded: 3 })).toBe('Imported: 2 added, 0 updated, 1 collection added. For pieces: 1 piece and 3 thread spots added.')
    expect(describeImported({ ...report, added: 0, collectionsAdded: 0 }, { ...nothing, labelsAdded: 1, correctionsAdded: 1 }))
      .toBe('Imported for pieces: 1 label filled in, 1 color correction added.')
  })

  it('says what a download has, and what could not be read', () => {
    const all = { colors: 2, pieces: 0, colorsReadable: true, piecesReadable: true }
    expect(describeDownload('f.json', all)).toBe('Downloaded f.json. It has 2 colors, their notes and collections. Pictures aren’t included.')
    expect(describeDownload('f.json', { ...all, pieces: 1 })).toBe('Downloaded f.json. It has 2 colors, their notes and collections, and 1 piece with its threads. Pictures aren’t included.')
    expect(describeDownload('f.json', { ...all, colors: 0, pieces: 2 })).toBe('Downloaded f.json. It has 2 pieces with their threads. Pictures aren’t included.')
    expect(describeDownload('f.json', { ...all, piecesReadable: false })).toContain('Saved pieces couldn’t be read, so they couldn’t be included. Pictures')
    expect(describeDownload('f.json', { ...all, colors: 0, pieces: 1, colorsReadable: false })).toContain('Saved colors couldn’t be read, so they couldn’t be included. Pictures')
  })
})

describe('importInOrder', () => {
  const run = (pieces: boolean, library: boolean, takeBack: boolean) => {
    const calls: string[] = []
    const step = (name: string, result: boolean) => () => { calls.push(name); return result }
    return [importInOrder(step('pieces', pieces), step('library', library), step('back', takeBack)), ...calls]
  }
  it('saves pieces, then colors, and takes the pieces back when the colors fail', () => {
    expect(run(true, true, true)).toEqual(['saved', 'pieces', 'library'])
    expect(run(false, true, true)).toEqual(['failed', 'pieces'])
    expect(run(true, false, true)).toEqual(['failed', 'pieces', 'library', 'back'])
    expect(run(true, false, false)).toEqual(['partly', 'pieces', 'library', 'back'])
  })
})
