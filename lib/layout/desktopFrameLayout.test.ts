import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

// The project bar takes part of the window, so a full-window workbench loses its bottom edge.
it('sizes the desktop workbench to the space under the project bar', () => {
  expect(read('components/desktop/TauriAppShell.tsx')).toContain('tauri-project-shell')
  expect(read('components/workbench/CoreWorkbench.tsx')).toContain('workbench-shell')
  expect(read('app/globals.css')).toMatch(
    /\.tauri-project-shell \.workbench-shell,\s*\.tauri-project-shell \.mobile-core-shell \{ height: 100%; min-height: 0; \}/,
  )
})

// It covers the workbench, whose empty canvas showed through as a dark strip.
it('gives the empty project screen its own background', () => {
  expect(read('app/globals.css')).toMatch(/\.tauri-project-shell \.desktop-empty-swiss \{[^}]*background: var\(--paper-shell\);/)
})
