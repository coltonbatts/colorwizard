import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BrushPicker, CorrectColors, PieceNotice, type CorrectColorsProps } from './PieceParts'

describe('BrushPicker', () => {
  it('offers Fine, Stitch and Patch with only the current one pressed', () => {
    const html = renderToStaticMarkup(createElement(BrushPicker, { brush: 'stitch', onChange: () => {} }))
    expect(html).toContain('role="group"')
    expect(html).toContain('aria-label="Brush"')
    const buttons = [...html.matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>([^<]*)<\/button>/g)]
    expect(buttons.map((match) => [match[2], match[1]])).toEqual([['Fine', 'false'], ['Stitch', 'true'], ['Patch', 'false']])
  })
})

describe('CorrectColors', () => {
  const base: CorrectColorsProps = {
    correction: null, on: false, tap: null, problem: null, onTap: () => {}, onClear: () => {}, onToggle: () => {},
  }
  const render = (props: Partial<CorrectColorsProps> = {}) => renderToStaticMarkup(createElement(CorrectColors, { ...base, ...props }))
  const button = (html: string, name: string) => html.match(new RegExp(`<button[^>]*>(?:<i[^>]*></i>)?${name}</button>`))?.[0]
  const fabric = { fabric: '#F2ECE7', black: null }

  it('needs the fabric before the black', () => {
    expect(button(render(), 'Tap black')).toContain('disabled')
    expect(button(render(), 'Tap fabric')).not.toContain('disabled')
    expect(button(render({ correction: fabric, on: true }), 'Tap black')).not.toContain('disabled')
  })

  it('says Corrected only when the correction is on', () => {
    expect(render()).not.toContain('Corrected')
    expect(render({ correction: fabric, on: false })).not.toContain('Corrected')
    expect(render({ correction: fabric, on: true })).toContain('Corrected')
  })

  it('offers the way back and a clear for each tap that is set', () => {
    expect(render()).not.toContain('Clear')
    expect(render({ correction: fabric, on: true })).toContain('Use original colors')
    expect(render({ correction: fabric, on: false })).toContain('Use the correction')
    expect(render({ correction: fabric, on: true })).toContain('aria-label="Clear fabric"')
    expect(render({ correction: fabric, on: true })).not.toContain('aria-label="Clear black"')
    expect(render({ correction: { ...fabric, black: '#161B13' }, on: true })).toContain('aria-label="Clear black"')
  })

  it('stays folded until used, and names the tap it is waiting for', () => {
    expect(render()).toContain('aria-expanded="false"')
    expect(render()).toMatch(/<div[^>]*hidden/)
    const html = render({ tap: 'fabric' })
    expect(button(html, 'Tap fabric')).toContain('aria-pressed="true"')
    expect(html).toContain('Now tap bare fabric or paper in the picture.')
  })

  it('announces a refused tap', () => {
    expect(render()).not.toContain('role="alert"')
    expect(render({ tap: 'fabric', problem: 'Pick a lighter spot.' })).toMatch(/role="alert"[^>]*>Pick a lighter spot\.</)
  })
})

describe('PieceNotice', () => {
  const render = (saveState: 'saved' | 'session' | 'failed' | 'unreadable') => renderToStaticMarkup(createElement(PieceNotice, { saveState }))

  it('says when the piece is not being saved', () => {
    expect(render('saved')).toBe('')
    expect(render('session')).toContain('This picture can’t be recognized later, so its threads last until you open another picture or close the page.')
    expect(render('failed')).toContain('Couldn’t save this piece on this device. It’s still here until you close the page.')
    expect(render('unreadable')).toContain('Saved pieces couldn’t be read. Saving is off, and what was there has been kept.')
    expect(render('failed')).toContain('role="status"')
  })
})
