import { beforeEach, expect, it, vi } from 'vitest'
import { deleteSessionTray, loadSessionTray, saveSessionTray, type SessionColor } from './sessionTray'

const SHARED = 'colorwizard-session-palette'
const swatch = (id: string): SessionColor => ({ id, hex: '#5091a3', rgb: { r: 80, g: 145, b: 163 }, label: id, timestamp: 1 })
let data: Map<string, string>

beforeEach(() => {
  data = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  })
  return () => vi.unstubAllGlobals()
})

it('keeps each desktop project’s swatches to itself', () => {
  saveSessionTray(1, [swatch('a')])
  expect(loadSessionTray(2)).toEqual([])
  saveSessionTray(2, [swatch('b')])
  expect(loadSessionTray(1)).toEqual([swatch('a')])
  expect(loadSessionTray(2)).toEqual([swatch('b')])
})

it('moves old shared swatches into the first project opened, once', () => {
  data.set(SHARED, JSON.stringify([swatch('old')]))
  expect(loadSessionTray(1)).toEqual([swatch('old')])
  expect(loadSessionTray(2)).toEqual([])
  expect(loadSessionTray(1)).toEqual([swatch('old')])
})

it('leaves shared swatches alone when the project already has a tray', () => {
  saveSessionTray(1, [])
  data.set(SHARED, JSON.stringify([swatch('old')]))
  expect(loadSessionTray(1)).toEqual([])
  expect(data.has(SHARED)).toBe(true)
})

it('keeps the shared swatches if they cannot be copied into the project', () => {
  data.set(SHARED, JSON.stringify([swatch('old')]))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('full') })
  loadSessionTray(1)
  expect(data.has(SHARED)).toBe(true)
})

it('uses the original key on the web', () => {
  saveSessionTray(null, [swatch('web')])
  expect([...data.keys()]).toEqual([SHARED])
  expect(loadSessionTray(null)).toEqual([swatch('web')])
})

it('deletes only the given project’s tray', () => {
  saveSessionTray(1, [swatch('a')])
  saveSessionTray(2, [swatch('b')])
  deleteSessionTray(1)
  expect(loadSessionTray(1)).toEqual([])
  expect(loadSessionTray(2)).toEqual([swatch('b')])
})
