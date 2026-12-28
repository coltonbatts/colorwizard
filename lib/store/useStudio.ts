'use client'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { safeStorage } from './storage'
import type { Trial } from '../paint/living'
import type { PaletteColor } from '../types/palette'
type Studio = {
  trials: Trial[]
  materials: { id: string; kind: string; name: string; note: string }[]
  tubes: PaletteColor[]
  notes: Record<string, string>
}
export const useStudio = create<Studio>()(
  persist((): Studio => ({ trials: [], materials: [], tubes: [], notes: {} }), {
    name: 'colorwizard-living-v1',
    storage: safeStorage,
  }),
)
