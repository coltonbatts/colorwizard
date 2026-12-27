/** What is drawn over a turned picture: numbers and letters stay upright, in the right places. */

import { describe, expect, it } from 'vitest'
import type { ThreadMapResult } from '@/lib/dmc/map/types'
import { fitCamera } from '@/lib/pictureView/camera'
import { drawTransferOverlay } from './canvasTransfer'
import { createThreadMapCanvasRenderer, type CompiledThreadMapPaths, type OutlineLabelSet } from './threadMapCanvas'

/** Text as it really lands on the stage. */
interface DrawnText {
  text: string
  x: number
  y: number
  /** How far the text is turned, clockwise. */
  degrees: number
}

type Matrix = [number, number, number, number, number, number]

/** A stand-in 2D context that writes down what is called. */
function recordingContext() {
  const calls: [string, ...unknown[]][] = []
  const texts: DrawnText[] = []
  const stack: Matrix[] = []
  let m: Matrix = [1, 0, 0, 1, 0, 0]
  const times = (n: Matrix) => {
    const [a, b, c, d, e, f] = m
    m = [a * n[0] + c * n[1], b * n[0] + d * n[1], a * n[2] + c * n[3], b * n[2] + d * n[3], a * n[4] + c * n[5] + e, b * n[4] + d * n[5] + f]
  }
  const special: Record<string, (...args: never[]) => void> = {
    save: () => { stack.push(m) },
    restore: () => { m = stack.pop() ?? m },
    translate: (x: number, y: number) => times([1, 0, 0, 1, x, y]),
    scale: (x: number, y: number) => times([x, 0, 0, y, 0, 0]),
    rotate: (r: number) => times([Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]),
    fillText: (text: string, x: number, y: number) => {
      texts.push({ text, x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5], degrees: Math.atan2(m[1], m[0]) * 180 / Math.PI })
    },
  }
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (target, name: string) => (name in target ? target[name] : (...args: never[]) => {
      calls.push([name, ...args])
      special[name]?.(...args)
    }),
  }) as unknown as CanvasRenderingContext2D
  return { ctx, calls, texts }
}

const face = { width: 6, height: 9 }
const image = { x: 10, y: 20, width: 200, height: 300 }
const marks = [{ index: 1, position: { x: 3, y: 4.5 }, isTrial: false }]

function draw(angle?: number) {
  const recorder = recordingContext()
  drawTransferOverlay(recorder.ctx, image, face, marks, true, angle)
  return recorder
}

describe('drawTransferOverlay', () => {
  it('never turns the context for an upright picture or the printed sheet', () => {
    expect(draw().calls).toEqual(draw(0).calls)
    expect(draw().calls.some(([name]) => name === 'rotate' || name === 'translate')).toBe(false)
  })

  it('keeps every letter and number in its place and the right way up', () => {
    // The stage has already turned the context, so upright text is text turned back by as much.
    const upright = draw().texts
    const turned = draw(137).texts
    expect(upright.map(({ text }) => text)).toEqual(['A', 'B', '1', '2', '3', '1'])
    expect(turned.map(({ text }) => text)).toEqual(upright.map(({ text }) => text))
    turned.forEach((mark, i) => {
      expect(mark.x).toBeCloseTo(upright[i].x, 8)
      expect(mark.y).toBeCloseTo(upright[i].y, 8)
      expect(mark.degrees).toBeCloseTo(-137, 8)
    })
  })
})

const map = { width: 100, height: 100, slots: [{}, {}], mode: 'full-color' } as unknown as ThreadMapResult
const labels = { radius: 5, placed: { labels: [{ pile: 0, x: 10, y: 50 }, { pile: 1, x: 90, y: 50 }] } } as unknown as OutlineLabelSet

function numbersAt(camera: { x: number; y: number; scale: number; angle: number }, stage: { width: number; height: number }) {
  const recorder = recordingContext()
  const render = createThreadMapCanvasRenderer(map, {} as CompiledThreadMapPaths, {
    outline: true, mirror: false, showNumbers: true, outlineLabels: labels, selected: null, markMisses: false,
  })
  const size = 100 * camera.scale
  render({
    ctx: recorder.ctx, stageWidth: stage.width, stageHeight: stage.height, drawX: camera.x, drawY: camera.y, drawW: size, drawH: size,
    scale: camera.scale, angle: camera.angle, zoomRatio: 1, dpr: 1, valueView: false,
    source: null as unknown as HTMLCanvasElement, getValueSource: () => null as unknown as HTMLCanvasElement,
  })
  return recorder.texts
}

describe('the outline’s numbers', () => {
  it('stay upright on a turned picture', () => {
    const stage = { width: 300, height: 300 }
    expect(numbersAt(fitCamera(map, stage, 0, 0), stage).map((t) => t.degrees)).toEqual([0, 0])
    for (const { degrees } of numbersAt(fitCamera(map, stage, 0, 50), stage)) expect(degrees).toBeCloseTo(-50, 8)
  })

  it('are skipped by where they really are on the stage', () => {
    // Turned halfway round, the picture runs left from its corner: number 2 is in view and 1 is off to the right.
    const stage = { width: 200, height: 1000 }
    expect(numbersAt({ x: -400, y: 0, scale: 5, angle: 0 }, stage).map((t) => t.text)).toEqual(['2'])
    expect(numbersAt({ x: 600, y: 500, scale: 5, angle: 180 }, stage).map((t) => t.text)).toEqual(['2'])
  })
})
