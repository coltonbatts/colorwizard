import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PieceThread } from '@/lib/dmc/piece/piece'
import Beside, { type BesideProps } from './Beside'

const thread = (number: string, hex: string): PieceThread => ({ number, name: `Thread ${number}`, hex, colorConfidence: 'measured', spots: [] })
const red = thread('304', '#B11F33')
const black = thread('310', '#161413')
const teal = thread('3810', '#4B8A92')

const render = (props: Partial<BesideProps> = {}) => renderToStaticMarkup(createElement(Beside, {
  shown: { number: '720', hex: '#C2461B' }, neighbors: [red, black], all: [red, black, teal], fabric: null, stale: false, onSwap: () => {}, ...props,
}))
const colors = (html: string) => [...html.matchAll(/background-color:(#\w+)/g)].map((match) => match[1])
const text = (html: string) => html.replace(/<[^>]*>/g, ' ')

describe('Beside', () => {
  it('shows the thread first, then its neighbors, with their DMC numbers', () => {
    const html = render()
    expect(colors(html)).toEqual(['#C2461B', '#B11F33', '#161413'])
    expect(text(html)).toMatch(/DMC 720.*304.*310/)
    expect(html).toContain('aria-label="Swap DMC 304, Thread 304"')
  })

  it('shows the fabric last, only when there is one', () => {
    expect(render()).not.toContain('Fabric')
    const html = render({ fabric: '#EAEBEB' })
    expect(colors(html).at(-1)).toBe('#EAEBEB')
    expect(html).toContain('Fabric')
  })

  it('is absent with nothing to show beside the thread', () => {
    expect(render({ neighbors: [] })).toBe('')
    expect(colors(render({ neighbors: [], fabric: '#EAEBEB' }))).toEqual(['#C2461B', '#EAEBEB'])
  })

  it('offers a swap only while the piece has a thread that isn’t shown', () => {
    expect(render()).not.toContain('aria-disabled="true"')
    expect(render()).toContain('aria-haspopup="menu"')
    expect(render({ all: [red, black] }).match(/aria-disabled="true"/g)).toHaveLength(2)
    expect(render({ shown: teal }).match(/aria-disabled="true"/g)).toHaveLength(2)
  })

  it('holds swaps while a new match loads, without dropping the keyboard’s place', () => {
    const html = render({ stale: true })
    expect(html.match(/aria-disabled="true"/g)).toHaveLength(2)
    expect(html).not.toContain('disabled=""')
  })
})
