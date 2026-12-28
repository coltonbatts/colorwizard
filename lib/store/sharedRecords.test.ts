import { describe, it, expect } from 'vitest'
import { mergeRows, mergeNotes, EditConflict } from './sharedRecords'
describe('shared studio records', () => {
  const a = { id: 'a', note: 'a' },
    b = { id: 'b', note: 'b' },
    c = { id: 'c', note: 'c' }
  const wet = { ...a, note: 'wet' },
    dry = { ...a, note: 'dry' }
  it('keeps both additions ahead of older measurements', () => {
    expect(mergeRows([a], [b, a], [c, a])).toEqual([b, c, a])
  })
  it('keeps deletions and unrelated edits from either tab', () => {
    expect(mergeRows([a, b], [wet, b], [a])).toEqual([wet])
    expect(mergeRows([a, b], [a], [c, wet, b])).toEqual([c, wet])
  })
  it('asks before overwriting edits or restoring deleted trials', () => {
    expect(() => mergeRows([a], [wet], [dry])).toThrow(EditConflict)
    expect(() => mergeRows([a], [wet], [])).toThrow(EditConflict)
    expect(mergeRows([a], [wet], [c, dry], 'mine')).toEqual([c, wet])
    expect(mergeRows([a], [b, wet], [], 'theirs')).toEqual([b])
    expect(mergeRows([a], [wet], [wet])).toEqual([wet])
  })
  it('resolves only conflicting tube notes', () => {
    expect(() => mergeNotes({}, { a: 'wet' }, { a: 'dry' })).toThrow(
      EditConflict,
    )
    expect(
      mergeNotes(
        { d: 'old' },
        { a: 'wet', b: 'keep' },
        { a: 'dry', c: 'keep', d: 'old' },
        'theirs',
      ),
    ).toEqual({ a: 'dry', b: 'keep', c: 'keep' })
  })
})
