import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
})
const url = process.env.COLORWIZARD_URL || 'http://127.0.0.1:3000'
const errors = []
async function device() {
  const ctx = await browser.newContext({ baseURL: url })
  await ctx.route('**/*', (r) =>
    r
      .request()
      .url()
      .startsWith(url + '/')
      ? r.continue()
      : r.abort(),
  )
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(5200)
  await p.goto('/studio?tab=backup', { waitUntil: 'networkidle' })
  return p
}
try {
  const a = await device()
  const image = await a.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 240
    c.height = 180
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#C45C3E'
    ctx.fillRect(0, 0, 240, 180)
    return c.toDataURL()
  })
  const buffer = Buffer.from(image.split(',')[1], 'base64')
  const pictureKey = createHash('sha256').update(buffer).digest('hex')
  const piece = {
    pictureKey,
    pictureName: 'Copper.png',
    correction: null,
    correctionOn: false,
    createdAt: 1,
    updatedAt: 2,
    threads: [
      {
        number: '921',
        name: 'Copper',
        hex: '#C45C3E',
        colorConfidence: 'measured',
        spots: [
          { id: 's1', x: 0.5, y: 0.5, hex: '#C45C3E', label: 'Roof', at: 2 },
        ],
      },
    ],
  }
  const living = 'colorwizard-living-v1'
  const wrap = (state) => JSON.stringify({ state, version: 0 })
  const records = {
    [living]: wrap({
      notes: { white: 'Warm' },
      materials: [{ id: 'b', kind: 'Brush', name: 'Liner', note: '' }],
      tubes: [],
      trials: [],
    }),
    'colorwizard-pieces-v1': JSON.stringify({ version: 1, pieces: [piece] }),
    'colorwizard-palettes': wrap({
      palettes: [
        {
          name: 'Copper sky',
          id: 'sky',
          createdAt: 1,
          isDefault: false,
          isActive: true,
          colors: [
            {
              id: 'custom-copper',
              displayName: 'Copper',
              hex: '#C45C3E',
              tintingStrength: 1,
            },
          ],
        },
      ],
    }),
    'colorwizard-dmc-inventory': wrap({
      stash: ['921'],
      shoppingList: ['310'],
    }),
    'colorwizard-session-palette': JSON.stringify([
      {
        id: 'c',
        hex: '#C45C3E',
        rgb: { r: 196, g: 92, b: 62 },
        timestamp: 1,
        label: 'Roof',
      },
    ]),
  }
  await a.evaluate((records) => Object.assign(localStorage, records), records)
  await a.reload({ waitUntil: 'networkidle' })
  const btn = (p, name) => p.getByRole('button', { name, exact: true })
  await a
    .locator('fieldset input[accept="image/*"]')
    .first()
    .setInputFiles({ name: 'Copper.png', mimeType: 'image/png', buffer })
  await a.getByText(/Original verified/).waitFor()
  const download = a.waitForEvent('download')
  await btn(a, 'Download studio backup').click()
  const text = await readFile(await (await download).path(), 'utf8')
  const b = await device()
  const pick = (str) =>
    b
      .getByLabel('Studio backup file')
      .setInputFiles({
        name: 'backup.json',
        mimeType: 'application/json',
        buffer: Buffer.from(str),
      })
  const snapshot = () => b.evaluate(() => ({ ...localStorage }))
  const restore = btn(b, 'Restore selected sections')
  await b.context().setOffline(true)
  const initial = await snapshot()
  await pick(text.replace('Liner', 'Other'))
  await b.getByText(/Damaged studio/).waitFor()
  assert.deepEqual(await snapshot(), initial)
  await pick(text)
  await b.evaluate(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) {
      if (k === 'colorwizard-dmc-inventory')
        throw Error('Simulated quota failure')
      write.call(this, k, v)
    }
    window.restoreWrites = () => (Storage.prototype.setItem = write)
  })
  await restore.click()
  await b.getByText('Simulated quota failure').waitFor()
  assert.deepEqual(await snapshot(), initial)
  await b.evaluate(() => window.restoreWrites())
  await restore.click()
  await b.getByText(/Restore verified/).waitFor()
  assert.deepEqual(await snapshot(), { ...initial, ...records })
  await pick(text)
  await b.getByText(/already here/).waitFor()
  await b.evaluate(
    (k) =>
      localStorage.setItem(
        k,
        localStorage.getItem(k).replace('Liner', 'Other'),
      ),
    living,
  )
  await pick(text)
  await restore.waitFor()
  assert(await restore.isDisabled())
  await b.locator('fieldset select').selectOption('replace')
  await restore.click()
  await b.getByText(/Restore verified/).waitFor()
  assert.equal((await snapshot())[living], records[living])
  await b.waitForFunction(() => {
    const canvas = document.querySelector(
      'canvas[aria-label="Restored preview of Copper.png"]',
    )
    if (!canvas) return false
    const ctx = canvas.getContext('2d')
    return (
      ctx.getImageData(5, 5, 1, 1).data[0] === 196 &&
      ctx.getImageData(canvas.width / 2 + 6, canvas.height / 2, 1, 1).data[0] >
        230
    )
  })
  await b.context().setOffline(false)
  await b.reload({ waitUntil: 'networkidle' })
  await b.getByRole('link', { name: /Open Copper/ }).click()
  await b.waitForFunction(() =>
    [...document.querySelectorAll('canvas')].some((c) => {
      const ctx = c.getContext('2d')
      return (
        ctx && ctx.getImageData(c.width / 2, c.height / 2, 1, 1).data[0] === 196
      )
    }),
  )
  await b.getByText('This piece (1)', { exact: true }).first().waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Offline restore, corruption, repeat, conflict and rendered reference passed',
  )
} finally {
  await browser.close()
}
