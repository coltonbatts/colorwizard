import { describe, expect, it } from 'vitest'
import {
  angleStep, clampCamera, fitCamera, lineOnStage, normalizeAngle, pictureToStage, placeAt, settledAngle, stageToPicture, turnAbout, turnedSize, zoomAbout,
  type Camera, type Point,
} from './camera'

const ANGLES = [0, 1, 37, 45, 89.5, 90, 135, 180, 211.25, 270, 359, -30, 765]
const picture = { width: 800, height: 500 }
const stage = { width: 390, height: 552 }
const middle = { x: stage.width / 2, y: stage.height / 2 }
const at = (angle: number): Camera => ({ x: -130, y: 42, scale: 2.5, angle })

function near(actual: Point, expected: Point, digits = 8) {
  expect(actual.x).toBeCloseTo(expected.x, digits)
  expect(actual.y).toBeCloseTo(expected.y, digits)
}

const corners = (camera: Camera) => [[0, 0], [picture.width, 0], [picture.width, picture.height], [0, picture.height]]
  .map(([x, y]) => pictureToStage(camera, { x, y }))

describe('picture and stage', () => {
  it('is plain scale and offset when upright', () => {
    expect(pictureToStage({ x: 10, y: 20, scale: 2, angle: 0 }, { x: 5, y: 7 })).toEqual({ x: 20, y: 34 })
    expect(stageToPicture({ x: 10, y: 20, scale: 2, angle: 0 }, { x: 20, y: 34 })).toEqual({ x: 5, y: 7 })
  })

  it('turns clockwise on screen, with no rounding dust at quarter turns', () => {
    const camera = { x: 0, y: 0, scale: 1, angle: 90 }
    expect(pictureToStage(camera, { x: 10, y: 0 }).y).toBe(10)
    expect(pictureToStage(camera, { x: 10, y: 0 }).x).toBeCloseTo(0, 15)
    expect(pictureToStage({ ...camera, angle: 180 }, { x: 10, y: 4 })).toEqual({ x: -10, y: -4 })
    expect(pictureToStage({ ...camera, angle: -90 }, { x: 10, y: 4 })).toEqual({ x: 4, y: -10 })
  })

  it.each(ANGLES)('comes back to the same picture point at %s°', (angle) => {
    near(stageToPicture(at(angle), pictureToStage(at(angle), { x: 123.4, y: 456.7 })), { x: 123.4, y: 456.7 })
  })

  it.each(ANGLES)('moves the picture exactly as far as the finger at %s°', (angle) => {
    const before = pictureToStage(at(angle), { x: 60, y: 70 })
    const moved = pictureToStage({ ...at(angle), x: at(angle).x + 12, y: at(angle).y - 9 }, { x: 60, y: 70 })
    near(moved, { x: before.x + 12, y: before.y - 9 })
  })
})

describe('zoomAbout', () => {
  it.each(ANGLES)('keeps what is under the pointer at %s°', (angle) => {
    const pointer = { x: 90, y: 410 }
    const next = zoomAbout(at(angle), 6, pointer)
    expect(next.scale).toBe(6)
    expect(next.angle).toBe(angle)
    near(stageToPicture(next, pointer), stageToPicture(at(angle), pointer))
  })

  it('carries what was between the fingers to where they are now', () => {
    const next = zoomAbout(at(37), 4, { x: 100, y: 100 }, { x: 160, y: 130 })
    near(stageToPicture(next, { x: 160, y: 130 }), stageToPicture(at(37), { x: 100, y: 100 }))
  })
})

describe('turnAbout', () => {
  it.each(ANGLES)('keeps the middle and the zoom turning to %s°', (angle) => {
    const next = turnAbout(at(20), angle, middle)
    expect(next.angle).toBe(angle)
    expect(next.scale).toBe(2.5)
    near(stageToPicture(next, middle), stageToPicture(at(20), middle))
  })

  it('comes back to where it was after many small steps around', () => {
    let camera = at(0)
    for (let step = 1; step <= 720; step++) camera = turnAbout(camera, step, middle)
    near(camera, at(0), 6)
  })
})

describe('placeAt', () => {
  it.each(ANGLES)('puts a picture point on a stage point at %s°', (angle) => {
    near(pictureToStage(placeAt(3, angle, { x: 200, y: 100 }, middle), { x: 200, y: 100 }), middle)
  })
})

describe('fitCamera', () => {
  it('is the upright fit it always was', () => {
    const fit = fitCamera(picture, stage, 12, 0)
    expect(fit.scale).toBe(Math.min(366 / 800, 528 / 500))
    near(fit, { x: (390 - 800 * fit.scale) / 2, y: (552 - 500 * fit.scale) / 2 }, 10)
  })

  it.each(ANGLES)('shows the whole picture, centered and as large as it can be, at %s°', (angle) => {
    const fit = fitCamera(picture, stage, 12, angle)
    const xs = corners(fit).map((p) => p.x), ys = corners(fit).map((p) => p.y)
    const spare = [Math.min(...xs) - 12, Math.min(...ys) - 12, 390 - 12 - Math.max(...xs), 552 - 12 - Math.max(...ys)]
    for (const room of spare) expect(room).toBeGreaterThan(-1e-6)
    expect(Math.min(...spare)).toBeCloseTo(0, 6)
    near(stageToPicture(fit, middle), { x: 400, y: 250 })
  })

  it('survives a stage with no room', () => {
    expect(fitCamera(picture, { width: 0, height: 0 }, 12, 45).scale).toBeGreaterThan(0)
  })
})

describe('turnedSize', () => {
  it('is the box around the turned picture', () => {
    expect(turnedSize(picture, 0)).toEqual(picture)
    expect(turnedSize(picture, 90)).toEqual({ width: 500, height: 800 })
    expect(turnedSize({ width: 10, height: 10 }, 45).width).toBeCloseTo(Math.SQRT2 * 10, 10)
  })
})

describe('clampCamera', () => {
  it.each(ANGLES)('leaves a view alone while the picture is under the middle at %s°', (angle) => {
    const camera = placeAt(3, angle, { x: 1, y: 499 }, middle)
    expect(clampCamera(camera, picture, stage)).toEqual(camera)
  })

  it.each(ANGLES)('brings a lost picture back to its nearest edge at %s°', (angle) => {
    const next = clampCamera(placeAt(3, angle, { x: 900, y: -40 }, middle), picture, stage)
    near(stageToPicture(next, middle), { x: 800, y: 0 })
    expect([next.scale, next.angle]).toEqual([3, angle])
  })
})

describe('angles', () => {
  it('names every angle once, from 0 up to 360', () => {
    expect([0, 360, -90, 725, 359.5].map(normalizeAngle)).toEqual([0, 0, 270, 5, 359.5])
    expect(Object.is(normalizeAngle(-360), 0)).toBe(true)
  })

  it('counts the short way across the seam', () => {
    expect(angleStep(350, 10)).toBe(20)
    expect(angleStep(10, 350)).toBe(-20)
    expect(angleStep(-179, 179)).toBe(-2)
    expect(angleStep(30, 30)).toBe(0)
  })

  it('adds up over several turns either way', () => {
    // What atan2 reports for a finger going around: always between -180 and 180.
    const finger = (degrees: number) => Math.atan2(Math.sin(degrees * Math.PI / 180), Math.cos(degrees * Math.PI / 180)) * 180 / Math.PI
    for (const direction of [1, -1]) {
      let total = 0
      for (let d = 0; d < 1000; d += 25) total += angleStep(finger(100 + direction * d), finger(100 + direction * (d + 25)))
      expect(total).toBeCloseTo(direction * 1000, 8)
    }
  })

  it('settles only within a few degrees of a quarter turn', () => {
    expect([3.9, -4, 87, 93.5, 177, 268, 358].map(settledAngle)).toEqual([0, 0, 90, 90, 180, 270, 360])
    expect([5, 45, 84.9, 95, 200.3, 355].map(settledAngle)).toEqual([5, 45, 84.9, 95, 200.3, 355])
  })
})

describe('lineOnStage', () => {
  it('is the visible part of an upright line across the picture', () => {
    expect(lineOnStage({ x: 50, y: -100, scale: 1, angle: 0 }, 60, 500, stage, 16)).toEqual({ x: 110, y: 200, length: 400 })
    expect(lineOnStage({ x: 50, y: 20, scale: 1, angle: 0 }, 60, 500, stage, 16)).toEqual({ x: 110, y: 270, length: 500 })
  })

  it('forgives a line just past the side, and drops one further out', () => {
    expect(lineOnStage({ x: -70, y: 0, scale: 1, angle: 0 }, 60, 500, stage, 16)?.x).toBe(-10)
    expect(lineOnStage({ x: -80, y: 0, scale: 1, angle: 0 }, 60, 500, stage, 16)).toBeNull()
    expect(lineOnStage({ x: 0, y: 600, scale: 1, angle: 0 }, 60, 500, stage, 16)).toBeNull()
  })

  it('follows a quarter turn', () => {
    // The picture's x axis points down and its y axis to the left.
    const line = lineOnStage({ x: 380, y: 10, scale: 1, angle: 90 }, 60, 300, stage, 16)!
    near(line, { x: 230, y: 70 })
    expect(line.length).toBeCloseTo(300, 8)
  })

  it.each(ANGLES)('has its middle on the line and its ends on the stage at %s°', (angle) => {
    const camera = placeAt(4, angle, { x: 300, y: 200 }, middle)
    const line = lineOnStage(camera, 310, 500, stage, 0)!
    const onPicture = stageToPicture(camera, line)
    expect(onPicture.x).toBeCloseTo(310, 6)
    for (const end of [-1, 1]) {
      const p = pictureToStage(camera, { x: 310, y: onPicture.y + end * line.length / 2 / 4 })
      expect(Math.min(p.x, p.y, stage.width - p.x, stage.height - p.y)).toBeGreaterThan(-1e-6)
    }
  })
})
