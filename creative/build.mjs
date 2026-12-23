/**
 * Builds every creative tool: one folder each in creative/dist/<tool>, plus dist/all with the
 * launcher page. Static files; serve them from any local web server or a desktop shell.
 *
 *   npm run build:creative            everything
 *   npm run build:creative -- strata  just one
 */
import { spawn } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { gzipSync } from 'node:zlib'

const APPS = ['all', 'strata', 'edition', 'palette-director', 'continuity', 'contrast-inspector']
const wanted = process.argv.slice(2)
const unknown = wanted.filter((a) => !APPS.includes(a))
if (unknown.length) {
  console.error(`Unknown tool: ${unknown.join(', ')}. Choose from ${APPS.join(', ')}.`)
  process.exit(1)
}
const list = wanted.length ? wanted : APPS

const build = (app) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '-c', 'creative/vite.config.ts', '--mode', app, '--logLevel', 'warn'], { stdio: 'inherit' })
  child.on('error', reject)
  child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${app} did not build`))))
})
async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, e.name)
    if (e.isDirectory()) yield* walk(file)
    else yield file
  }
}

// Three at a time: quick, without filling a small machine's memory.
for (let i = 0; i < list.length; i += 3) await Promise.all(list.slice(i, i + 3).map(build))
for (const app of list) {
  let total = 0
  let code = 0
  for await (const file of walk(`creative/dist/${app}`)) {
    total += (await stat(file)).size
    if (/\.(js|css|html)$/.test(file)) code += gzipSync(await readFile(file)).length
  }
  console.log(`creative/dist/${app.padEnd(20)} ${(total / 1024).toFixed(0).padStart(6)} KB, code ${(code / 1024).toFixed(0)} KB gzipped`)
}
