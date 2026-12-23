/**
 * Dev server and builds for the creative tools. They never touch the Next.js app.
 *
 *   --mode all            a page that links to the five tools (creative/index.html)
 *   --mode strata, ...    one tool on its own, at the root of its own port
 */
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))
export const APPS = ['strata', 'edition', 'palette-director', 'continuity', 'contrast-inspector'] as const

export default defineConfig(({ mode }) => {
  const app = APPS.find((a) => a === mode)
  return {
    root: app ? resolve(here, 'apps', app) : here,
    base: './',
    publicDir: false,
    esbuild: { jsx: 'automatic' },
    // The repository's Tailwind setup belongs to ColorWizard.
    css: { postcss: { plugins: [] } },
    resolve: { alias: { '@': resolve(here, '..') } },
    worker: { format: 'es' },
    server: { port: 3100 + (app ? APPS.indexOf(app) + 1 : 0), strictPort: true, fs: { allow: [resolve(here, '..')] } },
    preview: { port: 3100 + (app ? APPS.indexOf(app) + 1 : 0), strictPort: true },
    cacheDir: resolve(here, '../node_modules/.vite-creative', app ?? 'all'),
    build: {
      outDir: resolve(here, 'dist', app ?? 'all'),
      emptyOutDir: true,
      target: 'es2022',
      rollupOptions: app ? {} : { input: [resolve(here, 'index.html'), ...APPS.map((a) => resolve(here, 'apps', a, 'index.html'))] },
    },
  }
})
