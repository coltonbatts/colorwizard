import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
})
try {
  const ctx = await browser.newContext({
    baseURL: process.env.COLORWIZARD_URL || 'http://127.0.0.1:3000',
  })
  ctx.setDefaultTimeout(5000)
  const a = await ctx.newPage(),
    b = await ctx.newPage()
  const errors = []
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message))
  const open = (p, path) =>
    p.goto(path, { waitUntil: 'networkidle', timeout: 20000 })
  const button = (p, name) =>
    p.getByRole('button', { name, exact: typeof name === 'string' }).first()
  const click = (p, name) => button(p, name).click()
  const state = (p) =>
    p.evaluate(
      () => JSON.parse(localStorage.getItem('colorwizard-living-v1'))?.state,
    )
  const block = (p) =>
    p.evaluate(() => {
      const write = Storage.prototype.setItem
      Storage.prototype.setItem = function (k, v) {
        if (k === 'colorwizard-living-v1')
          throw new DOMException('Full', 'QuotaExceededError')
        write.call(this, k, v)
      }
      window.restore = () => (Storage.prototype.setItem = write)
    })
  const retry = async (p) => {
    await p.locator('section[role=alert]').waitFor()
    await p.evaluate(() => window.restore())
    await click(p, 'Retry')
    await p.locator('section[role=alert]').waitFor({ state: 'hidden' })
  }
  const add = async (p, name) => {
    await click(p, 'Materials')
    await p.getByPlaceholder('Material name').fill(name)
    await click(p, 'Add material')
  }
  await Promise.all([open(a, '/studio'), open(b, '/studio')])
  // Force both edits to start against the same snapshot.
  await a.evaluate(
    () =>
      new Promise((ready) => {
        void navigator.locks.request(
          'colorwizard-living-v1',
          () =>
            new Promise((release) => {
              window.releaseWrites = release
              ready()
            }),
        )
      }),
  )
  await Promise.all([add(a, 'Liner'), add(b, 'Filbert')])
  await a.evaluate(() => window.releaseWrites())
  await b.waitForFunction(
    () =>
      JSON.parse(localStorage.getItem('colorwizard-living-v1'))?.state.materials
        .length === 2,
  )
  await block(a)
  await add(a, 'Red brush')
  await a.locator('section[role=alert]').waitFor()
  await add(b, 'Blue brush')
  await b.waitForFunction(() =>
    localStorage.getItem('colorwizard-living-v1')?.includes('Blue brush'),
  )
  await retry(a)
  await open(a, '/studio')
  await click(a, 'Materials')
  for (const name of ['Red brush', 'Blue brush', 'Liner', 'Filbert'])
    await a.getByText(name).waitFor()
  await click(a, 'Paints')
  await click(b, 'Paints')
  for (const p of [a, b])
    await p
      .locator('article')
      .filter({ hasText: 'Titanium White' })
      .locator('summary')
      .first()
      .click()
  const notes = (p) => p.getByLabel('Titanium White notes', { exact: true })
  await block(a)
  await notes(a).fill('wet')
  await a.locator('section[role=alert]').waitFor()
  await notes(b).fill('dry')
  await b.waitForFunction(() =>
    localStorage.getItem('colorwizard-living-v1').includes('dry'),
  )
  await a.evaluate(() => window.restore())
  await click(a, 'Retry')
  await click(a, 'Use other tab')
  await a.locator('section[role=alert]').waitFor({ state: 'hidden' })
  await a.waitForFunction(
    () =>
      document.querySelector("[aria-label='Titanium White notes']").value ===
      'dry',
  )
  assert.equal(await notes(a).inputValue(), 'dry')
  console.log('Materials, retry and conflicting notes passed')
  await open(a, '/doctor')
  await click(a, /Resample mix/)
  await click(a, 'Use color')
  await click(a, 'Confirm same color')
  assert.equal(await button(a, 'Save full dose').count(), 0)
  assert.equal((await state(a)).trials.length, 0)
  const real = '/doctor?target=df946e&mix=995454'
  await open(a, real)
  await a.evaluate(() => {
    speechSynthesis.cancel = () => (window.stopped = true)
  })
  await click(a, /Resample mix/)
  await click(b, 'Titanium White')
  await a.waitForFunction(() => window.stopped)
  await a.getByText(/Palette updated/).waitFor()
  await a.getByLabel('Hex color').fill('#DF946E')
  await click(a, 'Use color')
  await a.getByText(/Full dose.*Titanium White/).waitFor()
  await block(a)
  await click(a, 'Save full dose')
  await a.locator('section[role=alert]').waitFor()
  assert.equal(await a.getByText(/Saved · Open/).count(), 0)
  const download = a.waitForEvent('download')
  await click(a, 'Export studio draft')
  const draft = JSON.parse(
    await readFile(await (await download).path(), 'utf8'),
  )
  assert.equal(draft.state.trials[0].actual, '#DF946E')
  await retry(a)
  await a.getByText(/Saved · Open/).waitFor()
  await open(a, '/studio?tab=journal')
  await a.getByLabel('Mix notes').waitFor()
  assert.deepEqual((await state(a)).trials, draft.state.trials)
  console.log('Practice, frozen recipe, quota, export and reload passed')
  await open(b, '/doctor')
  const plan = b.locator('section').last()
  assert.doesNotMatch(await plan.innerText(), /Titanium White/)
  await click(a, 'Paints')
  await click(a, 'Titanium White')
  await b.getByText(/Palette updated/).waitFor()
  await plan.getByText('Titanium White').waitFor()
  // Suppress the next storage event to exercise the focus fallback.
  await b.evaluate(() =>
    window.addEventListener('storage', (e) => e.stopImmediatePropagation(), {
      capture: true,
    }),
  )
  await click(a, 'Titanium White')
  await a.waitForFunction(
    () =>
      JSON.parse(
        localStorage.getItem('colorwizard-palettes'),
      ).state.palettes.find((p) => p.isActive).colors.length === 6,
  )
  await b.evaluate(() => window.dispatchEvent(new Event('focus')))
  await plan.getByText('Titanium White').waitFor({ state: 'hidden' })
  await open(b, '/studio?tab=journal')
  await click(a, 'Mix journal')
  await block(b)
  await b.getByLabel('Mix notes').fill('Keep this dose')
  await b.locator('section[role=alert]').waitFor()
  await click(a, 'Remove')
  await a.waitForFunction(
    () =>
      !JSON.parse(localStorage.getItem('colorwizard-living-v1')).state.trials
        .length,
  )
  await b.evaluate(() => window.restore())
  await click(b, 'Retry')
  await click(b, 'Keep my changes')
  await b.waitForFunction(() =>
    localStorage.getItem('colorwizard-living-v1').includes('Keep this dose'),
  )
  await click(b, 'Backup')
  const archiveDownload = b.waitForEvent('download')
  await click(b, 'Download studio backup')
  const archive = JSON.parse(
    await readFile(await (await archiveDownload).path(), 'utf8'),
  )
  const living = JSON.parse(archive.records['colorwizard-living-v1']).state
  assert.equal(living.trials[0].note, 'Keep this dose')
  assert.equal(living.materials.length, 4)
  assert.ok(archive.records['colorwizard-palettes'])
  assert.deepEqual(errors, [])
  console.log('Reverse palette refresh passed')
} finally {
  await browser.close()
}
