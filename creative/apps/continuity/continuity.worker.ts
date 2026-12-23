import { expose, transfer } from 'comlink'
import { downscale, fitWithin } from '../../../lib/creative-engine/raster'
import type { PixelBuffer } from '../../../lib/creative-engine/types'
import { compareFrames, measureBase, refineAlignment, type Aligned, type Alignment, type BaseStats } from './continuity'

let reference: PixelBuffer | null = null
let comparison: PixelBuffer | null = null
let working: { side: number; picture: PixelBuffer } | null = null

function both(side: number) {
  if (!reference || !comparison) throw new Error('Open both frames first.')
  if (working?.side !== side) {
    const size = fitWithin(reference.width, reference.height, side)
    working = { side, picture: downscale(reference, size.width, size.height) }
  }
  return { a: working.picture, b: comparison }
}

const api = {
  open(which: 'reference' | 'comparison', buffer: PixelBuffer): void {
    if (which === 'reference') {
      reference = buffer
      working = null
    } else comparison = buffer
  },
  compare(side: number, alignment: Alignment): { reference: PixelBuffer; aligned: Aligned; base: BaseStats } {
    const { a, b } = both(side)
    const aligned = compareFrames(a, b, alignment)
    const c = aligned.comparison
    return transfer({ reference: a, aligned, base: measureBase(a, aligned) }, [aligned.picture.data.buffer, c.valid.buffer, c.deltaL.buffer, c.deltaE.buffer, c.lightRatio.buffer] as ArrayBuffer[])
  },
  refine(alignment: Alignment) {
    const { a, b } = both(512)
    return refineAlignment(a, b, alignment)
  },
}

export type ContinuityApi = typeof api
expose(api)
