import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export default defineConfig({
  root,
  esbuild: { jsx: 'automatic' },
  test: { environment: 'node', include: ['creative/**/*.test.{ts,tsx}', 'lib/creative-engine/**/*.test.ts'], exclude: ['**/node_modules/**'] },
  resolve: { alias: { '@': root } },
})
