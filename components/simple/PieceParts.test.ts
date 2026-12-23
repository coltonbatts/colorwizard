import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BrushPicker, CorrectColors, PieceChoice, PieceNotice, PieceStrip, PushRow, SecondAnswer, UseInPiece, type CorrectColorsProps } from './PieceParts'
import { emptyPiece, recordSpot } from '@/lib/dmc/piece/piece'
import { PUSH_DIRECTIONS } from '@/lib/dmc/piece/push'
import type { ShownThread } from './ThreadView'
import type { PieceMatchState } from './usePieceMatch'

const shownThread = (number: string, deltaE00: number): ShownThread => ({
  number, name: `Thread ${number}`, hex: '#B11F33', deltaE00, colorConfidence: 'measured',
})

/** An empty piece and a clicked spot. */
const noPieceMatch: PieceMatchState = {
  closest: null, recalled: null, hasSpot: true, used: null, label: '', labels: [], canUndo: false,
  onLabel: () => undefined, onUse: () => undefined, onUndo: () => undefined,
  push: { available: [], pushed: false, onPush: () => undefined, onReset: () => undefined },
  beside: { neighbors: [], all: [], fabric: null, onSwap: () => undefined },
}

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

describe('SecondAnswer', () => {
  const render = (props: Partial<Parameters<typeof SecondAnswer>[0]> = {}) => renderToStaticMarkup(createElement(SecondAnswer, {
    kind: 'closest', thread: shownThread('304', 3.2), pressed: false, onChoose: () => {}, ...props,
  }))

  it('says how close the closest thread in the piece is', () => {
    const html = render()
    expect(html).toContain('Closest in this piece')
    expect(html).toContain('DMC 304')
    expect(html).toContain('Fair in catalog')
    expect(html).toContain('ΔE₀₀ 3.2')
  })

  it('never calls the piece’s thread the nearest available, which it need not be', () => {
    const html = render({ thread: shownThread('304', 10) })
    expect(html).toContain('Distant in catalog')
    expect(html).not.toMatch(/Nearest available|on screen/)
  })

  it('does not rate a remembered choice', () => {
    const html = render({ kind: 'nearby', label: 'hair flowers', thread: { ...shownThread('304', 14), colorConfidence: 'approximate' } })
    expect(html).toContain('Used nearby')
    expect(html).toContain('hair flowers')
    expect(html).toContain('Your choice for this color')
    expect(html).not.toMatch(/ΔE|in catalog|on screen|approximate/)
  })

  it('says when the thread’s catalog color is approximate', () => {
    expect(render()).not.toContain('approximate color')
    expect(render({ thread: { ...shownThread('304', 3.2), colorConfidence: 'approximate' } })).toContain(' · approximate color')
  })

  it('says when it is the thread shown', () => {
    expect(render()).toContain('aria-pressed="false"')
    expect(render({ pressed: true })).toContain('aria-pressed="true"')
  })
})

describe('UseInPiece', () => {
  const render = (props: Partial<Parameters<typeof UseInPiece>[0]> = {}) => renderToStaticMarkup(createElement(UseInPiece, {
    disabled: false, used: null, label: '', labels: [], canUndo: false, onLabel: () => {}, onUse: () => {}, onUndo: () => {}, ...props,
  }))
  const useButton = /<button[^>]*disabled=""[^>]*>Use in this piece<\/button>/

  it('can be off', () => {
    expect(render()).not.toMatch(useButton)
    expect(render({ disabled: true })).toMatch(useButton)
  })

  it('offers each earlier label once, with the typed one pressed', () => {
    const html = render({ labels: ['Hair', 'Leaves'], label: 'hair' })
    const chips = [...html.matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>([^<]*)<\/button>/g)]
    expect(chips.map((match) => [match[2], match[1]])).toEqual([['Hair', 'true'], ['Leaves', 'false']])
  })

  it('says what was added, with Undo only while there is something to undo', () => {
    expect(render()).not.toContain('Undo')
    expect(render({ used: '304', canUndo: true })).toMatch(/role="status"[^>]*>DMC 304 added to this piece\.<.*>Undo<\/button>/)
    expect(render({ used: '304' })).not.toContain('Undo')
    expect(render({ canUndo: true })).not.toContain('Undo')
  })
})

describe('PieceChoice', () => {
  const primary = shownThread('720', 1)
  const render = (closest: string | null, shown = primary) => renderToStaticMarkup(createElement(PieceChoice, {
    match: { ...noPieceMatch, closest: closest ? shownThread(closest, 4) : null }, primary, shown, stale: false, onChoose: () => {},
  }))

  it('gives a second answer only when it differs from the first', () => {
    expect(render(null)).not.toContain('Closest in this piece')
    expect(render('720')).not.toContain('Closest in this piece')
    expect(render('304')).toContain('Closest in this piece')
  })

  it('marks the second answer once it is the thread shown', () => {
    expect(render('304')).toContain('aria-pressed="false"')
    expect(render('304', shownThread('304', 4))).toContain('aria-pressed="true"')
  })

  it('offers no other thread when what she used nearby is the closest match', () => {
    const html = renderToStaticMarkup(createElement(PieceChoice, {
      match: { ...noPieceMatch, closest: shownThread('304', 4), recalled: { thread: primary } }, primary, shown: primary, stale: false, onChoose: () => {},
    }))
    expect(html).not.toMatch(/Used nearby|Closest in this piece/)
  })

  it('says whether what was just added is the thread shown, so a phone can bring the second answer back', () => {
    const added = (used: string | null) => renderToStaticMarkup(createElement(PieceChoice, {
      match: { ...noPieceMatch, closest: shownThread('304', 4), used }, primary, shown: primary, stale: false, onChoose: () => {},
    }))
    expect(added(null)).toContain('data-added="none"')
    expect(added('720')).toContain('data-added="shown"')
    expect(added('304')).toContain('data-added="other"')
  })

  it('keeps what was just added in view when there is no second answer to take its place', () => {
    const html = renderToStaticMarkup(createElement(PieceChoice, {
      match: { ...noPieceMatch, closest: primary, used: '720' }, primary, shown: shownThread('721', 2), stale: false, onChoose: () => {},
    }))
    expect(html).not.toContain('Closest in this piece')
    expect(html).toContain('data-added="shown"')
  })
})

describe('PushRow', () => {
  const render = (props: Partial<Parameters<typeof PushRow>[0]> = {}) => renderToStaticMarkup(createElement(PushRow, {
    available: [...PUSH_DIRECTIONS], pushed: false, onPush: () => {}, onReset: () => {}, ...props,
  }))
  const buttons = (html: string) => [...html.matchAll(/<button([^>]*)>([^<]*)<\/button>/g)].map((match) => [match[2], match[1].includes('aria-disabled="true"')])

  it('offers the six directions in order', () => {
    expect(buttons(render())).toEqual([
      ['Lighter', false], ['Darker', false], ['Brighter', false], ['Grayer', false], ['Warmer', false], ['Cooler', false],
    ])
  })

  it('turns off a direction with no thread, without dropping the keyboard’s place', () => {
    const html = render({ available: ['lighter', 'grayer'] })
    expect(buttons(html).filter(([, off]) => off).map(([name]) => name)).toEqual(['Darker', 'Brighter', 'Warmer', 'Cooler'])
    expect(html).not.toContain('disabled=""')
  })

  it('leads back to the closest match only after a push', () => {
    expect(render()).not.toContain('Back to closest')
    expect(render({ pushed: true })).toContain('Back to closest')
  })
})

describe('PieceStrip', () => {
  const red = { number: '304', name: 'Red', hex: '#B11F33', colorConfidence: 'measured' as const }
  const black = { number: '310', name: 'Black', hex: '#161413', colorConfidence: 'measured' as const }
  const spot = (id: string) => ({ id, x: 0.5, y: 0.5, hex: '#A34628', at: 1 })
  const empty = emptyPiece('A', 'Poppies', 0)
  const render = (piece: typeof empty) => renderToStaticMarkup(createElement(PieceStrip, { piece, onSeeAll: () => {} }))

  it('counts the threads and leads to the list', () => {
    const html = render([spot('a'), spot('b')].reduce((piece, next) => recordSpot(piece, red, next), recordSpot(empty, black, spot('c'))))
    expect(html).toContain('This piece (2)')
    expect(html).toContain('See all')
    expect(html.indexOf('#B11F33')).toBeLessThan(html.indexOf('#161413'))
  })

  it('is absent while the piece has no threads', () => {
    expect(render(empty)).toBe('')
  })
})
