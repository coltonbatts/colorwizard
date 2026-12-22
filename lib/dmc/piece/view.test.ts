import { describe, expect, it } from 'vitest'
import { anySpotInView, spotOnStage } from './view'

const picture = { width: 800, height: 400 }
const stage = { width: 300, height: 200 }

describe('spotOnStage', () => {
  it('is the middle of the pixel that was clicked', () => {
    expect(spotOnStage({ x: 0.5, y: 0.25 }, picture, { x: -100, y: 20, scale: 2 })).toEqual({ x: 701, y: 221 })
  })
})

describe('anySpotInView', () => {
  // Zoomed in on the picture's top left corner: 150 x 100 of its pixels are on the stage.
  const view = { x: 0, y: 0, scale: 2 }

  it('needs only one spot on the stage', () => {
    expect(anySpotInView([{ x: 0.9, y: 0.9 }, { x: 0.1, y: 0.1 }], picture, view, stage)).toBe(true)
  })

  it('is false when every spot is past an edge', () => {
    expect(anySpotInView([{ x: 0.5, y: 0.1 }, { x: 0.1, y: 0.5 }], picture, view, stage)).toBe(false)
    expect(anySpotInView([{ x: 0.1, y: 0.1 }], picture, { x: -400, y: 0, scale: 2 }, stage)).toBe(false)
    expect(anySpotInView([{ x: 0.1, y: 0.1 }], picture, { x: 0, y: -300, scale: 2 }, stage)).toBe(false)
    expect(anySpotInView([], picture, view, stage)).toBe(false)
  })
})
