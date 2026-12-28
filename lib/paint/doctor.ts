import { Color, mix } from 'spectral.js'
import { hexToRgb } from '../color/conversions'
import { rgbToOklab } from '../color/oklab'
import type { Pigment } from '../spectral/types'

const lab = (hex: string) => rgbToOklab(hexToRgb(hex)!)
export function compare(target: string, sample: string) {
  const t = lab(target),
    s = lab(sample)
  const chroma = (c: typeof t) => Math.hypot(c.a, c.b)
  const delta = Math.hypot(s.L - t.L, s.a - t.a, s.b - t.b)
  const axes = [
    ['Value', s.L - t.L, 'Darker', 'Lighter'],
    ['Chroma', chroma(s) - chroma(t), 'Muted', 'Vivid'],
    ['Red / green', s.a - t.a, 'Greener', 'Redder'],
    ['Blue / yellow', s.b - t.b, 'Bluer', 'Yellower'],
  ] as const
  return { delta, axes }
}

type Step = { p: Pigment; parts: number }
export function recipeKey(steps: Step[]) {
  return JSON.stringify(
    steps
      .map(({ p, parts }) => [p.id, p.hex, p.tintingStrength, parts])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  )
}
export function simpleParts(steps: Step[]) {
  const unit = Math.min(32, ...steps.map((s) => s.parts))
  return {
    base: 32 / unit,
    steps: steps.map((s) => ({ ...s, parts: s.parts / unit })),
  }
}
export function halfTrial(base: string, steps: Step[]) {
  const half = steps.map((s) => ({ ...s, parts: s.parts / 2 }))
  const additions: [Color, number][] = half.map(({ p, parts }) => {
    const c = new Color(p.hex)
    c.tintingStrength = p.tintingStrength
    return [c, parts]
  })
  return {
    steps: half,
    predicted: mix([new Color(base), 32], ...additions).toString({
      format: 'hex',
    }),
  }
}
export function progress(target: string, base: string, actual: string) {
  const before = compare(target, base).delta,
    after = compare(target, actual).delta
  if (Math.abs(before - after) < 0.005) return 'Little change'
  if (after > before) return 'Farther from target'
  return after < 0.025
    ? 'Close match'
    : Math.round((100 * (before - after)) / before) + '% closer in OKLab'
}
export function correct(
  target: string,
  sample: string,
  pigments: Pigment[],
  observations: Map<string, string> = new Map(),
) {
  const { delta } = compare(target, sample)
  const base = new Color(sample)
  const tubes = pigments.map((p) => {
    const color = new Color(p.hex)
    color.tintingStrength = p.tintingStrength
    return { p, color }
  })

  let best = { hex: sample, error: delta, steps: [] as Step[] }
  if (delta < 0.025) return best
  // Search one and two additions per 32 parts of the sampled mixture.
  // Prefer simpler corrections when the perceptual gain is negligible.
  const score = (r: typeof best) => {
    const measured = observations.size
      ? observations.get(recipeKey(r.steps))
      : undefined
    return (
      (measured ? compare(target, measured).delta : r.error) +
      r.steps.length * 0.004 +
      r.steps.reduce((n, s) => n + s.parts, 0) * 0.0006
    )
  }
  const doses = [0.25, 0.5, 1, 2, 4, 8, 16]
  const singles = tubes
    .map((tube) => {
      let nearest = Infinity
      for (const parts of doses) {
        const hex = mix([base, 32], [tube.color, parts]).toString({
          format: 'hex',
        })
        const error = compare(target, hex).delta
        nearest = Math.min(nearest, error)
        const trial = { hex, error, steps: [{ p: tube.p, parts }] }
        if (score(trial) < score(best)) best = trial
      }
      return { ...tube, nearest }
    })
    .sort((a, b) => a.nearest - b.nearest)
    .slice(0, 8)
  singles.forEach((a, i) =>
    singles.slice(i + 1).forEach((b) => {
      for (const x of doses)
        for (const y of doses) {
          if (x + y > 16) continue
          const hex = mix([base, 32], [a.color, x], [b.color, y]).toString({
            format: 'hex',
          })
          const trial = {
            hex,
            error: compare(target, hex).delta,
            steps: [
              { p: a.p, parts: x },
              { p: b.p, parts: y },
            ],
          }
          if (score(trial) < score(best)) best = trial
        }
    }),
  )
  return best
}

export function balance(rgb: number[], gray: number[] | null) {
  const mean = gray ? (gray[0] + gray[1] + gray[2]) / 3 : 1
  return (
    '#' +
    rgb
      .map((v, i) =>
        Math.min(255, Math.round(v * (gray ? mean / gray[i] : 1)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
