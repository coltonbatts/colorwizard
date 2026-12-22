import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import WelcomeDoors, { type Incoming } from './WelcomeDoors'

const noop = () => {}
const render = (incoming: Incoming | null, opening = false) =>
  renderToStaticMarkup(createElement(WelcomeDoors, { incoming, opening, onOpen: noop, onDemo: noop, onPlace: noop, onCancel: noop }))
const door = (html: string, name: string) => html.match(new RegExp(`<section[^>]*aria-label="${name}".*?</section>`, 's'))![0]

describe('WelcomeDoors', () => {
  it('offers Paint and Thread the same actions', () => {
    const html = render(null)
    expect(html).toContain('What are you making?')
    for (const name of ['Paint', 'Thread']) {
      expect(door(html, name)).toContain(`aria-label="Open a picture in ${name}"`)
      expect(door(html, name)).toContain(`aria-label="Try a demo in ${name}"`)
    }
  })

  it('keeps each door to its own craft', () => {
    const html = render(null)
    expect(door(html, 'Paint')).not.toMatch(/thread|DMC/i)
    expect(door(html, 'Thread')).not.toMatch(/paint|recipe/i)
  })

  it('asks where a dropped picture should go', () => {
    const html = render({ kind: 'picture', file: { name: 'pear.jpg' } as File })
    expect(html).toContain('Open pear.jpg in Paint or Thread?')
    expect(html).toContain('Open in Paint')
    expect(html).toContain('Open in Thread')
    expect(html).toContain('Cancel')
    expect(html).not.toContain('Try a demo')
  })

  it('asks where a picked color should go', () => {
    const html = render({ kind: 'color', hex: '#843D59' })
    expect(html).toContain('Use #843D59 in Paint or Thread?')
    expect(html).toContain('Use in Thread')
  })

  it('locks both doors while a picture opens', () => {
    expect(render(null, true).match(/disabled=""/g)).toHaveLength(4)
  })
})
