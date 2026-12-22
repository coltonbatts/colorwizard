import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BrushPicker } from './PieceParts'

describe('BrushPicker', () => {
  it('offers Fine, Stitch and Patch with only the current one pressed', () => {
    const html = renderToStaticMarkup(createElement(BrushPicker, { brush: 'stitch', onChange: () => {} }))
    expect(html).toContain('role="group"')
    expect(html).toContain('aria-label="Brush"')
    const buttons = [...html.matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>([^<]*)<\/button>/g)]
    expect(buttons.map((match) => [match[2], match[1]])).toEqual([['Fine', 'false'], ['Stitch', 'true'], ['Patch', 'false']])
  })
})
