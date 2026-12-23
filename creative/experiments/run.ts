/** Runs the feasibility experiments: `npm run experiments` or `npm run experiments -- a c`. */
import { save, type ExperimentResult } from './harness'

const EXPERIMENTS: Record<string, () => Promise<{ run: () => Promise<ExperimentResult> }>> = {
  a: () => import('./a-tonal-layers'),
  b: () => import('./b-spot-plates'),
  c: () => import('./c-shared-palette'),
  d: () => import('./d-frame-comparison'),
  e: () => import('./e-spatial-contrast'),
}

const asked = process.argv.slice(2).filter((id) => id in EXPERIMENTS)
for (const id of asked.length ? asked : Object.keys(EXPERIMENTS)) {
  const result = await (await EXPERIMENTS[id]()).run()
  save(id, 'result.json', JSON.stringify(result, null, 2))
  console.log(`\n## ${id.toUpperCase()}. ${result.title}`)
  console.table(result.rows)
  for (const check of result.checks) console.log(`${check.pass ? 'PASS' : 'FAIL'}  ${check.name}: ${check.detail}`)
}
