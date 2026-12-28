'use client'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { sharedRecords, mergeNotes, mergeRows } from './sharedRecords'
import type { Trial } from '../paint/living'
import type { PaletteColor } from '../types/palette'
type Studio = {
  trials: Trial[]
  materials: { id: string; kind: string; name: string; note: string }[]
  tubes: PaletteColor[]
  notes: Record<string, string>
}
const empty: Studio = { trials: [], materials: [], tubes: [], notes: {} }
export const studioSync = sharedRecords(
  'colorwizard-living-v1',
  empty,
  (s) =>
    !!s &&
    Array.isArray(s.trials) &&
    Array.isArray(s.materials) &&
    Array.isArray(s.tubes) &&
    !!s.notes &&
    typeof s.notes === 'object',
  (base, mine, theirs, choice) => ({
    trials: mergeRows(base.trials, mine.trials, theirs.trials, choice),
    materials: mergeRows(
      base.materials,
      mine.materials,
      theirs.materials,
      choice,
    ),
    tubes: mergeRows(base.tubes, mine.tubes, theirs.tubes, choice),
    notes: mergeNotes(base.notes, mine.notes, theirs.notes, choice),
  }),
)
export const useStudio = create<Studio>()(
  persist((): Studio => empty, {
    name: 'colorwizard-living-v1',
    storage: studioSync.storage,
  }),
)
