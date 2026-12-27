import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import sharp from 'sharp'

// Test the public web entry, even when an older invocation supplies /workbench.
const origin = new URL(process.env.COLORWIZARD_URL || 'http://localhost:3000').origin
const artifacts = path.resolve(process.env.COLORWIZARD_ARTIFACTS || 'output/core-flow/smoke')
const legacyKey = 'colorwizard-simple-saved' // v1: read once, never written
const savedKey = 'colorwizard-simple-library-v2'
await mkdir(artifacts, { recursive: true })
const fixture = path.join(artifacts, 'sample-blocks.png')
// A real file upload with independently known pixels on both sides of the image.
await sharp(Buffer.from('<svg width="600" height="400"><path fill="#C65D3B" d="M0 0h300v400H0z"/><path fill="#397DA8" d="M300 0h300v400H300z"/></svg>')).png().toFile(fixture)
const results = []
const browser = await chromium.launch({ headless: true })
const paint = page => page.getByRole('region', { name: 'Paint', exact: true })
// A flat terracotta picture: every pixel is #C45C3E, so any click reads the same color.
// (The welcome's demo used to be this color; it is now a real picture, checked in demoFlow.)
const terracottaFixture = path.join(artifacts, 'terracotta.png')
await sharp({ create: { width: 512, height: 512, channels: 3, background: '#C45C3E' } }).png().toFile(terracottaFixture)
const canvas = page => page.locator('canvas[aria-label^="Your picture."]')
const hexReadout = page => page.locator('button[title="Copy hex"]')
const saveButton = page => page.getByRole('button', { name: /^(Save color|Update saved color)$/ })

function watch(page) {
  const issues = []
  page.on('pageerror', error => issues.push(`pageerror: ${error.message}`))
  page.on('console', message => {
    if (message.type() === 'error' || /Hydration failed|Maximum update depth|order of Hooks/i.test(message.text())) issues.push(`${message.type()}: ${message.text()}`)
  })
  return issues
}

async function waitForRecipe(page, hex) {
  await page.waitForFunction(hex => document.querySelector('[data-recipe-target]')?.getAttribute('data-recipe-target') === hex, hex)
  assert.equal(await hexReadout(page).innerText(), hex)
  assert.equal(await paint(page).getAttribute('aria-busy'), 'false')
  const comparison = await page.getByRole('img', { name: /^Target .*predicted mix/ }).getAttribute('aria-label')
  assert.ok(comparison.startsWith(`Target ${hex}, predicted mix #`), comparison)
  const predicted = comparison.slice(-7)
  // These curated colors fit the model. Reject an unrelated recipe, without locking the optimizer's exact answer.
  const rgb = value => [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16))
  assert.ok(rgb(hex).every((channel, i) => Math.abs(channel - rgb(predicted)[i]) < 38), comparison)
  assert.ok(await paint(page).locator('ul').first().locator('li').count() > 0, 'No recipe ingredients')
  return { predicted, ingredients: await paint(page).locator('ul').first().innerText() }
}

async function tap(page, locator, touch) {
  await locator.scrollIntoViewIfNeeded()
  if (touch) await locator.tap()
  else await locator.click()
}

async function showDisclosure(page, title) {
  const summary = page.locator('summary').filter({ hasText: new RegExp(`^${title}$`) })
  if (!(await summary.evaluate(el => el.parentElement.open))) await summary.click()
}

async function pick(page, fraction, touch, expected, verifyPixel = true) {
  await canvas(page).waitFor({ state: 'visible' })
  if (verifyPixel) {
    await page.waitForFunction(({ fraction, expected }) => {
      const c = document.querySelector('canvas[aria-label^="Your picture."]')
      if (!c?.width) return false
      const pixel = c.getContext('2d').getImageData(Math.floor(c.width * fraction), Math.floor(c.height / 2), 1, 1).data
      return '#' + [...pixel].slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase() === expected
    }, { fraction, expected })
  }
  const box = await canvas(page).boundingBox()
  if (touch) await page.touchscreen.tap(box.x + box.width * fraction, box.y + box.height / 2)
  else await page.mouse.click(box.x + box.width * fraction, box.y + box.height / 2)
}

// A file that arrives on the welcome waits for a tool; one that arrives in an open tool stays in it.
async function openIn(page, tool, file) {
  const asks = await page.getByRole('heading', { name: 'What are you making?' }).count()
  await page.setInputFiles('input[type=file][accept="image/*"]', file)
  if (asks) await page.getByRole('button', { name: `Open in ${tool}`, exact: true }).click()
}

async function openTerracotta(page) {
  await openIn(page, 'Paint', terracottaFixture)
  await canvas(page).waitFor({ state: 'visible' })
}

/** The first color on a page with nothing open: the wizard's color, placed in Paint, then a typed one. */
async function typeFirst(page, touch, hex) {
  await tap(page, page.getByRole('button', { name: /^Sample color from the wizard/ }), touch)
  await tap(page, page.getByRole('button', { name: 'Use in Paint', exact: true }), touch)
  await tap(page, page.getByRole('button', { name: 'Color…', exact: true }), touch)
  const input = page.getByLabel('Color as a hex code')
  if (hex) { await input.fill(hex); await input.press('Enter') }
  return input
}

async function upload(page, file, touch) {
  const chooser = page.waitForEvent('filechooser')
  const button = page.getByRole('button', { name: 'Open…', exact: true })
  await tap(page, button, touch)
  await (await chooser).setFiles(file)
  await canvas(page).waitFor({ state: 'visible' })
}

async function saveAndRead(page, touch, hex) {
  const shown = await waitForRecipe(page, hex)
  await tap(page, saveButton(page), touch)
  await page.getByRole('button', { name: 'Saved on this device', exact: true }).waitFor()
  const stored = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), savedKey)
  assert.equal(stored.version, 2)
  const entry = stored.colors.find(color => color.hex === hex)
  assert.ok(entry, `No saved color ${hex}`)
  assert.equal(stored.colors.filter(color => color.hex === hex).length, 1, 'Saving made a twin')
  const recipe = entry.attachments.paint.recipe
  assert.equal(entry.attachments.paint.kind, 'spectral')
  assert.equal(recipe.predictedHex, shown.predicted)
  assert.equal(entry.attachments.thread, undefined, 'Paint saved a thread nobody was shown')
  for (const ingredient of recipe.ingredients) {
    if (ingredient.weight < .005) continue
    assert.ok(shown.ingredients.includes(ingredient.pigment.name), 'Saved ingredient differs from the displayed recipe')
    const amount = recipe.paintable ? `${ingredient.parts} ${ingredient.parts === 1 ? 'part' : 'parts'}` : `${Math.round(ingredient.weight * 100)}%`
    assert.ok(shown.ingredients.includes(amount), 'Saved amount differs from the displayed recipe')
  }
  return { entry, shown }
}

async function assertLayout(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow')
  const box = await paint(page).boundingBox()
  assert.ok(box.width >= 250, 'Recipe is too narrow to use')
}

async function touchGestures(page) {
  const cdp = await page.context().newCDPSession(page)
  const box = await canvas(page).boundingBox()
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  const touch = (id, x, y) => ({ id, x, y, radiusX: 2, radiusY: 2 })
  const dispatch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  const before = await hexReadout(page).innerText()
  await dispatch('touchStart', [touch(1, x - 30, y), touch(2, x + 30, y)])
  await dispatch('touchMove', [touch(1, x - 70, y), touch(2, x + 70, y)])
  await dispatch('touchEnd', [])
  const fit = page.getByTitle('Fit to window (0)')
  assert.notEqual(await fit.innerText(), 'Fit', 'Pinch did not zoom')
  await dispatch('touchStart', [touch(1, x, y)])
  await dispatch('touchMove', [touch(1, x + 24, y + 15)])
  await dispatch('touchEnd', [])
  assert.equal(await hexReadout(page).innerText(), before, 'Pan accidentally changed the sample')
  await fit.tap()
  // The view glides back over about a quarter of a second.
  await page.waitForFunction(() => document.querySelector('[title="Fit to window (0)"]')?.textContent.trim() === 'Fit')
  await dispatch('touchStart', [touch(1, box.x + box.width * .35, y)])
  await page.waitForTimeout(450) // deliberate long press, longer than the gesture threshold
  assert.equal(await hexReadout(page).innerText(), '#C65D3B', 'Long press did not sample')
  await dispatch('touchEnd', [])
  await cdp.detach()
}

async function runViewport(name, options) {
  const context = await browser.newContext(options)
  const page = await context.newPage()
  const issues = watch(page)
  try {
    // Delay real worker requests to exercise the interval after debounce and before a result arrives.
    await context.addInitScript(() => {
      const post = Worker.prototype.postMessage
      Worker.prototype.postMessage = function (...args) { setTimeout(() => post.apply(this, args), 350) }
    })
    await page.goto(origin, { waitUntil: 'networkidle' })
    await openTerracotta(page)
    await pick(page, .5, options.hasTouch, '#C45C3E')
    await waitForRecipe(page, '#C45C3E')
    await saveAndRead(page, options.hasTouch, '#C45C3E')
    await upload(page, fixture, options.hasTouch)
    await pick(page, .35, options.hasTouch, '#C65D3B')
    const warm = await waitForRecipe(page, '#C65D3B')
    await pick(page, .65, options.hasTouch, '#397DA8')
    await page.waitForTimeout(180) // debounce elapsed; worker request is deliberately still pending
    assert.equal(await paint(page).getAttribute('aria-busy'), 'true')
    assert.equal(await page.getByRole('img', { name: /^Target .*predicted mix/ }).count(), 0, 'An old recipe is paired with the new target')
    assert.ok(await saveButton(page).isDisabled(), 'Save is enabled for an unfinished recipe')
    const cool = await waitForRecipe(page, '#397DA8')
    assert.notEqual(warm.predicted, cool.predicted)
    if (options.hasTouch) {
      await touchGestures(page)
      await pick(page, .65, true, '#397DA8', false)
      await waitForRecipe(page, '#397DA8')
    }
    // Value view changes only the picture presentation, never the sampled source color.
    await tap(page, page.getByRole('button', { name: 'Value', exact: true }), options.hasTouch)
    await pick(page, .65, options.hasTouch, '#397DA8', false)
    await waitForRecipe(page, '#397DA8')
    await tap(page, page.getByRole('button', { name: 'Value', exact: true }), options.hasTouch)
    const saved = await saveAndRead(page, options.hasTouch, '#397DA8')
    assert.equal(saved.entry.source.pictureName, 'sample-blocks.png')
    await assertLayout(page)
    await paint(page).scrollIntoViewIfNeeded()
    await page.screenshot({ path: path.join(artifacts, `${name}-saved.png`), fullPage: true })
    // Replacing an open image with invalid data must keep the current result and expose the error.
    await upload(page, { name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not an image') }, options.hasTouch)
    const uploadError = page.getByRole('alert').filter({ hasText: 'Couldn’t open that picture' })
    await uploadError.waitFor()
    const errorBox = await uploadError.boundingBox()
    assert.ok(errorBox.y >= 0 && errorBox.y + errorBox.height <= options.viewport.height, 'Upload error is outside the visible viewport')
    await page.screenshot({ path: path.join(artifacts, `${name}-upload-error.png`), fullPage: true })
    assert.equal(await hexReadout(page).innerText(), '#397DA8')
    await page.reload({ waitUntil: 'networkidle' })
    assert.equal(await canvas(page).count(), 0, 'The source picture is deliberately not persisted')
    await showDisclosure(page, 'Library')
    const recoveredButton = page.getByRole('button', { name: 'Open saved color #397DA8', exact: true })
    await recoveredButton.waitFor()
    await page.screenshot({ path: path.join(artifacts, `${name}-welcome-recovery.png`), fullPage: true })
    await tap(page, recoveredButton, options.hasTouch)
    const recovered = await waitForRecipe(page, '#397DA8')
    assert.deepEqual(recovered, saved.shown, 'Reload changed the saved recipe')
    await paint(page).getByText(/Restored as saved/).waitFor()
    await paint(page).scrollIntoViewIfNeeded()
    await page.screenshot({ path: path.join(artifacts, `${name}-recovered.png`), fullPage: true })
    assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).colors.find(color => color.hex === '#397DA8'), savedKey), saved.entry)
    // Recalculate with a changed palette, then recover the original snapshot without changing it.
    await tap(page, page.getByRole('button', { name: 'Make a new recipe' }), options.hasTouch)
    await page.locator('summary').filter({ hasText: 'Your paints' }).click()
    await page.getByRole('button', { name: 'Use my own paints…' }).click()
    await page.getByRole('button', { name: 'Remove Phthalo Blue', exact: true }).click()
    await page.getByRole('button', { name: 'Remove Cadmium Red', exact: true }).click()
    await page.reload({ waitUntil: 'networkidle' })
    await showDisclosure(page, 'Library')
    await tap(page, page.getByRole('button', { name: 'Open saved color #397DA8', exact: true }), options.hasTouch)
    assert.deepEqual(await waitForRecipe(page, '#397DA8'), saved.shown, 'Palette changes rewrote the saved recipe')
    assert.deepEqual(issues, [], 'Browser console failures')
    console.log(`${name}: passed`)
    results.push({ name, status: 'passed', demo: '#C45C3E', uploaded: ['#C65D3B', '#397DA8'], saved: saved.entry, touch: !!options.hasTouch, consoleIssues: issues })
  } catch (error) {
    results.push({ name, status: 'failed', consoleIssues: issues, body: (await page.locator('body').innerText()).slice(0,3000) })
    await page.screenshot({ path: path.join(artifacts, `${name}-failure.png`), fullPage: true }).catch(() => {})
    throw error
  } finally { await context.close() }
}

// The welcome's demo opens a real picture (lib/demoPicture.ts) with a first sample already taken.
async function demoFlow(name, options) {
  const context = await browser.newContext(options)
  const page = await context.newPage()
  const issues = watch(page)
  try {
    await page.goto(origin, { waitUntil: 'networkidle' })
    await tap(page, page.getByRole('button', { name: 'Try a demo in Paint', exact: true }), options.hasTouch)
    await canvas(page).waitFor({ state: 'visible' })
    await hexReadout(page).waitFor()
    const hex = await hexReadout(page).innerText()
    assert.equal(hex, '#DAC49F', 'The demo’s first sample moved; re-check lib/demoPicture.ts')
    await waitForRecipe(page, hex)
    assert.equal(await page.getByText(/^DMC \S+$/).count(), 0, 'Paint shows a thread match')
    // Plan is one click away. The demo was chosen as a fair repaint at the default 8 piles (29.6% off); since value
    // equalization (plan.ts `valueEqualize`, 2026-11-23, owner's call) it read as a rough one (31.6%); with Burnt
    // Sienna in the web default palette (2026-11-24) it is fair again, only just (29.7%, the band ends at 30%).
    await tap(page, page.getByRole('button', { name: 'Plan', exact: true }), options.hasTouch)
    await page.getByRole('heading', { name: 'A fair repaint' }).waitFor({ timeout: 30000 })
    await page.screenshot({ path: path.join(artifacts, `demo-${name}.png`) })
    // The same demo in Thread: the same sample, its thread, and no recipe.
    await page.reload({ waitUntil: 'networkidle' })
    await tap(page, page.getByRole('button', { name: 'Try a demo in Thread', exact: true }), options.hasTouch)
    await page.getByText('DMC 3823', { exact: true }).first().waitFor()
    assert.equal(await paint(page).count(), 0, 'Thread shows a paint recipe')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow')
    await page.screenshot({ path: path.join(artifacts, `demo-thread-${name}.png`) })
    assert.deepEqual(issues, [])
    results.push({ name: `demo-${name}`, status: 'passed', hex })
  } finally { await context.close() }
}

async function storageFailures() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  const issues = watch(page)
  await page.goto(origin, { waitUntil: 'networkidle' })
  await page.evaluate(key => localStorage.setItem(key, '["#397da8"]'), legacyKey) // an old save: hex only
  await page.reload({ waitUntil: 'networkidle' })
  await showDisclosure(page, 'Library')
  await page.getByRole('button', { name: 'Open saved color #397DA8' }).click()
  await waitForRecipe(page, '#397DA8')
  await page.evaluate(key => {
    const write = Storage.prototype.setItem
    window.restoreStorage = () => { Storage.prototype.setItem = write }
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException('Test quota failure', 'QuotaExceededError')
      write.call(this, name, value)
    }
  }, savedKey)
  await saveButton(page).click()
  const saveError = page.getByRole('alert').filter({ hasText: 'Couldn’t save changes' })
  await saveError.waitFor()
  const errorBox = await saveError.boundingBox()
  assert.ok(errorBox.y >= 0 && errorBox.y + errorBox.height <= 720, 'Save error is outside the visible viewport')
  await page.screenshot({ path: path.join(artifacts, 'storage-error.png'), fullPage: true })
  assert.equal(await page.getByRole('button', { name: 'Saved on this device', exact: true }).count(), 0)
  assert.equal(await page.evaluate(key => localStorage.getItem(key), savedKey), null, 'A failed save left a partial library')
  assert.equal(await page.evaluate(key => localStorage.getItem(key), legacyKey), '["#397da8"]')
  await page.evaluate(() => window.restoreStorage())
  await saveAndRead(page, false, '#397DA8')
  assert.equal(await page.evaluate(key => localStorage.getItem(key), legacyKey), '["#397da8"]', 'The old save was modified')
  await page.evaluate(key => localStorage.setItem(key, '{damaged'), savedKey)
  await page.reload({ waitUntil: 'networkidle' })
  await showDisclosure(page, 'Library')
  await page.getByRole('alert').filter({ hasText: 'Saved colors couldn’t be read' }).waitFor()
  await openTerracotta(page)
  await pick(page, .5, false, '#C45C3E')
  await waitForRecipe(page, '#C45C3E')
  assert.ok(await saveButton(page).isDisabled(), 'Save must be disabled when existing data cannot be read')
  assert.equal(await page.evaluate(key => localStorage.getItem(key), savedKey), '{damaged', 'A damaged library was overwritten')
  // An unreadable old save is kept too, when there is no new library yet.
  await page.evaluate(([key, old]) => { localStorage.removeItem(key); localStorage.setItem(old, '{damaged') }, [savedKey, legacyKey])
  await page.reload({ waitUntil: 'networkidle' })
  await showDisclosure(page, 'Library')
  await page.getByRole('alert').filter({ hasText: 'Saved colors couldn’t be read' }).waitFor()
  assert.equal(await page.evaluate(key => localStorage.getItem(key), legacyKey), '{damaged', 'A damaged old save was overwritten')
  assert.deepEqual(issues, [])
  await context.close()
  results.push({ name: 'storage-boundaries', status: 'passed', checks: ['legacy migration', 'failed save is visible and retryable', 'unreadable saves preserved'] })
}

async function imageAndSolverBoundaries() {
  const context = await browser.newContext()
  await context.addInitScript(() => {
    const decode = window.createImageBitmap
    window.createImageBitmap = async (...args) => {
      if (args[0]?.name === 'slow.png') await new Promise(resolve => setTimeout(resolve, 600))
      return decode(...args)
    }
    // Worker failure must retain the same spectral solver, not substitute a traditional recipe.
    window.Worker = class { constructor() { throw new Error('Test worker unavailable') } }
  })
  const page = await context.newPage()
  const issues = watch(page)
  await page.goto(origin, { waitUntil: 'networkidle' })
  const input = page.locator('input[type=file][accept="image/*"]')
  await input.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') })
  await page.getByRole('alert').filter({ hasText: 'That file isn’t a picture.' }).waitFor()
  await input.setInputFiles({ name: 'slow.png', mimeType: 'image/png', buffer: await readFile(fixture) })
  await page.getByRole('button', { name: 'Open in Paint', exact: true }).click()
  await page.getByRole('status').filter({ hasText: 'Opening picture…' }).waitFor()
  // A newer choice wins even when the older image finishes decoding last.
  await openTerracotta(page)
  await pick(page, .5, false, '#C45C3E')
  await waitForRecipe(page, '#C45C3E')
  await page.waitForTimeout(700)
  await pick(page, .35, false, '#C45C3E', false)
  await waitForRecipe(page, '#C45C3E')
  await page.evaluate(() => localStorage.setItem('colorwizard-palettes', JSON.stringify({ state: { palettes: [{
    id: 'empty', name: 'Empty test palette', colors: [], isActive: true, isDefault: false, createdAt: 0,
  }] }, version: 0 })))
  await page.reload({ waitUntil: 'networkidle' })
  await openTerracotta(page)
  await pick(page, .5, false, '#C45C3E')
  await page.getByRole('alert').filter({ hasText: 'Couldn’t calculate a paint recipe.' }).waitFor()
  assert.equal(await paint(page).getAttribute('aria-busy'), 'false', 'Failed solver must not show endless loading')
  // The color is the durable thing: it can still be kept without a recipe once the solver has given up.
  await page.locator('section[aria-label="Keep this color"] button:not([disabled])').waitFor()
  await page.getByRole('button', { name: 'Try recipe again' }).click()
  await page.getByRole('alert').filter({ hasText: 'Couldn’t calculate a paint recipe.' }).waitFor()
  await page.locator('summary').filter({ hasText: 'Your paints' }).click()
  await page.getByRole('button', { name: 'Back to Core six + Burnt Sienna' }).click()
  await waitForRecipe(page, '#C45C3E')
  assert.deepEqual(issues, [])
  await context.close()
  results.push({ name: 'image-and-solver-boundaries', status: 'passed', checks: ['invalid file', 'visible loading', 'last image choice wins', 'worker failure uses spectral fallback', 'solver failure is actionable', 'palette recovery'] })
}

async function artworkUpload(touch) {
  // Upload an existing detailed image as JPEG as well as the flat PNG fixture and demo.
  const file = path.join(artifacts, 'pigment-reference.jpg')
  await sharp('public/images/welcome-pigment-cutout.webp').flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toFile(file)
  const metadata = await sharp(file).metadata()
  const center = await sharp(file).extract({ left: Math.floor(metadata.width / 2) - 1, top: Math.floor(metadata.height / 2) - 1, width: 3, height: 3 }).raw().toBuffer()
  const expected = [0, 1, 2].map(channel => Math.round(Array.from({ length: 9 }, (_, i) => center[i * 3 + channel]).reduce((a, b) => a + b, 0) / 9))
  const context = await browser.newContext({ viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: touch, isMobile: touch })
  const page = await context.newPage(); const issues = watch(page)
  await page.goto(origin, { waitUntil: 'networkidle' })
  const chooser = page.waitForEvent('filechooser')
  await tap(page, page.getByRole('button', { name: 'Open a picture in Paint', exact: true }), touch)
  await (await chooser).setFiles(file)
  await canvas(page).waitFor({ state: 'visible' })
  await page.waitForFunction(() => document.querySelector('canvas[aria-label^="Your picture."]')?.width > 300)
  await pick(page, .5, touch, '', false)
  await hexReadout(page).waitFor()
  const hex = await hexReadout(page).innerText()
  const actual = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
  assert.ok(actual.every((channel, i) => Math.abs(channel - expected[i]) <= 2), `JPEG sample ${actual} differs from independent source average ${expected}`)
  const saved = await saveAndRead(page, touch, hex)
  await page.reload({ waitUntil: 'networkidle' })
  await showDisclosure(page, 'Library')
  await tap(page, page.getByRole('button', { name: `Open saved color ${hex}` }), touch)
  assert.deepEqual(await waitForRecipe(page, hex), saved.shown)
  await page.screenshot({ path: path.join(artifacts, `artwork-${touch ? 'phone' : 'desktop'}.png`), fullPage: true })
  assert.deepEqual(issues, [])
  results.push({ name: `jpeg-upload-${touch ? 'phone' : 'desktop'}`, status: 'passed', expectedRgb: expected, sampledHex: hex, saved: saved.entry })
  await context.close()
}

async function workbenchFlow(touch) {
  const context = await browser.newContext({ viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: touch, isMobile: touch })
  const page = await context.newPage()
  const cleanRoute = await context.request.get(`${origin}/workbench`)
  const url = cleanRoute.ok() ? `${origin}/workbench` : `${origin}/workbench.html`
  const issues = watch(page)
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /Try demo color Terracotta/i }).click()
  const recipe = page.getByRole('region', { name: 'Paint recipe', exact: true })
  await recipe.locator('.mixed-preview-swatches code').nth(1).waitFor()
  assert.equal(await recipe.locator('.mixed-preview-swatches code').first().innerText(), '#C45C3E')
  const predicted = await recipe.locator('.mixed-preview-swatches code').nth(1).innerText()
  await page.evaluate(() => {
    const write = Storage.prototype.setItem
    window.restoreStorage = () => { Storage.prototype.setItem = write }
    Storage.prototype.setItem = function (key, value) {
      if (key === 'colorwizard-session') throw new DOMException('Test quota failure', 'QuotaExceededError')
      write.call(this, key, value)
    }
  })
  await page.getByRole('button', { name: 'Save Color', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: 'Couldn’t save this color.' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Color Saved', exact: true }).count(), 0)
  await page.evaluate(() => window.restoreStorage())
  await page.getByRole('button', { name: 'Save Color', exact: true }).click()
  await page.getByRole('button', { name: 'Color Saved', exact: true }).waitFor()
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('colorwizard-session')).state.pinnedColors[0])
  assert.equal(stored.hex.toUpperCase(), '#C45C3E')
  assert.equal(stored.spectralRecipe.predictedHex.toUpperCase(), predicted)
  await page.reload({ waitUntil: 'networkidle' })
  if (touch) await page.getByRole('button', { name: 'Open navigation menu', exact: true }).tap()
  else await page.locator('summary').filter({ hasText: 'Studio Tools' }).click()
  await page.getByRole('button', { name: /Saved Colors/ }).click()
  const samples = page.getByRole('region', { name: 'Saved samples', exact: true })
  await samples.locator('summary').filter({ hasText: '#C45C3E' }).click()
  const text = await samples.innerText()
  assert.ok(text.includes(`Predicted ${stored.spectralRecipe.predictedHex}`))
  for (const ingredient of stored.spectralRecipe.ingredients) {
    assert.ok(text.includes(ingredient.pigment.name))
    const amount = stored.spectralRecipe.paintable ? `${ingredient.parts} ${ingredient.parts === 1 ? 'part' : 'parts'}` : `${Math.round(ingredient.weight * 100)}%`
    assert.ok(text.includes(amount))
  }
  for (const step of stored.spectralRecipe.steps) assert.ok(text.includes(step.replaceAll('**', '')))
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('colorwizard-session')).state.pinnedColors[0]), stored)
  // Text in the DOM is insufficient: the recipe must be reachable inside the clipped tool panel.
  for (const line of [samples.locator('li').first(), samples.locator('li').last()]) {
    await line.scrollIntoViewIfNeeded()
    const readable = await line.evaluate(element => {
      const rect = element.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      return rect.top >= 0 && rect.bottom <= innerHeight && (hit === element || element.contains(hit))
    })
    assert.ok(readable, 'Saved recipe is clipped or covered and cannot be read')
  }
  await samples.locator('summary').scrollIntoViewIfNeeded()
  await page.screenshot({ path: path.join(artifacts, `workbench-${touch ? 'phone' : 'desktop'}-recovered.png`), fullPage: true })
  assert.deepEqual(issues, [])
  results.push({ name: `workbench-${touch ? 'phone' : 'desktop'}`, status: 'passed', target: '#C45C3E', predicted, checks: ['demo recipe', 'failed save retry', 'saved snapshot recovered through Studio Tools'] })
  await context.close()
}

async function understandFlow(name, options) {
  const context = await browser.newContext(options)
  const page = await context.newPage()
  const issues = watch(page)
  const touch = !!options.hasTouch
  try {
    await page.goto(origin, { waitUntil: 'networkidle' })
    const input = await typeFirst(page, touch)
    await input.fill('zzz')
    await input.press('Enter')
    await page.getByRole('alert').filter({ hasText: 'Enter a hex code' }).waitFor()
    await input.fill('#4f7a3a')
    await input.press('Enter')
    assert.equal(await hexReadout(page).innerText(), '#4F7A3A')
    await showDisclosure(page, 'Explore this color')
    const understanding = page.getByTestId('understanding')
    await understanding.waitFor()
    assert.match(await understanding.innerText(), /^THIS COLOR\s+A cool, mid-value, muted yellow-green\./i)
    for (const label of ['Lighter', 'Darker', 'Softer', 'Stronger', 'Leans warmer', 'Leans cooler', 'Opposite']) {
      assert.equal(await understanding.getByRole('button', { name: new RegExp(`^${label}:`) }).count(), 1, `Missing ${label}`)
    }
    // Technical values stay closed until asked for.
    const technical = understanding.locator('details').filter({ hasText: 'Technical values' })
    assert.equal(await technical.evaluate(el => el.open), false)
    await technical.locator('summary').scrollIntoViewIfNeeded()
    await technical.locator('summary').click()
    assert.match(await technical.innerText(), /OKLCH/)
    // The recipe still arrives for a typed color, and a relationship opens as a color of its own.
    await waitForRecipe(page, '#4F7A3A')
    // Every result says how it was found (the thread's own note is checked in sectionsFlow).
    await showDisclosure(page, 'About this mix')
    await page.locator('details[data-topic="name"]').waitFor()
    const chips = { name: 'Catalog match', relationships: 'Calculated', paint: 'Calculated' }
    for (const [topic, chip] of Object.entries(chips)) {
      const note = page.locator(`details[data-topic="${topic}"]`)
      assert.equal(await note.count(), 1, `Missing basis note for ${topic}`)
      assert.equal(await note.evaluate(el => el.open), false)
      await note.locator('summary').scrollIntoViewIfNeeded()
      await note.locator('summary').click()
      const text = await note.innerText()
      assert.ok(text.includes(chip), `${topic} should say ${chip}`)
      assert.ok(text.includes('No physical check has been done.'), `${topic} should say it is not physically verified`)
    }
    assert.match(await page.locator('details[data-topic="paint"]').innerText(), /Nothing was mixed or measured/)
    await page.screenshot({ path: path.join(artifacts, `${name}-basis.png`), fullPage: true })
    const opposite = understanding.getByRole('button', { name: /^Opposite:/ })
    const target = (await opposite.getAttribute('aria-label')).match(/#[0-9A-F]{6}/)[0]
    await tap(page, opposite, touch)
    // The opposite is usually outside what the paints can mix, so check that a recipe arrived, not how close it is.
    await page.waitForFunction(hex => document.querySelector('[data-recipe-target]')?.getAttribute('data-recipe-target') === hex, target)
    assert.equal(await hexReadout(page).innerText(), target)
    assert.notEqual(target, '#4F7A3A')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow')
    for (const swatch of [understanding.getByRole('button').first(), understanding.getByRole('button').last()]) {
      await swatch.scrollIntoViewIfNeeded()
      const readable = await swatch.evaluate(element => {
        const rect = element.getBoundingClientRect()
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
        return rect.top >= 0 && rect.bottom <= innerHeight && (hit === element || element.contains(hit))
      })
      assert.ok(readable, 'A relationship swatch is clipped or covered')
    }
    await page.screenshot({ path: path.join(artifacts, `${name}-understand.png`), fullPage: true })
    assert.deepEqual(issues, [], 'Browser console failures')
    console.log(`${name}-understand: passed`)
    results.push({ name: `${name}-understand`, status: 'passed', typed: '#4F7A3A', opened: target, touch, consoleIssues: issues })
  } catch (error) {
    results.push({ name: `${name}-understand`, status: 'failed', consoleIssues: issues, body: (await page.locator('body').innerText()).slice(0, 3000) })
    await page.screenshot({ path: path.join(artifacts, `${name}-understand-failure.png`), fullPage: true }).catch(() => {})
    throw error
  } finally { await context.close() }
}

async function keepFlow(name, options) {
  const context = await browser.newContext(options)
  const page = await context.newPage()
  const issues = watch(page)
  const touch = !!options.hasTouch
  const keepSection = page.getByRole('region', { name: 'Keep this color', exact: true })
  const typeColor = async hex => {
    await tap(page, page.getByRole('button', { name: 'Color…', exact: true }), touch)
    const input = page.getByLabel('Color as a hex code')
    await input.fill(hex)
    await input.press('Enter')
    assert.equal(await hexReadout(page).innerText(), hex)
  }
  try {
    await page.goto(origin, { waitUntil: 'networkidle' })
    await typeFirst(page, touch, '#4F7A3A')
    assert.ok(await saveButton(page).isDisabled(), 'Save is enabled before the recipe arrives')
    await waitForRecipe(page, '#4F7A3A')
    await tap(page, saveButton(page), touch)
    await keepSection.getByRole('button', { name: 'Saved on this device', exact: true }).waitFor()
    await keepSection.getByText('Saved to Library.').waitFor()
    let stored = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), savedKey)
    assert.equal(stored.colors.length, 1)
    const first = stored.colors[0]
    assert.ok(first.nameSnapshot && first.attachments.paint && !first.attachments.thread && first.collectionIds.length === 0)
    // A note is saved when you leave the field.
    await showDisclosure(page, 'Notes and collections')
    await page.getByLabel('Note').fill('Leaves, second pass')
    await page.getByLabel('Note').blur()
    await page.getByText('Note saved.').waitFor()
    // Reload: the color, its recipe and its note come back as saved.
    await page.reload({ waitUntil: 'networkidle' })
    await showDisclosure(page, 'Library')
    await tap(page, page.getByRole('button', { name: 'Open saved color #4F7A3A', exact: true }), touch)
    await showDisclosure(page, 'Notes and collections')
    await keepSection.getByRole('button', { name: 'Saved on this device', exact: true }).waitFor()
    assert.equal(await page.getByLabel('Note').inputValue(), 'Leaves, second pass')
    assert.deepEqual((await waitForRecipe(page, '#4F7A3A')).predicted, first.attachments.paint.recipe.predictedHex)
    // The same color again updates the reference. No twin, the note stays.
    await typeColor('#4F7A3A')
    await waitForRecipe(page, '#4F7A3A')
    assert.equal(await page.getByLabel('Note').inputValue(), 'Leaves, second pass')
    await tap(page, page.getByRole('button', { name: 'Update saved color', exact: true }), touch)
    await keepSection.getByText('Updated the saved color.').waitFor()
    stored = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), savedKey)
    assert.equal(stored.colors.length, 1, 'Saving the same color twice made a twin')
    assert.equal(stored.colors[0].id, first.id)
    assert.equal(stored.colors[0].note, 'Leaves, second pass')
    assert.equal(stored.colors[0].createdAt, first.createdAt)
    assert.ok(stored.colors[0].updatedAt >= first.updatedAt)
    // Removing it leaves nothing behind.
    await showDisclosure(page, 'Library')
    if (!touch) await page.getByRole('button', { name: 'Open saved color #4F7A3A', exact: true }).hover() // the × shows on hover
    await tap(page, page.getByRole('button', { name: 'Remove saved color #4F7A3A', exact: true }), touch)
    stored = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), savedKey)
    assert.equal(stored.colors.length, 0)
    await page.getByRole('button', { name: 'Save color', exact: true }).waitFor()
    assert.equal(await keepSection.getByText('Updated the saved color.').count(), 0, 'A removed color still says it was saved')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow')
    await page.screenshot({ path: path.join(artifacts, `${name}-keep.png`), fullPage: true })
    assert.deepEqual(issues, [], 'Browser console failures')
    console.log(`${name}-keep: passed`)
    results.push({ name: `${name}-keep`, status: 'passed', touch, consoleIssues: issues })
  } catch (error) {
    results.push({ name: `${name}-keep`, status: 'failed', consoleIssues: issues, body: (await page.locator('body').innerText()).slice(0, 3000) })
    await page.screenshot({ path: path.join(artifacts, `${name}-keep-failure.png`), fullPage: true }).catch(() => {})
    throw error
  } finally { await context.close() }
}

/** Two tabs share one saved library, so neither may write over what the other saved. */
async function tabsFlow(name, options) {
  const context = await browser.newContext(options)
  const pages = [await context.newPage(), await context.newPage()]
  const issues = pages.map(watch)
  const touch = !!options.hasTouch
  const [first, second] = pages
  const stored = () => first.evaluate(key => JSON.parse(localStorage.getItem(key)).colors, savedKey)
  const hexes = async () => (await stored()).map(color => color.hex)
  const savedIn = (page, hex) => page.getByRole('button', { name: `Open saved color ${hex}`, exact: true })
  try {
    for (const page of pages) await page.goto(origin, { waitUntil: 'networkidle' })
    await typeFirst(first, touch, '#4F7A3A')
    await typeFirst(second, touch, '#C45C3E')
    await saveAndRead(first, touch, '#4F7A3A')
    await saveAndRead(second, touch, '#C45C3E')
    assert.deepEqual(await hexes(), ['#4F7A3A', '#C45C3E'], 'Saving in one tab dropped a color saved in the other')

    // Each tab shows what the other saved, and a note changed there isn't put back by leaving the field here.
    await showDisclosure(first, 'Library')
    await savedIn(first, '#C45C3E').waitFor()
    await tap(first, savedIn(first, '#C45C3E'), touch)
    for (const page of pages) await showDisclosure(page, 'Notes and collections')
    await second.getByLabel('Note').fill('Brick wall')
    await second.getByLabel('Note').blur()
    await first.waitForFunction(() => document.querySelector('#saved-note')?.value === 'Brick wall')
    await first.getByLabel('Note').focus()
    await first.getByLabel('Note').blur()
    assert.equal((await stored())[1].note, 'Brick wall')

    // A color removed in one tab stays removed when the other saves.
    if (!touch) await savedIn(first, '#4F7A3A').hover()
    await tap(first, first.getByRole('button', { name: 'Remove saved color #4F7A3A', exact: true }), touch)
    await second.getByLabel('Note').fill('Brick wall, shaded side')
    await second.getByLabel('Note').blur()
    assert.deepEqual((await stored()).map(({ hex, note }) => [hex, note]), [['#C45C3E', 'Brick wall, shaded side']])
    assert.deepEqual(issues, [[], []], 'Browser console failures')
    console.log(`${name}-tabs: passed`)
    results.push({ name: `${name}-tabs`, status: 'passed', touch, consoleIssues: issues })
  } finally { await context.close() }
}

/** A picture pasted while a note is being typed replaces the color, but not before the note is saved. */
async function pasteOverNoteFlow(name, options) {
  const context = await browser.newContext(options)
  const page = await context.newPage()
  const issues = watch(page)
  try {
    await page.goto(origin, { waitUntil: 'networkidle' })
    await typeFirst(page, !!options.hasTouch, '#4F7A3A')
    await saveAndRead(page, !!options.hasTouch, '#4F7A3A')
    await showDisclosure(page, 'Notes and collections')
    await page.getByLabel('Note').fill('Leaves, second pass')
    await page.getByLabel('Note').evaluate((field, base64) => {
      const clipboardData = new DataTransfer()
      clipboardData.items.add(new File([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], 'pasted.png', { type: 'image/png' }))
      field.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    }, (await readFile(terracottaFixture)).toString('base64'))
    await canvas(page).waitFor({ state: 'visible' })
    await page.locator('#saved-note').waitFor({ state: 'detached' })
    const [saved] = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).colors, savedKey)
    assert.equal(saved.note, 'Leaves, second pass', 'Pasting a picture lost the note being typed')
    assert.deepEqual(issues, [], 'Browser console failures')
    console.log(`${name}-paste-over-note: passed`)
    results.push({ name: `${name}-paste-over-note`, status: 'passed', touch: !!options.hasTouch, consoleIssues: issues })
  } finally { await context.close() }
}

async function collectionsFlow(name, options) {
  const context = await browser.newContext(options)
  const page = await context.newPage()
  const issues = watch(page)
  const touch = !!options.hasTouch
  const notes = page.locator('details').filter({ has: page.locator('summary').filter({ hasText: /^Notes and collections$/ }) })
  const filters = page.getByRole('group', { name: 'Show collection', exact: true })
  const library = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), savedKey)
  const chips = () => page.getByRole('button', { name: /^Open saved color #/ })
  const typeColor = async hex => {
    await tap(page, page.getByRole('button', { name: 'Color…', exact: true }), touch)
    const input = page.getByLabel('Color as a hex code')
    await input.fill(hex)
    await input.press('Enter')
    assert.equal(await hexReadout(page).innerText(), hex)
  }
  const newCollection = async title => {
    await showDisclosure(page, 'Notes and collections')
    await tap(page, notes.getByRole('button', { name: 'New collection…', exact: true }), touch)
    await notes.getByLabel('Collection name').fill(title)
    await notes.getByLabel('Collection name').press('Enter')
  }
  try {
    await page.goto(origin, { waitUntil: 'networkidle' })
    await typeFirst(page, touch, '#4F7A3A')
    await saveAndRead(page, touch, '#4F7A3A')
    await typeColor('#C45C3E')
    await saveAndRead(page, touch, '#C45C3E')
    assert.equal(await filters.count(), 0, 'Filters show before any collection exists')

    // A new collection takes the color it was made from.
    await newCollection('Roof')
    await notes.getByRole('checkbox', { name: 'Roof', exact: true }).waitFor()
    assert.equal(await notes.getByRole('checkbox', { name: 'Roof', exact: true }).isChecked(), true)
    let stored = await library()
    assert.deepEqual(stored.collections.map(c => c.name), ['Roof'])
    const roof = stored.collections[0].id
    assert.deepEqual(stored.colors.find(c => c.hex === '#C45C3E').collectionIds, [roof])
    assert.deepEqual(stored.colors.find(c => c.hex === '#4F7A3A').collectionIds, [])

    // A name already used is explained, and nothing is created.
    await newCollection('  roof ')
    await notes.getByRole('alert').filter({ hasText: 'already have a collection' }).waitFor()
    assert.equal((await library()).collections.length, 1)
    await notes.getByLabel('Collection name').press('Escape')

    // Put the other color in Roof, then give it a collection of its own and take it out of Roof.
    await showDisclosure(page, 'Library')
    await tap(page, page.getByRole('button', { name: 'Open saved color #4F7A3A', exact: true }), touch)
    await showDisclosure(page, 'Notes and collections')
    await notes.getByRole('checkbox', { name: 'Roof', exact: true }).check()
    assert.deepEqual((await library()).colors.find(c => c.hex === '#4F7A3A').collectionIds, [roof])
    await newCollection('Walls')
    await notes.getByRole('checkbox', { name: 'Walls', exact: true }).waitFor()
    await notes.getByRole('checkbox', { name: 'Roof', exact: true }).uncheck()
    await notes.scrollIntoViewIfNeeded()
    await page.screenshot({ path: path.join(artifacts, `${name}-collections-picker.png`), fullPage: true })
    stored = await library()
    const walls = stored.collections.find(c => c.name === 'Walls').id
    assert.deepEqual(stored.colors.find(c => c.hex === '#4F7A3A').collectionIds, [walls])
    assert.deepEqual(stored.colors.find(c => c.hex === '#C45C3E').collectionIds, [roof])

    // Filtering the saved strip, and the choices survive a reload.
    await page.reload({ waitUntil: 'networkidle' })
    await showDisclosure(page, 'Library')
    assert.equal(await chips().count(), 2)
    await filters.getByRole('button', { name: /^Roof/ }).click()
    assert.deepEqual(await chips().evaluateAll(list => list.map(el => el.getAttribute('aria-label'))), ['Open saved color #C45C3E'])
    await filters.getByRole('button', { name: /^Walls/ }).click()
    assert.deepEqual(await chips().evaluateAll(list => list.map(el => el.getAttribute('aria-label'))), ['Open saved color #4F7A3A'])
    await filters.getByRole('button', { name: /^All/ }).click()
    assert.equal(await chips().count(), 2)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow')
    await page.screenshot({ path: path.join(artifacts, `${name}-collections.png`), fullPage: true })

    // Deleting a collection takes away the grouping, never the colors.
    await filters.getByRole('button', { name: /^Walls/ }).click()
    await page.getByRole('button', { name: 'Delete this collection…', exact: true }).click()
    await page.getByText('The colors stay saved.').waitFor()
    await page.getByRole('button', { name: 'Keep it', exact: true }).click()
    assert.equal((await library()).collections.length, 2, 'Cancel still deleted the collection')
    await page.getByRole('button', { name: 'Delete this collection…', exact: true }).click()
    await page.getByRole('button', { name: 'Delete collection', exact: true }).click()
    stored = await library()
    assert.deepEqual(stored.collections.map(c => c.name), ['Roof'])
    assert.equal(stored.colors.length, 2)
    assert.deepEqual(stored.colors.find(c => c.hex === '#4F7A3A').collectionIds, [])
    assert.equal(await chips().count(), 2, 'The strip did not return to All')
    assert.deepEqual(issues, [], 'Browser console failures')
    console.log(`${name}-collections: passed`)
    results.push({ name: `${name}-collections`, status: 'passed', touch, consoleIssues: issues })
  } catch (error) {
    results.push({ name: `${name}-collections`, status: 'failed', consoleIssues: issues, body: (await page.locator('body').innerText()).slice(0, 3000) })
    await page.screenshot({ path: path.join(artifacts, `${name}-collections-failure.png`), fullPage: true }).catch(() => {})
    throw error
  } finally { await context.close() }
}

async function backupFlow(name, options) {
  const touch = !!options.hasTouch
  const keepSection = page => page.locator('details').filter({ has: page.locator('summary').filter({ hasText: /^Notes and collections$/ }) })
  const library = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), savedKey)
  const chips = page => page.getByRole('button', { name: /^Open saved color #/ })
  const backupInput = page => page.getByLabel('Backup file', { exact: true })
  const restoreStatus = page => page.locator('[role="status"]').filter({ hasText: /Imported|Everything in that file|Downloaded/ })
  const backupPath = path.join(artifacts, `${name}-backup.json`)
  const issues = []
  const open = async () => {
    const context = await browser.newContext({ ...options, acceptDownloads: true })
    const page = await context.newPage()
    issues.push(...[])
    page.on('pageerror', error => issues.push(`pageerror: ${error.message}`))
    page.on('console', message => { if (message.type() === 'error') issues.push(`${message.type()}: ${message.text()}`) })
    await page.goto(origin, { waitUntil: 'networkidle' })
    return { context, page }
  }
  const typeColor = async (page, hex, first) => {
    if (first) await typeFirst(page, touch, hex)
    else {
      await tap(page, page.getByRole('button', { name: 'Color…', exact: true }), touch)
      const input = page.getByLabel('Color as a hex code')
      await input.fill(hex)
      await input.press('Enter')
    }
    assert.equal(await hexReadout(page).innerText(), hex)
  }
  const first = await open()
  let original
  try {
    // A library with two colors, a note, a collection and recipes.
    await typeColor(first.page, '#4F7A3A', true)
    await saveAndRead(first.page, touch, '#4F7A3A')
    await showDisclosure(first.page, 'Notes and collections')
    await keepSection(first.page).getByLabel('Note').fill('Leaves, second pass')
    await keepSection(first.page).getByLabel('Note').blur()
    await keepSection(first.page).getByText('Note saved.').waitFor()
    await tap(first.page, keepSection(first.page).getByRole('button', { name: 'New collection…', exact: true }), touch)
    await keepSection(first.page).getByLabel('Collection name').fill('Roof')
    await keepSection(first.page).getByLabel('Collection name').press('Enter')
    await keepSection(first.page).getByRole('checkbox', { name: 'Roof', exact: true }).waitFor()
    await typeColor(first.page, '#C45C3E', false)
    await saveAndRead(first.page, touch, '#C45C3E')
    original = await library(first.page)
    assert.equal(original.colors.length, 2)

    // Export: a real download whose contents are exactly what is saved.
    await showDisclosure(first.page, 'Library')
    const download = first.page.waitForEvent('download')
    await tap(first.page, first.page.getByRole('button', { name: 'Download a backup', exact: true }), touch)
    const file = await download
    assert.match(file.suggestedFilename(), /^colorwizard-colors-\d{4}-\d{2}-\d{2}\.json$/)
    await file.saveAs(backupPath)
    const backup = JSON.parse(await readFile(backupPath, 'utf8'))
    assert.equal(backup.format, 'colorwizard-library')
    assert.equal(backup.formatVersion, 2)
    assert.deepEqual(backup.library, original)
    await restoreStatus(first.page).filter({ hasText: 'Pictures aren’t included.' }).waitFor()
  } finally { await first.context.close() }

  const second = await open()
  const { page } = second
  try {
    await showDisclosure(page, 'Library')
    // A browser with nothing saved can restore, and cannot back up nothing.
    assert.equal(await chips(page).count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Download a backup', exact: true }).count(), 0)
    await page.getByRole('button', { name: 'Restore from a backup…', exact: true }).waitFor()

    // Files that are not backups are refused with a reason, and nothing is written.
    const refuse = async (file, text) => {
      await backupInput(page).setInputFiles(file)
      await page.getByRole('alert').filter({ hasText: text }).waitFor()
      assert.equal(await page.evaluate(key => localStorage.getItem(key), savedKey), null, 'A refused file wrote something')
    }
    await refuse({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('{broken') }, 'isn’t readable as JSON')
    await refuse({ name: 'other.json', mimeType: 'application/json', buffer: Buffer.from('{"colors": []}') }, 'isn’t a ColorWizard backup.')
    await refuse({ name: 'newer.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'colorwizard-library', formatVersion: 3, library: {} })) }, 'newer version of ColorWizard')
    await refuse({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'colorwizard-library', formatVersion: 1, library: { version: 2, colors: [{ id: 'x', hex: 'red' }] } })) }, 'looks damaged')

    // A real backup shows what it will do first. Cancel writes nothing.
    await backupInput(page).setInputFiles(backupPath)
    const preview = page.getByRole('group', { name: 'Import preview', exact: true })
    await preview.waitFor()
    await page.screenshot({ path: path.join(artifacts, `${name}-restore-preview.png`), fullPage: true })
    assert.match(await preview.innerText(), /This file has 2 colors and 1 collection\. Importing will add 2 new colors and add 1 collection\. Nothing is deleted\./)
    await preview.getByRole('button', { name: 'Cancel', exact: true }).click()
    assert.equal(await page.evaluate(key => localStorage.getItem(key), savedKey), null, 'Cancel wrote something')

    // Restore into the empty browser: the same library, exactly.
    await backupInput(page).setInputFiles(backupPath)
    await tap(page, preview.getByRole('button', { name: 'Import', exact: true }), touch)
    await restoreStatus(page).filter({ hasText: 'Imported: 2 added, 0 updated, 1 collection added.' }).waitFor()
    assert.deepEqual(await library(page), original)
    assert.equal(await chips(page).count(), 2)
    await page.getByRole('group', { name: 'Show collection', exact: true }).getByRole('button', { name: /^Roof 1/ }).waitFor()
    await showDisclosure(page, 'Library')
    await tap(page, page.getByRole('button', { name: 'Open saved color #4F7A3A', exact: true }), touch)
    await showDisclosure(page, 'Notes and collections')
    assert.equal(await keepSection(page).getByLabel('Note').inputValue(), 'Leaves, second pass')
    assert.equal(await keepSection(page).getByRole('checkbox', { name: 'Roof', exact: true }).isChecked(), true)
    const entry = original.colors.find(color => color.hex === '#4F7A3A')
    assert.deepEqual((await waitForRecipe(page, '#4F7A3A')).predicted, entry.attachments.paint.recipe.predictedHex)

    await showDisclosure(page, 'Library')
    // The same file again changes nothing.
    await backupInput(page).setInputFiles(backupPath)
    await restoreStatus(page).filter({ hasText: 'Everything in that file is already saved here. Nothing changed.' }).waitFor()
    assert.deepEqual(await library(page), original)

    // A newer note here survives the file; a color removed here comes back, and the rest stays as it is.
    await keepSection(page).getByLabel('Note').fill('Newer note, made here')
    await keepSection(page).getByLabel('Note').blur()
    await keepSection(page).getByText('Note saved.').waitFor()
    if (!touch) await page.getByRole('button', { name: 'Open saved color #C45C3E', exact: true }).hover()
    await tap(page, page.getByRole('button', { name: 'Remove saved color #C45C3E', exact: true }), touch)
    assert.equal(await chips(page).count(), 1)
    await backupInput(page).setInputFiles(backupPath)
    assert.match(await preview.innerText(), /Importing will add 1 new color\. 1 color you already have stays as it is\. Nothing is deleted\./)
    await tap(page, preview.getByRole('button', { name: 'Import', exact: true }), touch)
    await restoreStatus(page).filter({ hasText: 'Imported: 1 added, 0 updated, 0 collections added.' }).waitFor()
    const merged = await library(page)
    assert.equal(merged.colors.length, 2)
    assert.equal(merged.colors.find(color => color.hex === '#4F7A3A').note, 'Newer note, made here')
    assert.equal(merged.collections.length, 1, 'Restoring made a second Roof')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow')
    await page.screenshot({ path: path.join(artifacts, `${name}-restore.png`), fullPage: true })

    // When saved data can't be read, restoring is off, so it can't overwrite it.
    await page.evaluate(key => localStorage.setItem(key, '{damaged'), savedKey)
    await page.reload({ waitUntil: 'networkidle' })
    await showDisclosure(page, 'Library')
    await page.getByRole('alert').filter({ hasText: 'Saved colors couldn’t be read' }).waitFor()
    assert.ok(await page.getByRole('button', { name: 'Restore from a backup…', exact: true }).isDisabled())
    assert.equal(await page.evaluate(key => localStorage.getItem(key), savedKey), '{damaged')
    assert.deepEqual(issues.filter(issue => !/Failed to load resource/.test(issue)), [], 'Browser console failures')
    console.log(`${name}-backup: passed`)
    results.push({ name: `${name}-backup`, status: 'passed', touch })
  } catch (error) {
    results.push({ name: `${name}-backup`, status: 'failed', body: (await page.locator('body').innerText()).slice(0, 3000) })
    await page.screenshot({ path: path.join(artifacts, `${name}-backup-failure.png`), fullPage: true }).catch(() => {})
    throw error
  } finally { await second.context.close() }
}

// One-handed thread: no scrolling, and the picture stays put between samples.
async function threadFlow(name, options) {
  const context = await browser.newContext(options)
  const page = await context.newPage(); const issues = watch(page)
  const card = page.getByRole('region', { name: 'Thread', exact: true })
  const number = card.getByRole('strong')
  try {
    await page.goto(origin, { waitUntil: 'networkidle' })
    await openIn(page, 'Paint', fixture)
    await canvas(page).waitFor({ state: 'visible' })
    const paintView = await canvas(page).boundingBox()
    await page.getByRole('button', { name: 'Thread', exact: true }).tap()
    await page.getByText('Tap the picture to find a thread.').waitFor()
    // The picture gets the room the recipe was using.
    await page.waitForFunction(height => document.querySelector('canvas[aria-label^="Your picture."]').getBoundingClientRect().height > height, paintView.height)
    const before = await canvas(page).boundingBox()
    const settle = () => page.waitForFunction(() => document.querySelector('section[aria-label="Thread"]')?.getAttribute('aria-busy') === 'false')
    const seen = []
    for (const fraction of [.25, .75]) {
      await page.touchscreen.tap(before.x + before.width * fraction, before.y + before.height / 2)
      await settle()
      seen.push(await number.innerText())
      const box = await number.boundingBox()
      assert.ok(box.y + box.height <= options.viewport.height, 'The thread number is off screen')
      assert.deepEqual(await canvas(page).boundingBox(), before, 'The picture moved between samples')
    }
    assert.notEqual(seen[0], seen[1], 'Two different colors gave one thread')

    // Trying another thread keeps the sampled color beside it, and Save keeps the one shown.
    const compare = card.getByRole('img')
    const sampled = (await compare.getAttribute('aria-label')).split(',')[0]
    await card.getByRole('group', { name: 'Also close' }).getByRole('button').nth(1).tap()
    assert.ok((await compare.getAttribute('aria-label')).startsWith(`${sampled},`))
    const tried = await number.innerText()
    assert.notEqual(tried, seen[1])
    await card.getByRole('button', { name: 'Save', exact: true }).tap()
    await card.getByRole('button', { name: 'Saved', exact: true }).waitFor()
    const [entry] = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).colors, savedKey)
    assert.equal(`DMC ${entry.attachments.thread.number}`, tried)

    // A color saved only as a thread opens in Thread, with the thread that was kept.
    await page.reload({ waitUntil: 'networkidle' })
    await page.getByRole('heading', { name: 'What are you making?' }).waitFor()
    await showDisclosure(page, 'Library')
    await tap(page, page.getByRole('button', { name: `Open saved color ${entry.hex}` }), true)
    assert.equal(await card.getByRole('strong').innerText(), tried)
    assert.deepEqual(issues, [])
    results.push({ name: `thread-${name}`, status: 'passed', seen, tried })
  } finally { await context.close() }
}

// Paint and Thread are separate tools over one picture and one library.
async function sectionsFlow(name, options) {
  const context = await browser.newContext(options)
  const page = await context.newPage(); const issues = watch(page)
  const touch = !!options.hasTouch
  const question = page.getByRole('heading', { level: 2 }).first()
  const library = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), savedKey)
  const tool = label => page.getByRole('group', { name: 'Tool', exact: true }).getByRole('button', { name: label, exact: true })
  const threadNumber = page.getByText(/^DMC [A-Z0-9]+$/i).first()
  try {
    await page.goto(origin, { waitUntil: 'networkidle' })
    assert.equal(await question.innerText(), 'What are you making?')
    const [paintDoor, threadDoor] = await Promise.all(['Paint', 'Thread'].map(label => page.getByRole('region', { name: label, exact: true }).boundingBox()))
    assert.ok(Math.abs(paintDoor.width - threadDoor.width) < 1 && Math.abs(paintDoor.height - threadDoor.height) < 1 && paintDoor.y === threadDoor.y, 'The doors are not equal')
    assert.ok(paintDoor.y + paintDoor.height <= options.viewport.height, 'The doors are below the first screen')

    // A chooser opened from a door and cancelled does not decide where a later file goes.
    const chooser = page.waitForEvent('filechooser')
    await tap(page, page.getByRole('button', { name: 'Open a picture in Thread', exact: true }), touch)
    await chooser
    await page.evaluate(() => {
      const data = new DataTransfer()
      data.items.add(new File(['not an image'], 'broken.png', { type: 'image/png' }))
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
    })
    await page.getByRole('heading', { name: 'Open broken.png in Paint or Thread?' }).waitFor()
    await page.screenshot({ path: path.join(artifacts, `${name}-doors-ask.png`) })
    // An unreadable picture says so and leaves the welcome as it was.
    await tap(page, page.getByRole('button', { name: 'Open in Thread', exact: true }), touch)
    await page.getByRole('alert').filter({ hasText: 'Couldn’t open that picture' }).waitFor()
    assert.equal(await question.innerText(), 'What are you making?')

    // Thread first: its match, its basis note, no recipe. P is a Paint shortcut and does nothing here.
    const picture = page.waitForEvent('filechooser')
    await tap(page, page.getByRole('button', { name: 'Open a picture in Thread', exact: true }), touch)
    await (await picture).setFiles(fixture)
    await canvas(page).waitFor({ state: 'visible' })
    await pick(page, .65, touch, '#397DA8')
    await threadNumber.waitFor()
    assert.equal(await paint(page).count(), 0, 'Thread shows a paint recipe')
    const note = page.locator('details[data-topic="thread"]')
    assert.match(await note.textContent(), /DMC does not publish color values/)
    await page.keyboard.press('p')
    await page.waitForTimeout(200)
    assert.equal(await tool('Thread').getAttribute('aria-pressed'), 'true', 'P left Thread')
    assert.equal(await page.getByText('A fair repaint').count(), 0)
    const save = page.getByRole('button', { name: touch ? 'Save' : 'Add to tray', exact: true })
    await page.waitForFunction(label => [...document.querySelectorAll('button')].some(b => b.textContent.trim() === label && !b.disabled), touch ? 'Save' : 'Add to tray')
    await tap(page, save, touch)
    await page.waitForFunction(key => localStorage.getItem(key), savedKey)
    const [threadOnly] = (await library()).colors
    assert.equal(threadOnly.hex, '#397DA8')
    assert.ok(threadOnly.attachments.thread && !threadOnly.attachments.paint)

    // Across to Paint with the same color; saving there keeps the thread.
    await tap(page, page.getByRole('button', { name: 'Mix this in paint →', exact: true }), touch)
    await waitForRecipe(page, '#397DA8')
    await tap(page, page.getByRole('button', { name: 'Update saved color', exact: true }), touch)
    await page.getByRole('button', { name: 'Saved on this device', exact: true }).waitFor()
    const both = (await library()).colors
    assert.equal(both.length, 1)
    assert.ok(both[0].attachments.paint)
    assert.deepEqual(both[0].attachments.thread, threadOnly.attachments.thread, 'Saving in Paint changed the saved thread')

    // And back, with the picture still open.
    await tap(page, page.getByRole('button', { name: /^Match this in thread/ }), touch)
    await page.getByText(`DMC ${threadOnly.attachments.thread.number}`, { exact: true }).first().waitFor()
    assert.equal(await canvas(page).count(), 1)

    // Coming back to the site asks again, on a phone too.
    await page.reload({ waitUntil: 'networkidle' })
    assert.equal(await question.innerText(), 'What are you making?')
    // Thread without a picture, then Paint without a picture, then back to the welcome.
    await tap(page, page.getByRole('button', { name: 'Browse DMC threads', exact: true }), touch)
    await page.getByRole('heading', { name: 'DMC Thread Studio' }).waitFor()
    await tap(page, tool('Paint'), touch)
    await page.getByText('Your recipe will appear here.').waitFor()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow')
    await page.screenshot({ path: path.join(artifacts, `${name}-paint-empty.png`) })
    await tap(page, tool('Thread'), touch)
    await tap(page, page.getByRole('button', { name: 'ColorWizard', exact: true }), touch)
    assert.equal(await question.innerText(), 'What are you making?')
    assert.deepEqual(issues, [])
    console.log(`${name}-sections: passed`)
    results.push({ name: `${name}-sections`, status: 'passed', touch })
  } catch (error) {
    await page.screenshot({ path: path.join(artifacts, `${name}-sections-failure.png`) }).catch(() => {})
    throw error
  } finally { await context.close() }
}

// This piece: the threads chosen for one picture. A 1000 px picture of flat blocks and one block of noise, drawn here.
const piecesKey = 'colorwizard-pieces-v1'
const piecePath = path.join(artifacts, 'piece.png')
const pieceCopyPath = path.join(artifacts, 'piece-copy.png')
const GROUND = [700, 520], BLACK = [775, 200], RED = [120, 470], RED_NEAR = [160, 490], RED_FAR = [400, 470], BLUE_NEAR = [120, 540], NOISE = [300, 200]
const PATCHES = ['#C2461B', '#3B7C86', '#6F8F4A', '#D9A441', '#7D4C7F', '#F0B8A8', '#8B8B86']
// Above the zoom buttons, which cover the bottom of the picture on a small phone.
const patchAt = index => [80 + index * 130, 730]
async function drawPiecePicture() {
  const size = 1000
  const data = Buffer.alloc(size * size * 3)
  const fill = (x0, y0, x1, y1, colorAt) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.writeUIntBE(colorAt(), (y * size + x) * 3, 3)
  }
  const flat = hex => () => parseInt(hex.slice(1), 16)
  let seed = 1
  const noise = () => (seed = (seed * 48271) % 2147483647) % 0x1000000
  fill(0, 0, size, size, flat('#F2ECE7'))
  fill(600, 50, 950, 350, flat('#161B13'))
  fill(50, 50, 550, 350, noise)
  fill(50, 400, 450, 515, flat('#A34628'))
  fill(50, 515, 450, 640, flat('#2F6F9F'))
  PATCHES.forEach((hex, index) => fill(20 + index * 130, 690, 140 + index * 130, 880, flat(hex)))
  const picture = () => sharp(data, { raw: { width: size, height: size, channels: 3 } })
  await picture().png().toFile(piecePath)
  // The same pixels in a different file, as if the picture had been exported again.
  await picture().png({ compressionLevel: 1 }).toFile(pieceCopyPath)
}

/** One page of the Thread tool with the piece picture, and the ways to use it by picture pixel. */
async function piecePage(options, acceptDownloads = false) {
  const context = await browser.newContext({ ...options, acceptDownloads })
  const page = await context.newPage()
  const issues = watch(page)
  const touch = !!options.hasTouch
  const button = name => page.getByRole('button', { name, exact: true })
  const press = target => tap(page, typeof target === 'string' ? button(target) : target, touch)
  const compare = page.getByRole('img', { name: /^(Sampled|Corrected) #/ })
  let lastHit = 0, stage = null
  const app = {
    context, page, issues, touch, button, press,
    nearby: page.getByRole('button', { name: /^Used nearby/ }),
    closest: page.getByRole('button', { name: /^Closest in this piece/ }),
    beside: page.getByRole('group', { name: 'Beside', exact: true }),
    async open(file = piecePath) {
      await openIn(page, 'Thread', file)
      await canvas(page).waitFor({ state: 'visible' })
      await page.getByRole('group', { name: 'Brush', exact: true }).waitFor()
      stage = await canvas(page).boundingBox()
    },
    /** The picture is where it was when it opened. */
    still: async () => assert.deepEqual(await canvas(page).boundingBox(), stage, 'The picture moved'),
    /** Another picture, in the tool that is open. */
    async replace(file) {
      await page.setInputFiles('input[type=file][accept="image/*"]', file)
      await compare.waitFor({ state: 'detached' })
    },
    /** The picture's corner and scale on the page while all of it is in view. The stage keeps 12 or 24 px around it. */
    async fitted() {
      // Changing tool on a phone resizes the stage over a few frames.
      let box = null
      for (let next = await canvas(page).boundingBox(); JSON.stringify(next) !== JSON.stringify(box); next = await canvas(page).boundingBox()) {
        box = next
        await page.waitForTimeout(60)
      }
      const width = Math.floor(box.width), height = Math.floor(box.height), padding = width < 600 ? 12 : 24
      const scale = Math.min(width - padding * 2, height - padding * 2) / 1000
      return { left: box.x + (width - 1000 * scale) / 2, top: box.y + (height - 1000 * scale) / 2, scale }
    },
    async place([x, y]) {
      const { left, top, scale } = await app.fitted()
      return { x: left + (x + .5) * scale, y: top + (y + .5) * scale }
    },
    async hitAt({ x, y }) {
      // Two quick taps in one place are a zoom.
      await page.waitForTimeout(Math.max(0, lastHit + 340 - Date.now()))
      if (touch) await page.touchscreen.tap(x, y)
      else await page.mouse.click(x, y)
      lastHit = Date.now()
    },
    hit: async pixel => app.hitAt(await app.place(pixel)),
    /** Clicks a pixel and waits for the match for its color. */
    async sample(pixel, label) {
      await app.hit(pixel)
      const reading = await app.settled(label)
      if (touch) await app.still()
      return reading
    },
    /** The color and thread on the card, once the match belongs to that color. */
    async settled(label) {
      await page.waitForFunction(label => {
        const image = [...document.querySelectorAll('[role="img"]')].find(element => /^(Sampled|Corrected) #/.test(element.getAttribute('aria-label') ?? ''))
        return image?.getAttribute('aria-label').startsWith(label) && image.closest('[aria-busy]')?.getAttribute('aria-busy') === 'false'
      }, label)
      const [, kind, hex, number] = (await compare.getAttribute('aria-label')).match(/^(\w+) (#\w{6}), DMC (\S+)/)
      return { kind, hex, number }
    },
    shown: async () => (await compare.getAttribute('aria-label')).match(/DMC (\S+)/)[1],
    /** Until `read` gives what is expected: React may still be drawing the last press. */
    async becomes(read, expected, message) {
      let value
      for (let tries = 0; tries < 40; tries++) {
        value = await read()
        if (JSON.stringify(value) === JSON.stringify(expected)) return
        await page.waitForTimeout(50)
      }
      assert.deepEqual(value, expected, message)
    },
    pieces: () => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '{"pieces":[]}').pieces, piecesKey),
    threads: async () => (await app.pieces())[0]?.threads.map(thread => [thread.number, thread.spots.length]) ?? [],
    neighbors: () => app.beside.locator('[class*="besideRow"] span').allInnerTexts(),
    async showCorrection() {
      const toggle = page.getByRole('button', { name: /^(Correct colors|Corrected)$/ })
      if (await toggle.getAttribute('aria-expanded') === 'false') await press(toggle)
    },
    async correct() {
      await app.showCorrection()
      await press('Tap fabric')
      await app.hit(GROUND)
      await app.becomes(async () => (await app.pieces())[0]?.correction, { fabric: '#F2ECE7', black: null })
      await press('Tap black')
      await app.hit(BLACK)
      await app.becomes(async () => (await app.pieces())[0].correction, { fabric: '#F2ECE7', black: '#161B13' })
    },
    async record(label) {
      if (label) await page.getByRole('textbox', { name: 'Label (optional)', exact: true }).fill(label)
      await press('Use in this piece')
      await page.getByText(/^DMC \S+ added to this piece\.$/).waitFor()
    },
  }
  await page.goto(origin, { waitUntil: 'networkidle' })
  return app
}

/** Runs one page's checks, and keeps a picture of it if they fail. */
async function pieceRun(name, options, checks, acceptDownloads) {
  const app = await piecePage(options, acceptDownloads)
  try {
    const details = await checks(app)
    assert.deepEqual(app.issues, [], 'Browser console failures')
    console.log(`${name}: passed`)
    results.push({ name, status: 'passed', touch: app.touch, ...details })
  } catch (error) {
    results.push({ name, status: 'failed', error: error.message, consoleIssues: app.issues, body: (await app.page.locator('body').innerText().catch(() => '')).slice(0, 3000) })
    await app.page.screenshot({ path: path.join(artifacts, `${name}-failure.png`) }).catch(() => {})
    throw error
  } finally { await app.context.close() }
}

async function pinchOpen(page, { x, y }) {
  const cdp = await page.context().newCDPSession(page)
  const fingers = apart => [{ id: 1, x: x - apart, y }, { id: 2, x: x + apart, y }]
  for (let round = 0; round < 2; round++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(20) })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(90) })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  await cdp.detach()
}

/** Stitch reads the same color at any zoom. Fine, which doesn't, shows that the noise would tell. */
const pieceZoomFlow = (name, options) => pieceRun(`${name}-piece-zoom`, options, async app => {
  const { page, touch } = app
  await app.open()
  assert.equal(await app.button('Stitch').getAttribute('aria-pressed'), 'true', 'Stitch is not the default')
  // A whole screen position in the middle of a picture pixel, so rounding can't move either click to the next one.
  const { left, top, scale } = await app.fitted()
  const middle = (from, corner) => {
    const positions = Array.from({ length: 40 }, (_, index) => Math.round(corner + from * scale) + index)
    return positions.find(position => Math.abs(((position - corner) / scale) % 1 - .5) < .15)
  }
  const at = { x: middle(NOISE[0], left), y: middle(NOISE[1], top) }
  const read = async () => {
    await app.hitAt(at)
    const reading = await app.settled('Sampled #')
    if (touch) await app.still()
    return reading
  }
  const differs = hex => page.waitForFunction(hex => !document.querySelector('[role="img"][aria-label^="Sampled #"]').getAttribute('aria-label').includes(hex), hex)
  const zoom = async () => {
    if (touch) await pinchOpen(page, at)
    else { await page.mouse.move(at.x, at.y); await page.mouse.wheel(0, -1400) }
    await page.waitForFunction(() => parseInt(document.querySelector('[title="Fit to window (0)"]')?.textContent) >= 400)
  }
  const fit = async () => {
    await app.press(page.getByTitle('Fit to window (0)'))
    await page.waitForFunction(() => document.querySelector('[title="Fit to window (0)"]')?.textContent.trim() === 'Fit')
  }
  const readings = {}
  for (const brush of ['Stitch', 'Fine']) {
    await app.press(brush)
    await app.sample(BLACK, 'Sampled #161B13')
    const whole = await read()
    await zoom()
    // Another color in between, so the second reading can't be the first one still on screen.
    await app.hitAt({ x: at.x + 60, y: at.y })
    await differs(whole.hex)
    const away = await app.settled('Sampled #')
    if (touch) await app.still()
    await app.hitAt(at)
    await differs(away.hex)
    readings[brush] = [whole.hex, (await app.settled('Sampled #')).hex]
    if (touch) await app.still()
    await fit()
  }
  assert.equal(readings.Stitch[0], readings.Stitch[1], 'Zooming changed what Stitch reads')
  assert.notEqual(readings.Fine[0], readings.Fine[1], 'The noise can’t show a change of size')
  return { readings }
})

/** Correct, push, record, find again, list, reopen, continue on a copy, remove. */
const pieceFlow = (name, options) => pieceRun(`${name}-piece`, options, async app => {
  const { page, touch, press, button, still } = app
  const tool = label => page.getByRole('group', { name: 'Tool', exact: true }).getByRole('button', { name: label, exact: true })
  const strip = page.getByRole('region', { name: 'This piece', exact: true })
  const correction = async () => (await app.pieces())[0]?.correction ?? null
  await app.open()

  // An armed tap doesn't outlive the tool or the picture it was for.
  assert.notEqual((await app.sample(BLACK, 'Sampled #161B13')).number, '310', 'The black block matches 310 before the correction')
  await app.showCorrection()
  await press('Tap fabric')
  await press(tool('Paint'))
  await press(tool('Thread'))
  await app.sample(GROUND, 'Sampled #F2ECE7')
  assert.equal(await correction(), null, 'A fabric tap outlived the tool')
  await app.showCorrection()
  await press('Tap fabric')
  await app.replace(pieceCopyPath)
  await app.sample(GROUND, 'Sampled #F2ECE7')
  assert.deepEqual(await app.pieces(), [], 'A fabric tap outlived the picture')
  await app.replace(piecePath)
  await app.showCorrection()
  await press('Tap fabric')
  await app.hit(GROUND)
  await app.becomes(correction, { fabric: '#F2ECE7', black: null })
  await press('Tap black')
  await press(tool('Paint'))
  await press(tool('Thread'))
  await app.sample(BLACK, 'Corrected #')
  assert.deepEqual(await correction(), { fabric: '#F2ECE7', black: null }, 'A black tap outlived the tool')
  await app.correct()
  assert.equal((await app.sample(BLACK, 'Corrected #')).number, '310')
  await still()

  // Push twice, record, undo, record again with a label.
  const first = await app.sample(RED, 'Corrected #')
  assert.notEqual(first.hex, '#A34628')
  const pushes = [first.number]
  for (const direction of ['Darker', 'Cooler']) {
    await press(direction)
    await page.waitForFunction(number => !document.querySelector('[role="img"][aria-label^="Corrected #"]').getAttribute('aria-label').includes(`DMC ${number} `), pushes.at(-1))
    pushes.push(await app.shown())
    assert.equal((await app.settled('Corrected #')).hex, first.hex, 'A push changed the sampled color')
    await still()
  }
  const hers = pushes.at(-1)
  assert.equal(new Set(pushes).size, 3)
  await app.record()
  assert.deepEqual(await app.threads(), [[hers, 1]])
  await press('Undo')
  await app.becomes(app.threads, [], 'Undo left the choice')
  await app.record('hair')
  await strip.getByRole('heading', { name: 'This piece (1)' }).waitFor()
  const [{ threads: [stored] }] = await app.pieces()
  assert.equal(stored.number, hers)
  assert.equal(stored.spots[0].hex, '#A34628', 'The corrected color was recorded')
  assert.equal(stored.spots[0].label, 'hair')
  assert.ok(Math.abs(stored.spots[0].x - .12) < .005 && Math.abs(stored.spots[0].y - .47) < .005, 'The spot is in the wrong place')
  await still()

  // Offered close by, not far away, and never for another color, even while its match loads.
  await app.sample(RED_NEAR, `Corrected ${first.hex}`)
  await app.becomes(app.shown, first.number, 'A new click kept the push')
  assert.equal(await button('Back to closest').count(), 0)
  assert.match(await app.nearby.innerText(), new RegExp(`DMC ${hers}\\b[^]*hair[^]*Your choice for this color`))
  await page.screenshot({ path: path.join(artifacts, `${name}-piece-nearby.png`) })
  await page.evaluate(red => {
    window.seen = []
    const look = () => {
      const label = document.querySelector('[role="img"][aria-label^="Corrected #"]')?.getAttribute('aria-label')
      const row = [...document.querySelectorAll('button')].find(element => element.textContent.startsWith('Used nearby'))
      if (label && !label.includes(red)) window.seen.push(!row ? 'gone' : row.getAttribute('aria-disabled') === 'true' ? 'held' : 'offered')
    }
    window.looking = new MutationObserver(look)
    window.looking.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
  }, first.hex)
  await app.hit(BLUE_NEAR)
  await app.nearby.waitFor({ state: 'detached' })
  const loading = await page.evaluate(() => { window.looking.disconnect(); return [...new Set(window.seen)] })
  assert.ok(loading.includes('held') && !loading.includes('offered'), `While the match loaded, the earlier choice was ${loading}`)
  await app.closest.waitFor()
  await still()
  await app.sample(RED_FAR, `Corrected ${first.hex}`)
  await app.closest.waitFor()
  assert.equal(await app.nearby.count(), 0, 'Offered far from where it was used')
  await still()

  // Thread saves the color it matched; Paint gets the one in the picture.
  const saved = () => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '{"colors":[]}').colors, savedKey)
  const save = button(touch ? 'Save' : 'Add to tray')
  await page.waitForFunction(label => [...document.querySelectorAll('button')].some(b => b.textContent.trim() === label && !b.disabled), touch ? 'Save' : 'Add to tray')
  await press(save)
  await app.becomes(async () => (await saved()).map(color => color.hex), [first.hex])
  await press('Mix this in paint →')
  const { entry } = await saveAndRead(page, touch, '#A34628')
  assert.equal(entry.attachments.thread, undefined)
  assert.equal((await saved()).length, 2)
  await press(tool('Thread'))

  // The list, and rings on the picture. The sample's own circle is out of the way, on the far red.
  const ring = async () => {
    const { x, y } = await app.place(RED)
    return page.evaluate(([x, y]) => {
      const stage = document.querySelector('canvas[aria-label^="Your picture."]')
      const box = stage.getBoundingClientRect(), ratio = stage.width / box.width
      const at = (dx, dy) => [...stage.getContext('2d').getImageData(Math.round((x + dx - box.x) * ratio), Math.round((y + dy - box.y) * ratio), 1, 1).data].slice(0, 3).every(value => value > 200)
      // The ring is 10 px out; a pixel either way is rounding.
      return [1, -1, 0].map(side => [9, 10, 11].some(out => at(out * side, 0)))
    }, [x, y])
  }
  await app.settled('Corrected #')
  await press('See all')
  await page.getByRole('heading', { name: 'This piece (1)', level: 2 }).waitFor()
  await page.getByRole('button', { name: '1 spot', exact: true }).waitFor()
  await page.getByText('hair', { exact: true }).first().waitFor()
  assert.deepEqual(await ring(), [false, false, false])
  await press(`Show on picture, DMC ${hers}`)
  await app.becomes(ring, [true, true, false], 'No ring on the picture')
  await page.screenshot({ path: path.join(artifacts, `${name}-piece-list.png`) })
  await press(`Show on picture, DMC ${hers}`)
  await app.becomes(ring, [false, false, false], 'The ring stayed')
  await press('Back')

  // The same file again, after a reload.
  await page.reload({ waitUntil: 'networkidle' })
  await app.open()
  assert.equal((await app.sample(BLACK, 'Corrected #')).number, '310', 'The correction was not kept')
  await strip.getByRole('heading', { name: 'This piece (1)' }).waitFor()
  await app.sample(RED_NEAR, `Corrected ${first.hex}`)
  assert.match(await app.nearby.innerText(), new RegExp(`DMC ${hers}\\b`))

  // Another copy of the picture starts empty and can carry on from it.
  await app.replace(pieceCopyPath)
  const carryOn = page.locator('summary').filter({ hasText: 'Continue a saved piece' })
  await app.sample(RED_NEAR, 'Sampled #A34628')
  assert.equal(await app.nearby.count(), 0)
  await press(carryOn)
  await press(page.getByRole('button', { name: /^piece\.png/ }))
  await strip.getByRole('heading', { name: 'This piece (1)' }).waitFor()
  await app.settled(`Corrected ${first.hex}`)
  await app.nearby.waitFor()
  const [original, copy] = await app.pieces()
  assert.deepEqual([original.threads[0].number, copy.threads[0].number], [hers, hers])
  assert.notEqual(original.pictureKey, copy.pictureKey)
  assert.deepEqual(copy.correction, original.correction)
  await still()

  // Undo takes the copy back, leaves the piece it came from, and offers it again.
  await press(strip.getByRole('button', { name: 'Undo', exact: true }))
  await carryOn.waitFor()
  assert.equal(await carryOn.evaluate(summary => document.activeElement === summary), true, 'Undo dropped the keyboard’s place')
  await app.becomes(async () => (await app.pieces()).map(piece => piece.threads.length), [1, 0])
  assert.deepEqual((await app.pieces())[0], original)
  await app.settled('Sampled #A34628')
  await still()
  await press(carryOn)
  await press(page.getByRole('button', { name: /^piece\.png/ }))
  await app.settled(`Corrected ${first.hex}`)

  // Removing it stops the offer, here only.
  await press('See all')
  await press(`Remove DMC ${hers}`)
  await press('Undo')
  await app.becomes(async () => (await app.pieces())[1].threads.length, 1, 'Undo didn’t bring the thread back')
  await press(`Remove DMC ${hers}`)
  await press('Back')
  await app.nearby.waitFor({ state: 'detached' })
  assert.deepEqual((await app.pieces()).map(piece => piece.threads.length), [1, 0])
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow')
  return { pushed: pushes, corrected: first.hex }
})

/** Beside, and the phone card keeping its shape whichever second answer it has. */
const pieceBesideFlow = (name, options) => pieceRun(`${name}-piece-beside`, options, async app => {
  const { page, touch, press, button, beside } = app
  await app.open()
  await app.sample(RED, 'Sampled #A34628')
  await press('Darker')
  await app.record('hair')
  for (const [index, hex] of PATCHES.entries()) {
    await app.sample(patchAt(index), `Sampled ${hex}`)
    await app.record()
  }
  const recorded = await app.pieces()
  assert.equal(recorded[0].threads.length, 8)

  await app.sample(RED_NEAR, 'Sampled #A34628')
  await app.nearby.waitFor()
  const before = await app.neighbors()
  assert.equal(before.length, 4)
  assert.equal(before[0], recorded[0].threads[0].number, 'The nearest thread is not first')

  /** On a phone, how far the colors and the menu are inside the part that scrolls. */
  const inPanel = async when => {
    if (!touch) return
    const room = await beside.evaluate(group => {
      let panel = group.parentElement
      while (getComputedStyle(panel).overflowY !== 'auto') panel = panel.parentElement
      const view = panel.getBoundingClientRect(), rect = selector => group.querySelector(selector)?.getBoundingClientRect()
      return {
        band: rect('[class*="besideShown"]').top - view.top,
        row: view.bottom - rect('[class*="besideRow"]').bottom,
        menu: view.bottom - (rect('[role="menu"]')?.bottom ?? view.top),
      }
    })
    assert.ok(room.band >= -.5 && room.row >= -.5 && room.menu >= -.5, `Out of the panel ${when}: ${JSON.stringify(room)}`)
  }
  const menu = page.getByRole('menu')
  await press(beside.getByRole('button').nth(1))
  await menu.waitFor()
  await inPanel('with the menu open')
  await page.screenshot({ path: path.join(artifacts, `${name}-piece-menu.png`) })
  const item = menu.getByRole('menuitem').first()
  const swappedIn = (await item.innerText()).match(/DMC (\S+)/)[1]
  assert.ok(!before.includes(swappedIn))
  await press(item)
  await menu.waitFor({ state: 'detached' })
  await app.becomes(app.neighbors, before.map((number, index) => index === 1 ? swappedIn : number), 'The swap is not in its place')
  await inPanel('after a swap')
  assert.deepEqual(await app.pieces(), recorded, 'A swap changed the piece')
  // A swap belongs to its sample.
  await app.sample(RED_NEAR, 'Sampled #A34628')
  await app.becomes(app.neighbors, before, 'The swap outlived its sample')

  if (touch) {
    // The buttons stay under the thumb whichever answer is above them.
    const shape = async second => {
      const [row, lighter, use] = await Promise.all([second, button('Lighter'), button('Use in this piece')].map(target => target.boundingBox()))
      return { row: row.height, lighter: lighter.y, use: use.y }
    }
    const offered = await shape(app.nearby)
    await app.sample(RED_FAR, 'Sampled #A34628')
    await app.closest.waitFor()
    assert.deepEqual(await shape(app.closest), offered, 'The card changed shape')
  }

  // Bare fabric is known only while the correction is on.
  await app.correct()
  await app.sample(RED_NEAR, 'Corrected #')
  await app.becomes(async () => (await app.neighbors()).at(-1), 'Fabric')
  await app.showCorrection()
  await press('Use original colors')
  await app.settled('Sampled #A34628')
  await app.becomes(async () => (await app.neighbors()).includes('Fabric'), false, 'Fabric shows without the correction')
  await press('Use the correction')
  await app.settled('Corrected #')
  await app.becomes(async () => (await app.neighbors()).at(-1), 'Fabric')
  await app.still()
  return { before, swappedIn }
})

/** Pieces travel in a backup, and an import that can't be saved says what happened. */
const pieceBackupFlow = (name, options) => pieceRun(`${name}-piece-backup`, options, async app => {
  const { page, press, touch } = app
  const backupPath = path.join(artifacts, `${name}-piece-backup.json`)
  const preview = page.getByRole('group', { name: 'Import preview', exact: true })
  const library = () => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null')?.colors.map(color => color.hex) ?? [], savedKey)
  const status = text => page.locator('[role="status"]').filter({ hasText: text }).waitFor()
  const problem = text => page.getByRole('alert').filter({ hasText: text }).waitFor()
  const start = async clear => {
    if (clear) await page.evaluate(() => localStorage.clear())
    await page.reload({ waitUntil: 'networkidle' })
    await showDisclosure(page, 'Library')
  }
  const restore = async file => {
    await page.getByLabel('Backup file', { exact: true }).setInputFiles(file)
    await preview.waitFor()
    const text = await preview.innerText()
    await press('Import')
    return text
  }
  await app.open()
  await app.correct()
  const { hex } = await app.sample(RED, 'Corrected #')
  await press('Darker')
  await app.record('hair')
  const hers = await app.shown()
  await page.waitForFunction(label => [...document.querySelectorAll('button')].some(b => b.textContent.trim() === label && !b.disabled), touch ? 'Save' : 'Add to tray')
  await press(touch ? 'Save' : 'Add to tray')
  await app.becomes(library, [hex])
  const made = await app.pieces()

  await start(false)
  const download = page.waitForEvent('download')
  await press('Download a backup')
  await (await download).saveAs(backupPath)
  const backup = JSON.parse(await readFile(backupPath, 'utf8'))
  assert.equal(backup.formatVersion, 2)
  assert.deepEqual(backup.pieces.pieces, made)

  // The colors can't be written: nothing is kept, and the message says so.
  const refuseWrites = keep => page.evaluate(([colorsKey, piecesKey, keep]) => {
    const write = Storage.prototype.setItem
    let colorsRefused = false
    Storage.prototype.setItem = function (key, value) {
      if (key === colorsKey) colorsRefused = true
      if (key === colorsKey || (keep && key === piecesKey && colorsRefused)) throw new DOMException('Test quota failure', 'QuotaExceededError')
      write.call(this, key, value)
    }
  }, [savedKey, piecesKey, keep])
  await start(true)
  await refuseWrites(false)
  assert.match(await restore(backupPath), /This file has 1 color, 0 collections and 1 piece\. Importing will add 1 new color and add 1 piece and 1 thread spot\. Nothing is deleted\./)
  await problem('Couldn’t save the import on this device, so nothing was changed. Try again.')
  assert.deepEqual([await library(), await app.pieces()], [[], []], 'A failed import left something behind')
  // Nor can the pieces be taken back: the message says what stayed.
  await start(true)
  await refuseWrites(true)
  await restore(backupPath)
  await problem('The import was only partly saved on this device: the pieces were added, but the colors couldn’t be.')
  assert.deepEqual([await library(), await app.pieces()], [[], made])

  // The whole file, and the same file again.
  await start(true)
  await restore(backupPath)
  await status('Imported: 1 added, 0 updated, 0 collections added. For pieces: 1 piece and 1 thread spot added.')
  assert.deepEqual([await library(), await app.pieces()], [[hex], made])
  await page.getByLabel('Backup file', { exact: true }).setInputFiles(backupPath)
  await status('Everything in that file is already saved here. Nothing changed.')
  await app.open()
  await app.sample(RED_NEAR, `Corrected ${hex}`)
  assert.match(await app.nearby.innerText(), new RegExp(`DMC ${hers}\\b[^]*hair`))

  // A file from before pieces were in backups.
  const older = { ...backup, formatVersion: 1, pieces: undefined }
  await start(true)
  assert.match(await restore({ name: 'older.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(older)) }), /This file has 1 color and 0 collections\./)
  await status('Imported: 1 added, 0 updated, 0 collections added.')
  assert.deepEqual([await library(), await app.pieces()], [[hex], []])
}, true)

/** The hoop turns the picture and nothing else does; a turned picture reads the same colors. */
const turnFlow = (name, options, layoutOnly = false) => pieceRun(`${name}-turn`, options, async app => {
  const { page, touch } = app
  page.setDefaultTimeout(10000)
  await app.open()
  const hoop = page.getByRole('slider', { name: 'Turn the picture', exact: true })
  const turn = page.getByRole('button', { name: /^Turn the picture/ })
  const upright = page.getByRole('button', { name: /^Back to upright/ })
  // Read in one step: the button goes away when the picture is upright.
  const angle = () => page.evaluate(() => Number(document.querySelector('button[aria-label^="Back to upright"]')?.getAttribute('aria-label').match(/(\d+) degrees/)[1] ?? 0))
  const angleIs = (degrees, message) => app.becomes(angle, degrees, message)
  // Long enough for any glide to end.
  const rest = async () => { await page.waitForTimeout(420) }
  const cdp = await page.context().newCDPSession(page)
  const fingers = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(({ x, y }, id) => ({ id, x, y })) })
  const middle = async () => {
    const { left, top, scale } = await app.fitted()
    return { x: left + 500 * scale, y: top + 500 * scale }
  }
  const around = ({ x, y }, r, degrees) => ({ x: x + r * Math.cos(degrees * Math.PI / 180), y: y + r * Math.sin(degrees * Math.PI / 180) })
  const drag = async points => {
    if (touch) await fingers('touchStart', [points[0]])
    else { await page.mouse.move(points[0].x, points[0].y); await page.mouse.down() }
    for (const point of points.slice(1)) {
      if (touch) await fingers('touchMove', [point])
      else await page.mouse.move(point.x, point.y)
    }
    await page.waitForTimeout(90) // a still finger, so letting go throws nothing
    if (touch) await fingers('touchEnd', [])
    else await page.mouse.up()
  }
  const radius = async () => {
    const { width, height } = await canvas(page).boundingBox()
    return Math.min(360, Math.min(Math.floor(width), Math.floor(height)) / 2 - 22)
  }
  /** Turns the hoop with the finger, from one direction around it. */
  const turnHoop = async (from, by) => {
    const center = await middle(), r = await radius(), steps = Math.max(1, Math.ceil(Math.abs(by) / 8))
    await drag(Array.from({ length: steps + 1 }, (_, i) => around(center, r, from + by * i / steps)))
    await rest()
  }
  /** Where a picture pixel is at Fit, with the picture turned. */
  const turnedPlace = async ([x, y], degrees) => {
    const { width, height } = await canvas(page).boundingBox(), w = Math.floor(width), h = Math.floor(height), room = w < 600 ? 24 : 48
    const t = degrees * Math.PI / 180, cos = Math.cos(t), sin = Math.sin(t)
    const scale = Math.min(w - room, h - room) / (1000 * (Math.abs(cos) + Math.abs(sin)))
    const center = await middle(), dx = x + .5 - 500, dy = y + .5 - 500
    return { x: center.x + (dx * cos - dy * sin) * scale, y: center.y + (dx * sin + dy * cos) * scale }
  }
  const reads = async (pixel, hex, degrees) => {
    await app.hitAt(await turnedPlace(pixel, degrees))
    await app.settled(`Sampled ${hex}`)
  }
  const readsAll = async degrees => {
    await reads(RED, '#A34628', degrees)
    await reads(BLUE_NEAR, '#2F6F9F', degrees)
    await reads(BLACK, '#161B13', degrees)
  }
  const inFront = async target => {
    const { x, y, width, height } = await target.boundingBox()
    return target.evaluate((element, at) => element.contains(document.elementFromPoint(at.x, at.y)), { x: x + width / 2, y: y + height / 2 })
  }

  // The hoop stays on the stage, and leaves every control on it and the card in reach.
  assert.equal(await hoop.count(), 0, 'The hoop is out before Turn')
  await app.press(turn)
  const stage = await canvas(page).boundingBox(), band = await page.locator('[class*="hoopEdge"]').boundingBox()
  assert.ok(band.x >= stage.x && band.y >= stage.y && band.x + band.width <= stage.x + stage.width && band.y + band.height <= stage.y + stage.height, 'The hoop leaves the stage')
  for (const control of [turn, page.getByRole('button', { name: 'Zoom in (+)', exact: true }), page.getByRole('button', { name: /^Hold to squint/ })]) {
    assert.ok(await inFront(control), `The hoop covers ${await control.innerText()}`)
  }
  if (touch) assert.ok((await turn.boundingBox()).height >= 44, 'Turn is hard to hit with a thumb')
  await turnHoop(-60, 100)
  assert.equal(await angle(), 100)
  assert.ok(await inFront(upright), 'The hoop covers the way back')
  await page.screenshot({ path: path.join(artifacts, `${name}-turn-hoop.png`) })
  if (layoutOnly) {
    // The smallest phone has the least room: Turn keeps off the map's own buttons too.
    await app.press(page.getByRole('tab', { name: 'Map', exact: true }))
    const mapButton = page.getByRole('button', { name: 'Map', exact: true })
    await mapButton.waitFor()
    const boxes = await Promise.all([turn, upright, mapButton].map(target => target.boundingBox()))
    const [map, ...ours] = [boxes[2], boxes[0], boxes[1]]
    for (const box of ours) {
      assert.ok(box.x + box.width <= map.x || box.y + box.height <= map.y || box.y >= map.y + map.height, `The turn buttons cover Map: ${JSON.stringify(boxes)}`)
    }
    return {}
  }
  await app.press(upright)
  await angleIs(0, 'Upright did not put it back')

  // Taking hold of it anywhere moves nothing, and it follows across the seam and around more than once.
  for (const from of [-90, 0, 60, 178]) {
    await turnHoop(from, 0)
    assert.equal(await angle(), 0, `Grabbing at ${from} turned the picture`)
  }
  await turnHoop(150, 397)
  assert.equal(await angle(), 37)
  await turnHoop(-20, -700)
  assert.equal(await angle(), 57)
  await app.press(upright)
  await angleIs(0)
  await rest()

  // Settles on a quarter turn when it is close, and the same spots read the same colors.
  await app.press(turn)
  await readsAll(0)
  await app.press(turn)
  await turnHoop(-45, 87)
  assert.equal(await angle(), 90, 'It did not settle')
  await app.press(turn)
  assert.equal(await hoop.count(), 0)
  assert.equal(await angle(), 90, 'Hiding the hoop changed the angle')
  await readsAll(90)
  await app.press(turn)
  await turnHoop(-45, 92)
  assert.equal(await angle(), 180)
  await app.press(turn)
  await readsAll(180)
  await app.press(turn)
  await turnHoop(-45, 33)
  assert.equal(await angle(), 213)
  await app.press(turn)
  await readsAll(213)

  // A new tool keeps the angle.
  await app.press('Paint')
  await rest()
  assert.equal(await angle(), 213, 'Paint lost the angle')
  await app.press('Thread')
  await rest()
  assert.equal(await angle(), 213, 'Thread lost the angle')

  // Zoomed in, a pinch with a twist zooms and nothing more, with the hoop away or out.
  const fit = page.getByTitle('Fit to window (0)')
  const zoomIn = async () => {
    const at = await turnedPlace(NOISE, await angle())
    if (touch) {
      for (let round = 0; round < 3; round++) {
        await fingers('touchStart', [around(at, 20, 0), around(at, 20, 180)])
        for (let twist = 0; twist <= 70; twist += 10) await fingers('touchMove', [around(at, 20 + twist, twist), around(at, 20 + twist, 180 + twist)])
        await fingers('touchEnd', [])
      }
    } else { await page.mouse.move(at.x, at.y); await page.mouse.wheel(0, -1700) }
    await rest()
    assert.ok(parseInt(await fit.innerText()) >= 1000, `Zoomed only to ${await fit.innerText()}`)
  }
  await zoomIn()
  assert.equal(await angle(), 213, 'A twisting pinch turned the picture')
  if (touch) {
    await app.press(turn)
    const center = await middle()
    await fingers('touchStart', [around(center, 40, 0), around(center, 40, 180)])
    for (let twist = 0; twist <= 60; twist += 10) await fingers('touchMove', [around(center, 40, twist), around(center, 40, 180 + twist)])
    await fingers('touchEnd', [])
    assert.equal(await angle(), 213, 'A twisting pinch inside the hoop turned the picture')
    await app.press(turn)
  }

  // The picture moves with the finger: the pixel that was under it still is. Every pixel here is a different color.
  await app.press('Fine')
  const center = await middle()
  const read = async at => {
    const before = await app.shown().catch(() => null)
    await app.hitAt(at)
    await page.waitForTimeout(250)
    return { before, hex: (await app.settled('Sampled #')).hex }
  }
  const zoomed = await fit.innerText()
  const there = await read(center)
  await drag([center, { x: center.x + 30, y: center.y + 12 }, { x: center.x + 70, y: center.y - 45 }])
  await rest()
  assert.equal((await read({ x: center.x + 70, y: center.y - 45 })).hex, there.hex, 'The picture slid under the finger')
  assert.equal(await fit.innerText(), zoomed)

  // Turning keeps the pixel in the middle in the middle.
  const held = (await read(center)).hex
  await app.press(turn)
  for (const by of [57, 90, 75]) {
    await turnHoop(-45, by)
    await read({ x: center.x + 40, y: center.y })
    assert.equal((await read(center)).hex, held, `Turning by ${by} moved the middle`)
  }
  const last = await angle()
  assert.equal(last, (213 + 57 + 90 + 75) % 360)

  // Fit changes the zoom and the place, never the angle, and all of the picture shows.
  await app.press(fit)
  await page.waitForFunction(() => document.querySelector('[title="Fit to window (0)"]')?.textContent.trim() === 'Fit')
  assert.equal(await angle(), last, 'Fit changed the angle')
  await app.press(turn)
  await app.press('Stitch')
  await readsAll(last)
  await page.screenshot({ path: path.join(artifacts, `${name}-turn-fit.png`) })

  if (!touch) {
    await app.press(upright)
    await angleIs(0)
    await app.press(turn)
    await hoop.focus()
    for (const [key, degrees] of [['ArrowRight', 5], ['Shift+ArrowUp', 50], ['ArrowLeft', 45], ['Shift+ArrowDown', 0], ['ArrowDown', 355], ['Home', 0], ['ArrowRight', 5]]) {
      await page.keyboard.press(key)
      await angleIs(degrees, `${key} went elsewhere`)
      await rest()
    }
    assert.equal(await hoop.getAttribute('aria-valuetext'), '5 degrees')
    // A key pressed while the picture is still gliding upright counts from upright.
    for (const key of ['Shift+ArrowRight', 'Shift+ArrowRight', 'Home', 'ArrowRight']) await page.keyboard.press(key)
    await rest()
    assert.equal(await angle(), 5, 'A key during the glide started from the old angle')
  }

  // A new picture starts upright, with the hoop away. The turned one left nothing behind.
  assert.deepEqual((await app.pieces()).flatMap(piece => piece.threads), [])
  await app.replace(pieceCopyPath)
  await rest()
  assert.equal(await angle(), 0, 'A new picture opened turned')
  assert.equal(await hoop.count(), 0)
  await readsAll(0)
  await cdp.detach()
  return { last }
})

const desktop = { viewport: { width: 1440, height: 900 } }
const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
const smallPhone = { viewport: { width: 320, height: 553 }, isMobile: true, hasTouch: true }
const flows = {
  demo: [() => demoFlow('desktop-1440', desktop), () => demoFlow('phone-390', phone)],
  sections: [() => sectionsFlow('desktop-1440', desktop), () => sectionsFlow('phone-390', phone)],
  viewports: [
    () => runViewport('desktop-1440', desktop),
    () => runViewport('desktop-1366', { viewport: { width: 1366, height: 768 } }),
    () => runViewport('tablet-768', { viewport: { width: 768, height: 1024 }, isMobile: true, hasTouch: true }),
    () => runViewport('phone-390', phone),
  ],
  understand: [() => understandFlow('desktop-1440', desktop), () => understandFlow('phone-390', phone)],
  keep: [() => keepFlow('desktop-1440', desktop), () => keepFlow('phone-390', phone)],
  tabs: [() => tabsFlow('desktop-1440', desktop), () => tabsFlow('phone-390', phone)],
  note: [() => pasteOverNoteFlow('desktop-1440', desktop), () => pasteOverNoteFlow('phone-390', phone)],
  collections: [() => collectionsFlow('desktop-1440', desktop), () => collectionsFlow('phone-390', phone)],
  backup: [() => backupFlow('desktop-1440', desktop), () => backupFlow('phone-390', phone)],
  thread: [() => threadFlow('phone-390', phone), () => threadFlow('phone-320', smallPhone)],
  // Use the serial runner so eight browser contexts never compete for page loads.
  piece: [
    drawPiecePicture,
    () => pieceZoomFlow('desktop-1440', desktop),
    () => pieceZoomFlow('phone-390', phone),
    () => pieceFlow('desktop-1440', desktop),
    () => pieceFlow('phone-390', phone),
    () => pieceBesideFlow('desktop-1440', desktop),
    () => pieceBesideFlow('phone-390', phone),
    () => pieceBesideFlow('phone-320', smallPhone),
    () => pieceBackupFlow('desktop-1440', desktop),
  ],
  turn: [
    drawPiecePicture,
    () => turnFlow('desktop-1440', desktop),
    () => turnFlow('phone-390', phone),
    () => turnFlow('phone-320', smallPhone, true),
  ],
  storage: [storageFailures],
  boundaries: [imageAndSolverBoundaries],
  artwork: [() => artworkUpload(false), () => artworkUpload(true)],
  workbench: [() => workbenchFlow(false), () => workbenchFlow(true)],
}
// COLORWIZARD_FLOWS=demo,sections runs only those, in sequence using a single browser.
const chosen = process.env.COLORWIZARD_FLOWS ? process.env.COLORWIZARD_FLOWS.split(',') : Object.keys(flows)
for (const flow of chosen) assert.ok(flows[flow], `Unknown flow ${flow}`)

try {
  for (const flow of chosen) for (const run of flows[flow]) await run()
  console.log(`Core painting flow passed against ${origin}; artifacts: ${artifacts}`)
} catch (error) {
  results.push({ status: 'failed', error: error.stack })
  throw error
} finally {
  await writeFile(path.join(artifacts, 'results.json'), JSON.stringify({ origin, results }, null, 2))
  await browser.close()
}
