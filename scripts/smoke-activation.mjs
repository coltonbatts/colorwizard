import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'

// Exercise the real React editor without writing a license or using a buyer's key.
const bundle = await build({
  stdin: {
    loader: 'tsx',
    resolveDir: process.cwd(),
    contents: `
      import {createRoot} from 'react-dom/client'
      import Activation from './components/desktop/LicenseActivation'
      window.requests = []
      window.__TAURI__ = {core:{invoke: async (cmd, args) => {
        if (cmd === 'cw_get_license_key') return null
        window.requests.push({cmd, key:args.key})
        return false
      }}}
      createRoot(document.getElementById('root')).render(<Activation onActivated={()=>{}}/>)
    `,
  },
  bundle: true,
  jsx: 'automatic',
  write: false,
  alias: { '@': process.cwd() },
  define: { 'process.env.NODE_ENV': '"production"' },
})
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
})
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(4000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setContent('<div id="root"></div>')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const field = page.getByLabel('License key')
  await field.waitFor()
  const paste = (text) =>
    field.evaluate((el, text) => {
      const data = new DataTransfer()
      data.setData('text/plain', text)
      el.dispatchEvent(
        new ClipboardEvent('paste', {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      )
    }, text)
  const select = (start, end = start) =>
    field.evaluate((el, [a, b]) => el.setSelectionRange(a, b), [start, end])
  const check = async (value, offset = value.length) => {
    assert.equal(await field.inputValue(), value)
    assert.deepEqual(
      await field.evaluate((el) => [el.selectionStart, el.selectionEnd]),
      [offset, offset],
    )
  }
  const key = 'CW-1234-5678-90AB'
  for (const text of [
    key,
    '1234567890ab',
    ' cw-1234-5678-90ab\n',
    '1234 5678 90ab',
  ]) {
    await field.selectText()
    await paste(text)
    await check(key)
  }
  for (const text of ['1234567890ab', key, 'cw1234567890ab', 'cdef12345678']) {
    await field.selectText()
    await field.pressSequentially(text)
    await check(text.startsWith('cdef') ? 'CW-CDEF-1234-5678' : key)
    await field.selectText()
    await field.press('Backspace')
    await check('')
  }
  await paste(key)
  await select(9, 11)
  await paste('fe')
  await check('CW-1234-5FE8-90AB', 11)
  await select(9, 11)
  await field.pressSequentially('67')
  await check(key, 11)
  await select(8)
  await field.press('Delete')
  await check('CW-1234-678-90AB', 8)
  await field.press('5')
  await check(key, 9)
  await select(8)
  await field.press('Backspace')
  await check('CW-12345678-90AB', 7)
  await field.press('-')
  await check(key, 8)
  await select(5)
  await field.press('Backspace')
  await check('CW-134-5678-90AB', 4)
  await field.press('2')
  await check(key, 5)
  await select(0, 1)
  await field.press('c')
  await check(key, 1)
  await select(3, 7)
  await paste('1234')
  await check(key, 7)
  await field.selectText()
  await paste(key + 'F')
  await check(key + 'F')
  await field.press('Enter')
  await page.getByText(/Check the 12/).waitFor()
  assert.deepEqual(await page.evaluate(() => window.requests), [])
  await field.selectText()
  await paste('1234567890ab')
  await field.press('Enter')
  await page.getByText(/Invalid license key/).waitFor()
  assert.deepEqual(await page.evaluate(() => window.requests), [
    { cmd: 'cw_validate_license_key', key },
  ])
  assert.deepEqual(errors, [])
  console.log(
    'Passed full and bare paste, typing, select-all, deletion, middle edits, overflow and submission',
  )
} finally {
  await browser.close()
}
