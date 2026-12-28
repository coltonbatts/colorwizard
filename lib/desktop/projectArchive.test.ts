import { afterEach, expect, it, vi } from 'vitest'
import { sessionTrayKey } from '../sessionTray'
import {
  available,
  exportProjects,
  inspectProjects,
  restoreProjects,
} from './projectArchive'

afterEach(() => vi.unstubAllGlobals())

async function fixture() {
  const data = new Map<string, string>()
  const tray = sessionTrayKey(1)
  const inventory = 'colorwizard-dmc-inventory'
  const colors = JSON.stringify([
    {
      id: 's',
      hex: '#113355',
      label: 'Lake',
      rgb: { r: 17, g: 51, b: 85 },
      timestamp: 1,
    },
  ])
  const stash = JSON.stringify({
    version: 0,
    state: { stash: ['310'], shoppingList: [] },
  })
  data.set(tray, colors)
  data.set(inventory, stash)
  data.set('unrelated', 'private')
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
  }
  vi.stubGlobal('localStorage', storage)
  let text = ''
  const plan = { next: 4, names: ['Lake'], imported: [] as number[] }
  const invoke = vi.fn(async (cmd: string, args?: { text: string }) => {
    if (cmd === 'cw_project_snapshot')
      return [
        {
          id: 1,
          name: 'Lake',
          thumbnail: null,
          palettes: [],
          pins: [],
          settings: {},
        },
      ]
    if (cmd === 'cw_project_write') {
      text = args!.text
      return 'backup.cwstudio'
    }
    if (cmd === 'cw_project_plan') return plan
    if (cmd === 'cw_project_restore') return null
    throw Error('Unexpected command')
  })
  vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } })
  await exportProjects()
  expect(text).not.toContain('private')
  const file = (raw = text) => new File([raw], 'backup.cwstudio')
  data.delete(tray)
  data.delete(inventory)
  return { storage, data, plan, file, text, invoke, inventory, stash, colors }
}
it('checks damage before preview and never reserves trays for skipped projects', async () => {
  const { file, text, data, invoke, plan } = await fixture()
  await expect(
    inspectProjects(file(text.replace('Lake', 'Other'))),
  ).rejects.toThrow()
  expect(invoke).toHaveBeenCalledTimes(2)
  const preview = await inspectProjects(file())
  await expect(restoreProjects(preview, {})).rejects.toThrow()
  await restoreProjects(preview, { 1: 'keep' })
  expect(data.has(sessionTrayKey(4))).toBe(false)
  plan.imported = [1]
  expect(available(await inspectProjects(file()))).toEqual([])
})
it('rolls back shared records and trays on database failure and can retry', async () => {
  const { file, data, invoke, inventory, colors, stash } = await fixture()
  const preview = await inspectProjects(file())
  const before = new Map(data)
  invoke.mockRejectedValueOnce(Error('SQLite full'))
  await expect(restoreProjects(preview, { 1: 'copy' })).rejects.toThrow(
    'SQLite full',
  )
  expect(data).toEqual(before)
  expect(await restoreProjects(preview, { 1: 'copy' })).toBe(1)
  expect(data.get(sessionTrayKey(4))).toBe(colors)
  expect(data.get(inventory)).toBe(stash)
})
it('requires an explicit shared section decision and refuses stale previews', async () => {
  const { file, data, inventory } = await fixture()
  const original = JSON.stringify({
    state: { stash: [], shoppingList: ['321'] },
    version: 0,
  })
  data.set(inventory, original)
  const preview = await inspectProjects(file())
  await expect(restoreProjects(preview, { 1: 'copy' })).rejects.toThrow()
  await restoreProjects(preview, { 1: 'copy', [inventory]: 'keep' })
  expect(data.get(inventory)).toBe(original)
  data.delete(inventory)
  await expect(
    restoreProjects(preview, { 1: 'copy', [inventory]: 'replace' }),
  ).rejects.toThrow(/changed/)
})
it('stops before creating a project when its tray cannot be verified', async () => {
  const { file, storage, data, invoke } = await fixture()
  const preview = await inspectProjects(file())
  const before = new Map(data)
  const save = storage.setItem
  storage.setItem = (k, v) => (k === sessionTrayKey(4) ? data : save(k, v))
  await expect(restoreProjects(preview, { 1: 'copy' })).rejects.toThrow(
    /retain/,
  )
  expect(data).toEqual(before)
  expect(invoke).toHaveBeenCalledTimes(3)
})
it('skips existing trays when the database sequence has restarted', async () => {
  const { file, data, invoke, colors } = await fixture()
  data.set(sessionTrayKey(4), 'unrelated')
  const preview = await inspectProjects(file())
  await restoreProjects(preview, { 1: 'copy' })
  expect(data.get(sessionTrayKey(4))).toBe('unrelated')
  expect(data.get(sessionTrayKey(5))).toBe(colors)
  expect(invoke).toHaveBeenLastCalledWith(
    'cw_project_restore',
    expect.objectContaining({ occupied: [4] }),
  )
})
