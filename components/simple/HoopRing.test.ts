import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import HoopRing, { TurnControls, hoopRadius, keyTurn } from './HoopRing'

const nothing = () => {}
const ring = (angle: number) => renderToStaticMarkup(createElement(HoopRing, {
  stage: { width: 390, height: 552 }, angle, onGrab: () => true, onTurn: nothing, onRelease: nothing, onStep: nothing, onUpright: nothing,
}))
const controls = (open: boolean, angle: number) => renderToStaticMarkup(createElement(TurnControls, { open, angle, onToggle: nothing, onUpright: nothing }))

describe('the hoop', () => {
  it('is a slider that says its angle in degrees', () => {
    const html = ring(-90)
    expect(html).toContain('role="slider"')
    expect(html).toContain('tabindex="0"')
    expect(html).toContain('aria-label="Turn the picture"')
    expect(html).toContain('aria-valuenow="270"')
    expect(html).toContain('aria-valuetext="270 degrees"')
  })

  it('calls a hair short of upright 0, not 360', () => {
    expect(ring(359.8)).toContain('aria-valuenow="0"')
  })

  it('fits the stage, and stays in reach on a big one', () => {
    expect(hoopRadius({ width: 390, height: 552 })).toBe(173)
    expect(hoopRadius({ width: 320, height: 232 })).toBe(94)
    expect(hoopRadius({ width: 2000, height: 1400 })).toBe(360)
  })

  it('turns by 5° a key, 45° with Shift, either way', () => {
    expect(['ArrowRight', 'ArrowUp', 'ArrowLeft', 'ArrowDown'].map((key) => keyTurn(key, false))).toEqual([5, 5, -5, -5])
    expect(['ArrowRight', 'ArrowLeft'].map((key) => keyTurn(key, true))).toEqual([45, -45])
    expect(keyTurn('Tab', false)).toBeNull()
  })
})

describe('TurnControls', () => {
  it('is only Turn while the picture is upright', () => {
    const html = controls(false, 0)
    expect(html.match(/<button/g)).toHaveLength(1)
    expect(html).toContain('aria-pressed="false"')
  })

  it('still says the picture is turned, and offers upright, with the hoop hidden', () => {
    const html = controls(false, 397.2)
    expect(html).toContain('aria-label="Turn the picture, now 37 degrees"')
    expect(html).toContain('aria-label="Back to upright from 37 degrees"')
    expect(html).toContain('37°')
  })

  it('shows that the hoop is open', () => {
    expect(controls(true, 0)).toContain('aria-pressed="true"')
  })
})
