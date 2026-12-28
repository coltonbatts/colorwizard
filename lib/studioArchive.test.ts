import { describe, expect, it } from 'vitest'
import {
  checkRecords,
  decodeArchive,
  encodeArchive,
  living,
  writeVerified,
} from './studioArchive'
import { LIBRARY_KEY } from './colorLibrary'
import { PIECES_KEY } from './dmc/piece/storage'

const state = { materials: [], trials: [], tubes: [], notes: { white: 'warm' } }
const records = { [living]: JSON.stringify({ state, version: 0 }) }
describe('portable studio', () => {
  it('checks integrity and accepts only the supported storage inventory', async () => {
    const text = await encodeArchive(records, {})
    expect((await decodeArchive(text)).records).toEqual(records)
    await expect(decodeArchive(text.replace('warm', 'cold'))).rejects.toThrow()
    expect(() => checkRecords({ 'unrelated-key': '{}' })).toThrow()
    expect(() =>
      checkRecords({
        [living]: JSON.stringify({
          state: { ...state, trials: [{ id: 'broken' }] },
        }),
      }),
    ).toThrow()
  })
  it('rejects missing originals even with a fresh checksum', async () => {
    const piece = {
      pictureKey: 'a'.repeat(64),
      pictureName: 'a.png',
      correction: null,
      correctionOn: false,
      threads: [],
      createdAt: 1,
      updatedAt: 2,
    }
    const text = await encodeArchive(
      { [PIECES_KEY]: JSON.stringify({ version: 1, pieces: [piece] }) },
      {},
    )
    await expect(decodeArchive(text)).rejects.toThrow()
  })
  it.each([1, 2])(
    'opens legacy library version %i without clearing existing sections',
    async (formatVersion) => {
      const library = {
        version: 2,
        colors: [],
        collections: [{ id: 'a', name: 'Roof', createdAt: 1 }],
      }
      const archive = await decodeArchive(
        JSON.stringify({
          format: 'colorwizard-library',
          formatVersion,
          library,
          pieces: { version: 1, pieces: [] },
        }),
      )
      expect(archive.legacy).toBe(true)
      expect(Object.keys(archive.records)).toEqual([LIBRARY_KEY])
    },
  )
  it.each(['throw', 'ignore'])(
    'rolls back inserts and overwrites when writes %s',
    (mode) => {
      const data = new Map([['old', 'previous']])
      const storage = {
        getItem: (k: string) => data.get(k) ?? null,
        removeItem: (k: string) => data.delete(k),
        setItem: (k: string, v: string) => {
          if (k !== 'full') data.set(k, v)
          else if (mode === 'throw') throw Error('Quota')
        },
      } as unknown as Storage
      expect(() =>
        writeVerified(storage, { old: 'new', added: 'new', full: 'rejected' }),
      ).toThrow()
      expect([...data]).toEqual([['old', 'previous']])
    },
  )
})
