import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { srgb8ToOklab } from '@/lib/paint/plan/color'
import type { RGB } from './brush'
import {
  BLACK_TARGET, blackProblem, clearBlack, clearFabric, correctColor, correctLightnessRange, FABRIC_TARGET, fabricProblem, setCorrectionOn, tapBlack, tapFabric,
} from './correction'
import { emptyPiece } from './piece'

const rgb = (hex: string): RGB => ({
  r: parseInt(hex.slice(1, 3), 16),
  g: parseInt(hex.slice(3, 5), 16),
  b: parseInt(hex.slice(5, 7), 16),
})
const catalog = JSON.parse(readFileSync(path.join(process.cwd(), 'public/data/dmc-floss.json'), 'utf8')) as { number: string; hex: string }[]
const LIGHTER = 'Pick a lighter spot. This works with white or pale fabric.'
const DARKER = 'Pick a darker spot. Black has to be darker than the fabric.'

describe('color correction', () => {
  it('uses the catalog colors of White and 310', () => {
    expect(FABRIC_TARGET).toBe(catalog.find((thread) => thread.number === 'White')?.hex)
    expect(BLACK_TARGET).toBe(catalog.find((thread) => thread.number === '310')?.hex)
  })

  it('lands the two taps on their targets', () => {
    const c = { fabric: '#F2ECE7', black: '#161B13' }
    expect(correctColor(rgb('#F2ECE7'), c)).toEqual(rgb('#EAEBEB'))
    expect(correctColor(rgb('#161B13'), c)).toEqual(rgb('#232228'))
  })

  it('only scales when there is no black tap', () => {
    const c = { fabric: '#F2ECE7', black: null }
    expect(correctColor(rgb('#F2ECE7'), c)).toEqual(rgb('#EAEBEB'))
    expect(correctColor(rgb('#000000'), c)).toEqual(rgb('#000000'))
  })

  it('returns the same color with no correction', () => {
    expect(correctColor(rgb('#A34628'), null)).toEqual(rgb('#A34628'))
  })

  it('stays inside the screen’s range', () => {
    const c = { fabric: '#A0B0C0', black: '#202830' }
    expect(correctColor(rgb('#FFFFFF'), c)).toEqual(rgb('#FFFFFF'))
    expect(correctColor(rgb('#000000'), { fabric: '#F2ECE7', black: '#302010' })).toEqual({ r: 0, g: expect.any(Number), b: expect.any(Number) })
  })

  it('leaves a channel alone when the taps cannot scale it', () => {
    // Refused as taps, but a stored piece only promises valid colors.
    expect(correctColor(rgb('#A34628'), { fabric: '#FFFF00', black: null }).b).toBe(0x28)
    expect(correctColor(rgb('#A34628'), { fabric: '#F2EC10', black: '#101010' }).b).toBe(0x28)
  })

  it('refuses taps that cannot work', () => {
    expect(fabricProblem('#333333')).toBe(LIGHTER)
    expect(blackProblem('#FFFFFF', '#F2ECE7')).toBe(DARKER)
    expect(fabricProblem('#F2ECE7')).toBeNull()
    expect(blackProblem('#161B13', '#F2ECE7')).toBeNull()
  })

  it('refuses a fabric with an empty channel and a black that is not below the fabric in every channel', () => {
    expect(fabricProblem('#FFFF00')).toBe(LIGHTER)
    // Dark enough overall, but its blue is above the fabric's.
    expect(blackProblem('#101060', '#FFFF50')).toBe(DARKER)
  })
})

describe('correctLightnessRange', () => {
  const L = (hex: string) => {
    const { r, g, b } = rgb(hex)
    return srgb8ToOklab(r, g, b)[0]
  }
  const range = { min: L('#161B13'), max: L('#F2ECE7') }

  it('leaves the range as it is with no correction', () => {
    expect(correctLightnessRange(range, null)).toBe(range)
  })

  it('moves the taps’ lightness to the targets’', () => {
    const corrected = correctLightnessRange(range, { fabric: '#F2ECE7', black: '#161B13' })
    expect(Math.abs(corrected.min - L(BLACK_TARGET))).toBeLessThan(0.01)
    expect(Math.abs(corrected.max - L(FABRIC_TARGET))).toBeLessThan(0.01)
  })

  it('keeps the range valid when the correction would flatten it', () => {
    // Both ends are brighter than the fabric, so both would clip to white.
    const bright = { min: 0.95, max: 1 }
    expect(correctLightnessRange(bright, { fabric: '#909090', black: null })).toBe(bright)
  })
})

describe('correction taps on a piece', () => {
  const start = () => emptyPiece('key', 'Poppies', 1)
  const both = () => tapBlack(tapFabric(start(), '#F2ECE7', 2), '#161B13', 3)

  it('turns the correction on and keeps the colors as sampled', () => {
    expect(both()).toMatchObject({ correction: { fabric: '#F2ECE7', black: '#161B13' }, correctionOn: true, updatedAt: 3 })
    const off = setCorrectionOn(both(), false, 4)
    expect(off).toMatchObject({ correction: { fabric: '#F2ECE7', black: '#161B13' }, correctionOn: false, updatedAt: 4 })
    expect(tapBlack(off, '#101010', 5).correctionOn).toBe(true)
  })

  it('needs the fabric before the black', () => {
    const piece = start()
    expect(tapBlack(piece, '#161B13', 2)).toBe(piece)
    expect(setCorrectionOn(piece, true, 2)).toBe(piece)
  })

  it('keeps the black when the fabric is redone, unless it no longer works', () => {
    expect(tapFabric(both(), '#EEEEEE', 4).correction).toEqual({ fabric: '#EEEEEE', black: '#161B13' })
    const blueBlack = tapBlack(tapFabric(start(), '#F2ECE7', 2), '#101060', 3)
    expect(tapFabric(blueBlack, '#FFFF50', 4).correction).toEqual({ fabric: '#FFFF50', black: null })
  })

  it('clears the black alone, and both with the fabric', () => {
    expect(clearBlack(both(), 4)).toMatchObject({ correction: { fabric: '#F2ECE7', black: null }, correctionOn: true, updatedAt: 4 })
    expect(clearFabric(both(), 4)).toMatchObject({ correction: null, correctionOn: false, updatedAt: 4 })
    const piece = start()
    expect(clearBlack(piece, 4)).toBe(piece)
    expect(clearFabric(piece, 4)).toBe(piece)
  })
})
