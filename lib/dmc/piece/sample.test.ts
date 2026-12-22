import { describe, expect, it } from 'vitest'
import { centeredCrop } from '@/lib/paint/canvasSetup'
import { emptyPiece, recordChoice } from './piece'
import { matchedColor, spotOnPicture, type PictureSample } from './sample'

const picture = { width: 1600, height: 800 }
const red = { hex: '#A5192E', rgb: { r: 0xa5, g: 0x19, b: 0x2e } }
const clicked = (x: number, y: number, on = picture): PictureSample => ({ color: red, point: { x, y, on } })
const correction = { fabric: '#F2ECE7', black: null }

describe('matchedColor', () => {
  it('takes the cast out of a color read from the picture only', () => {
    expect(matchedColor(clicked(400, 200), correction).hex).not.toBe(red.hex)
    expect(matchedColor(clicked(400, 200), null)).toBe(red)
    expect(matchedColor({ color: red, point: null }, correction)).toBe(red)
  })
})

describe('spotOnPicture', () => {
  it('gives the place as a share of the picture', () => {
    expect(spotOnPicture(clicked(400, 200), picture, null)).toEqual({ x: 0.25, y: 0.25, hex: '#A5192E' })
  })

  it('has no place for a typed or saved color', () => {
    expect(spotOnPicture({ color: red, point: null }, picture, null)).toBeNull()
  })

  it('records the color as sampled while a correction is on', () => {
    const sample = clicked(400, 200)
    const matched = matchedColor(sample, correction)
    const thread = { number: '304', name: 'Red Medium', hex: matched.hex, colorConfidence: 'measured' as const }
    const piece = recordChoice(emptyPiece('key', 'Poppies', 1), thread, { ...spotOnPicture(sample, picture, null)!, id: 'a', at: 2 })
    expect(piece.threads[0].spots[0].hex).toBe('#A5192E')
    expect(matched.hex).not.toBe('#A5192E')
  })

  it('places a sample from the painting crop on the whole picture', () => {
    // A 24 x 30 canvas uses the middle 640 of these 1600 pixels.
    const crop = centeredCrop(picture, { width: 24, height: 30 })
    expect(crop).toEqual({ x: 480, y: 0, width: 640, height: 800 })
    const cropped = { width: 640, height: 800 }
    expect(spotOnPicture(clicked(320, 400, cropped), picture, crop)).toMatchObject({ x: 0.5, y: 0.5 })
    expect(spotOnPicture(clicked(0, 0, cropped), picture, crop)).toMatchObject({ x: 0.3, y: 0 })
    // Clicked on the whole picture, as Thread does, while a crop is locked.
    expect(spotOnPicture(clicked(400, 200), picture, crop)).toMatchObject({ x: 0.25, y: 0.25 })
  })
})
