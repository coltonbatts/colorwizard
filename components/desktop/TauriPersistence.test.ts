import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import TauriPersistence from './TauriPersistence'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// This component renders null. React only needs event targets for the root and document.
async function openProject(fail?: string, malformed?: string, pins: unknown[] = []) {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const pinWrites: unknown[][] = []
  const writes: string[] = []
  const invoke = vi.fn(async (cmd: string, args?: { key?: string; pinnedColorsJson?: string }) => {
    const read = args?.key ?? cmd
    if (/^cw_(save|set|update)_/.test(cmd)) writes.push(cmd)
    if (args?.pinnedColorsJson) pinWrites.push(JSON.parse(args.pinnedColorsJson))
    if (read === fail) throw new Error('read failed')
    if (read === malformed) return '{broken'
    if (cmd === 'cw_load_pinned_colors') return JSON.stringify(pins)
    if (cmd.startsWith('cw_load_')) return '[]'
    return null
  })
  const win = Object.assign(new EventTarget(), { __TAURI_INTERNALS__: { invoke }, HTMLIFrameElement: class {} })
  vi.stubGlobal('window', win)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = Object.assign(new EventTarget(), {
    nodeType: 1, tagName: 'DIV', ownerDocument: new EventTarget(),
  })
  const root = createRoot(container as unknown as HTMLElement)
  const onReady = vi.fn()
  const onLoadFailed = vi.fn()
  await act(async () => root.render(createElement(TauriPersistence, { projectId: 7, onReady, onLoadFailed })))
  await vi.advanceTimersByTimeAsync(600)
  const autosaves = writes.slice()
  win.dispatchEvent(new Event('pagehide'))
  win.dispatchEvent(new Event('beforeunload'))
  await act(async () => root.unmount())
  return { writes, autosaves, onReady, onLoadFailed, pinWrites }
}

const reads = ['cw_load_palettes', 'cw_load_pinned_colors', 'project:7:canvas',
  'project:7:calibration', 'project:7:layout', 'project:7:paintPalette']

it.each(reads)('blocks autosave and exit writes when %s rejects', async (read) => {
  const { writes, onReady, onLoadFailed } = await openProject(read)
  expect(writes).toEqual([])
  expect(onReady).not.toHaveBeenCalled()
  expect(onLoadFailed).toHaveBeenCalledWith(7)
})

it.each(reads)('protects unreadable JSON in %s', async (read) => {
  const { writes, onReady, onLoadFailed } = await openProject(undefined, read)
  expect(writes).toEqual([])
  expect(onReady).not.toHaveBeenCalled()
  expect(onLoadFailed).toHaveBeenCalledWith(7)
})

it('allows autosave for a new project with empty lists and absent settings', async () => {
  const { autosaves, onReady } = await openProject()
  expect(onReady).toHaveBeenCalledWith(7)
  expect(autosaves).toContain('cw_save_pinned_colors')
})

const pin = { id: 'p1', hex: '#123456', rgb: { r: 18, g: 52, b: 86 }, notes: 'Sky' }

it('keeps SQLite pins through autosave and exit even when they have notes instead of a label', async () => {
  const { pinWrites } = await openProject(undefined, undefined, [pin])
  expect(pinWrites.length).toBeGreaterThan(0)
  for (const saved of pinWrites) expect(saved).toEqual([expect.objectContaining(pin)])
})

it('refuses to replace a list with just the pins it could read', async () => {
  const { writes } = await openProject(undefined, undefined, [pin, null])
  expect(writes).toEqual([])
})
