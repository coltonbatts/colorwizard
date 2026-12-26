/**
 * Drives the built tools in the installed Chrome, with real pictures.
 *
 *   npm run build:creative && npm run smoke:creative            all five
 *   npm run smoke:creative -- strata edition                    some
 *
 * Screenshots, saved files and PDFs go to output/creative-engine/smoke.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import JSZip from 'jszip'
import { chromium } from 'playwright'
import sharp from 'sharp'

const dist = path.resolve('creative/dist/all')
const out = path.resolve('output/creative-engine/smoke')
await mkdir(out, { recursive: true })

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png' }
const server = createServer(async (req, res) => {
  const file = path.join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname))
  try {
    if (!file.startsWith(dist)) throw new Error('outside')
    const body = await readFile(file)
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(body)
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`

/* Pictures: a real print, generated scenes, and awkward files. */
const hokusai = 'public/images/demo/hokusai-umezawa.webp'
const scene = (n) => `lib/paint/plan/fixtures/${n}.png`
const cutout = path.join(out, 'in-cutout.png')
await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><circle cx="300" cy="200" r="170" fill="#C65D3B"/><circle cx="300" cy="200" r="80" fill="#F2D7A0"/><circle cx="300" cy="200" r="30" fill="#203040"/></svg>')).png().toFile(cutout)
const large = path.join(out, 'in-large.png')
await sharp(hokusai).resize(4000).png({ compressionLevel: 1 }).toFile(large)
const broken = { name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('this is not a picture') }
const darker = path.join(out, 'in-take-2.png')
await sharp(hokusai).modulate({ brightness: 0.8 }).png().toFile(darker)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const notes = {}

async function start(app) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const page = await context.newPage()
  const issues = []
  const outside = []
  page.on('pageerror', (e) => issues.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') issues.push(m.text()) })
  page.on('request', (r) => { if (!r.url().startsWith(origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()) })
  // Printing opens a system dialog: keep the page instead.
  await context.addInitScript(() => { window.print = () => {} })
  await page.goto(`${origin}/apps/${app}/index.html`)
  const t = {
    page, app, issues, outside,
    status: () => page.locator('.status span').first(),
    ready: async (timeout = 60_000) => {
      await page.waitForFunction(() => document.querySelector('.status span')?.textContent === 'Up to date', null, { timeout })
    },
    open: async (files, ready = true) => {
      // The app makes a fresh picker each time and clicks it.
      const chooser = page.waitForEvent('filechooser')
      await page.locator('.toolbar .btn').first().click()
      await (await chooser).setFiles(files)
      if (ready) await t.ready()
    },
    button: (name) => page.getByRole('button', { name, exact: true }),
    slider: (label) => page.locator('.field', { has: page.locator(`label:text-is("${label}")`) }).locator('input[type=number]'),
    shot: (name) => page.screenshot({ path: path.join(out, `${app}-${name}.png`) }),
    zip: async () => {
      const download = page.waitForEvent('download', { timeout: 120_000 })
      await page.locator('.toolbar .btn.solid').click()
      const d = await download
      const bytes = await readFile(await d.path())
      const files = {}
      for (const f of Object.values((await JSZip.loadAsync(bytes)).files)) files[f.name.split('/').slice(1).join('/')] = await f.async('nodebuffer')
      await page.waitForFunction(() => !document.querySelector('.toolbar .btn.solid').disabled)
      return { name: d.suggestedFilename(), bytes, files }
    },
    /** The exact page that would go to the printer, as a PDF. Returns its page count. */
    print: async (button, paper) => {
      await page.locator('.app').getByRole('button', { name: button, exact: true }).click()
      await page.waitForFunction(() => document.querySelector('#print-frame')?.srcdoc)
      const html = await page.evaluate(() => { const f = document.querySelector('#print-frame'); const s = f.srcdoc; f.remove(); return s })
      const sheet = await context.newPage()
      await sheet.setContent(html, { waitUntil: 'load' })
      const file = path.join(out, `${app}-${paper}.pdf`)
      await sheet.pdf({ path: file, format: paper, preferCSSPageSize: false, printBackground: false, margin: { top: '12mm', bottom: '12mm', left: '12mm', right: '12mm' } })
      await sheet.close()
      return Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [file], { encoding: 'utf8' }))[1])
    },
  }
  return t
}

/** What every tool must survive, whatever it does. `first` files open it; `second` replaces them. */
async function common(t, { first, second, slider, secondName }) {
  const { page } = t
  await t.shot('empty')
  await t.open(broken, false)
  const alert = page.getByRole('alert')
  await alert.waitFor()
  assert.match(await alert.innerText(), /notes\.png|picture|open/i)
  await t.button('Dismiss').click()
  await t.open(first)

  // Many quick changes: the last one must win and nothing older may land after it.
  const input = t.slider(slider.label)
  for (const v of slider.values) await input.fill(String(v))
  await t.ready()
  const quick = await page.locator('.inspector').innerText()
  await page.waitForTimeout(600)
  assert.equal(await page.locator('.inspector').innerText(), quick, 'something changed after it said it was up to date')
  // The same number arrived at slowly gives the same result.
  await input.fill(String(slider.values[0]))
  await t.ready()
  await input.fill(String(slider.values.at(-1)))
  await t.ready()
  assert.equal(await page.locator('.inspector').innerText(), quick, 'quick and slow changes disagree')

  // Out of range: marked, not applied; leaving the field corrects it.
  await input.fill('99999')
  assert.equal(await input.getAttribute('aria-invalid'), 'true')
  await input.fill(String(slider.values.at(-1)))
  await t.ready()

  if (second) {
    // Replace the picture while the last one is still being worked on.
    await t.open(first, false)
    await page.waitForTimeout(30)
    await t.open(second)
    assert.match(await page.locator('.app').innerText(), new RegExp(secondName))
    await t.open(first)
  }
  for (const [w, h] of [[1280, 800], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width: w, height: h })
    await page.waitForTimeout(150)
    const overflow = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight])
    assert.deepEqual(overflow.map((v) => v > 0), [false, false], `page scrolls at ${w}x${h}`)
    await t.shot(`${w}x${h}`)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
}

const drop = (page, file, name) => page.evaluate(async ({ b64, name }) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  const data = new DataTransfer()
  data.items.add(new File([bytes], name, { type: 'image/png' }))
  for (const type of ['dragenter', 'dragover', 'drop']) window.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }))
}, { b64: file.toString('base64'), name })
const paste = (page, file) => page.evaluate(async (b64) => {
  const data = new DataTransfer()
  data.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'pasted.png', { type: 'image/png' }))
  window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
}, file.toString('base64'))

const svgSize = (svg) => [/width="([^"]+)" height="([^"]+)" viewBox="([^"]+)"/.exec(svg.toString())].map((m) => m.slice(1).join(' '))[0]
const twice = async (t) => {
  const a = await t.zip()
  const b = await t.zip()
  assert.ok(a.bytes.equals(b.bytes), 'saving twice gave different files')
  await writeFile(path.join(out, a.name), a.bytes)
  for (const [n, body] of Object.entries(a.files)) if (/\.(svg|json|csv|html|css)$/.test(n)) assert.doesNotMatch(body.toString().replace(/data:[^"]+/g, ''), /NaN|Infinity|undefined/, n)
  return a
}

const flows = {
  async strata() {
    const t = await start('strata')
    await common(t, { first: hokusai, second: scene('landscape'), secondName: 'landscape', slider: { label: 'Layers', values: [4, 9, 12, 5, 7, 6] } })
    await drop(t.page, await readFile(cutout), 'dropped.png')
    await t.page.getByText('dropped.png').first().waitFor()
    await t.ready()
    await t.shot('cutout')
    await paste(t.page, await readFile(scene('fruit-saturated')))
    await t.page.getByText('pasted.png').first().waitFor()
    await t.ready()
    await t.open(hokusai)
    const { files, name } = await twice(t)
    const sheets = Object.keys(files).filter((n) => /layer.*\.svg$/.test(n))
    assert.equal(sheets.length, 6)
    const sizes = new Set(sheets.concat('composite.svg').map((n) => svgSize(files[n])))
    assert.equal(sizes.size, 1, 'sheets differ in size')
    JSON.parse(files['assembly.json'])
    notes.strata = { zip: name, files: Object.keys(files).length, page: [...sizes][0], svgKB: Math.round(sheets.reduce((s, n) => s + files[n].length, 0) / 1024), pdfPages: { A4: await t.print('Print reference', 'A4'), Letter: await t.print('Print reference', 'Letter') } }
    return t
  },
  async edition() {
    const t = await start('edition')
    await common(t, { first: hokusai, second: scene('sunset'), secondName: 'sunset', slider: { label: 'Ink count', values: [2, 8, 12, 3, 5, 4] } })
    // Lock an ink, change the count, and it must still be there exactly.
    const hex = await t.page.locator('input[aria-label^="Color of"][type=text]').first().inputValue()
    await t.page.locator('input[aria-label^="Lock "]').first().check()
    await t.ready()
    await t.slider('Ink count').fill('7')
    await t.ready()
    assert.ok((await t.page.locator('input[aria-label^="Color of"][type=text]').evaluateAll((n) => n.map((i) => i.value))).includes(hex))
    await t.slider('Ink count').fill('4')
    await t.ready()
    const { files, name } = await twice(t)
    const svgs = Object.keys(files).filter((n) => /plate.*\.svg$/.test(n))
    const pngs = Object.keys(files).filter((n) => /plate.*\.png$/.test(n))
    assert.equal(svgs.length, 4)
    assert.equal(pngs.length, 4)
    assert.equal(new Set(svgs.map((n) => svgSize(files[n]))).size, 1)
    // In the PNG plates, no artwork pixel may carry two inks. Marks are on every plate by design.
    const planes = await Promise.all(pngs.map((n) => sharp(files[n]).extractChannel('alpha').raw().toBuffer({ resolveWithObject: true })))
    const { width, height } = planes[0].info
    const inset = Math.round(width * 0.08)
    let two = 0
    for (let y = inset; y < height - inset; y++) for (let x = inset; x < width - inset; x++) {
      let inks = 0
      for (const p of planes) {
        const a = p.data[y * width + x]
        assert.ok(a === 0 || a === 255, 'soft pixel in a hard plate')
        if (a) inks++
      }
      if (inks > 1) two++
    }
    assert.equal(two, 0, 'plates overlap')
    notes.edition = { zip: name, files: Object.keys(files).length, plate: `${width} x ${height} px`, pdfPages: { A4: await t.print('Print ink sheet', 'A4'), Letter: await t.print('Print ink sheet', 'Letter') } }
    return t
  },
  async 'palette-director'() {
    const t = await start('palette-director')
    const set = [hokusai, scene('landscape'), scene('sunset'), scene('portrait-deep')]
    await common(t, { first: set, slider: { label: 'Colors', values: [3, 12, 24, 5, 10, 8] } })
    await drop(t.page, await readFile(cutout), 'dropped.png')
    await t.page.getByRole('button', { name: 'dropped.png' }).waitFor()
    await t.ready()
    await t.button('Misses').click()
    await t.page.waitForTimeout(800)
    await t.shot('misses')
    // Removing a picture while a change is still running must not break anything.
    await t.page.getByRole('button', { name: 'dropped.png' }).click()
    await t.slider('Colors').fill('9')
    await t.button('Remove from the set').click()
    await t.ready()
    await t.slider('Colors').fill('8')
    await t.ready()
    assert.equal(await t.page.getByRole('alert').count(), 0)
    const { files, name } = await twice(t)
    assert.equal(JSON.parse(files['palette.json']).palette.length, 8)
    notes['palette-director'] = { zip: name, files: Object.keys(files) }
    return t
  },
  async continuity() {
    const t = await start('continuity')
    await common(t, { first: [hokusai, darker], slider: { label: 'Turn', values: [1, 3, -2, 5, 0.5, 0] } })
    assert.match(await t.page.locator('.inspector').innerText(), /darker overall/)
    // Mark an area, name it, and find it in the table.
    await t.button('Mark an area').click()
    const box = await t.page.locator('.stage canvas').boundingBox()
    await t.page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4)
    await t.page.mouse.down()
    await t.page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.6, { steps: 5 })
    await t.page.mouse.up()
    await t.page.getByRole('textbox', { name: /^Name of/ }).fill('Mountain')
    for (const v of ['Side by side', 'Wipe', 'Blend', 'Flicker', 'Brightness', 'Color', 'Zebra', 'Lighter or darker']) {
      await t.button(v).click()
      await t.page.waitForTimeout(120)
    }
    const { files, name } = await twice(t)
    assert.match(files['regions.csv'].toString(), /\nMountain,/)
    // The saved setup comes back whole.
    await t.page.getByRole('button', { name: 'Remove Mountain' }).click()
    await t.page.locator('input[type=file][accept*=json]').setInputFiles({ name: 'setup.json', mimeType: 'application/json', buffer: files['setup.json'] })
    await t.page.getByRole('textbox', { name: 'Name of Mountain' }).waitFor()
    await t.page.locator('input[type=file][accept*=json]').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"other"}') })
    await t.page.getByRole('alert').waitFor()
    await t.button('Dismiss').click()
    await t.ready()
    notes.continuity = { zip: name, files: Object.keys(files), pdfPages: { A4: await t.print('Print report', 'A4'), Letter: await t.print('Print report', 'Letter') } }
    return t
  },
  async 'contrast-inspector'() {
    const t = await start('contrast-inspector')
    await common(t, { first: hokusai, second: scene('portrait-light'), secondName: 'portrait-light', slider: { label: 'Colors', values: [3, 12, 24, 5, 8, 10] } })
    await t.page.locator('tr.pick').first().click()
    assert.match(await t.page.locator('.inspector').innerText(), /Chosen edge/)
    await t.page.keyboard.press(']')
    await t.button('By color').click()
    await t.button('Edges only').click()
    await t.page.waitForTimeout(150)
    await t.shot('edges')
    const { files, name } = await twice(t)
    const report = JSON.parse(files['report.json'])
    assert.equal(files['pairs.csv'].toString().trim().split('\n').length, report.weakPairs.length + 1)
    await sharp(files['edges.svg']).png().toFile(path.join(out, 'contrast-inspector-edges-librsvg.png'))
    notes['contrast-inspector'] = { zip: name, files: Object.keys(files), weakPairs: report.weakPairs.length, pdfPages: { A4: await t.print('Print report', 'A4'), Letter: await t.print('Print report', 'Letter') } }
    return t
  },
}

/** A 4000 px file: opens, says what it works at, and still exports. */
async function big(app, files) {
  const t = await start(app)
  const began = Date.now()
  await t.open(files)
  const large = { openMs: Date.now() - began, facts: (await t.page.locator('.status').innerText()).split('\n').slice(1, 4).join('; ') }
  const save = Date.now()
  large.zipMB = Number(((await t.zip()).bytes.length / 2 ** 20).toFixed(1))
  large.saveMs = Date.now() - save
  t.large = large
  return t
}

const wanted = process.argv.slice(2)
const names = wanted.length ? wanted : Object.keys(flows)
let failed = 0
// Keep only one tool and its large-file check resident at a time.
for (const name of names) {
  const began = Date.now()
  try {
    const [t, b] = await Promise.all([flows[name](), big(name, name === 'continuity' ? [large, darker] : large)])
    notes[name].large = b.large
    for (const x of [t, b]) {
      assert.deepEqual(x.issues, [], 'console problems')
      assert.deepEqual(x.outside, [], 'requests left this computer')
    }
    console.log(`PASS ${name} ${((Date.now() - began) / 1000).toFixed(0)} s`)
  } catch (e) {
    failed++
    console.error(`FAIL ${name}: ${e.stack ?? e}`)
  } finally {
    // This browser belongs to the serial loop, including partially started flows.
    await Promise.all(browser.contexts().map(context => context.close()))
  }
}
await browser.close()
server.close()
await writeFile(path.join(out, 'results.json'), JSON.stringify(notes, null, 2))
console.log(JSON.stringify(notes, null, 1))
process.exit(failed ? 1 : 0)
