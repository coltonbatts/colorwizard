import { Color, mix } from 'spectral.js'
import { compare, recipeKey } from './doctor'
import type { Pigment } from '../spectral/types'

export type Trial = {
  id: string
  base: string
  target: string
  actual: string
  predicted: string
  steps: { p: Pigment; parts: number }[]
  note: string
}
export function previousTrials(
  trials: Trial[],
  base: string,
  paints: Pigment[],
) {
  const matches = new Map<string, Trial>()
  for (const trial of trials) {
    if (trial.base.toLowerCase() !== base.toLowerCase() || !trial.steps.length)
      continue
    const key = recipeKey(trial.steps)
    if (
      !matches.has(key) &&
      trial.steps.every(({ p }) =>
        paints.some(
          (q) =>
            q.id === p.id &&
            q.hex === p.hex &&
            q.tintingStrength === p.tintingStrength,
        ),
      )
    )
      matches.set(key, trial)
  }
  return matches
}
export function recalled(
  trials: Trial[],
  target: string,
  base: string,
  paints: Pigment[],
) {
  return [...previousTrials(trials, base, paints).values()]
    .filter(
      (t) =>
        compare(target, t.actual).delta + 0.004 < compare(target, base).delta,
    )
    .sort(
      (a, b) =>
        compare(target, a.actual).delta - compare(target, b.actual).delta,
    )[0]
}

type Match = { hex: string; recipe: string }
function options(paints: Pigment[], extra?: Pigment) {
  const choices: Match[] = []
  const all = extra ? [...paints, extra] : paints
  const colors = all.map((p) => {
    const c = new Color(p.hex)
    c.tintingStrength = p.tintingStrength
    return c
  })
  all.forEach((p, i) => {
    if (extra && p !== extra) return
    choices.push({ hex: p.hex, recipe: p.name })
    for (let j = 0; j < i; j++)
      for (const [x, y] of [
        [1, 8],
        [1, 3],
        [1, 1],
        [3, 1],
        [8, 1],
      ]) {
        choices.push({
          hex: mix([colors[i], x], [colors[j], y]).toString({ format: 'hex' }),
          recipe: x + ' ' + p.name + ' + ' + y + ' ' + all[j].name,
        })
      }
  })
  return choices
}
export function coverage(
  targets: string[],
  paints: Pigment[],
  catalog: Pigment[],
) {
  function nearest(choices: Match[], index: number) {
    let error = Infinity,
      best = choices[0]
    for (const choice of choices) {
      const d = compare(targets[index], choice.hex).delta
      if (d < error) {
        error = d
        best = choice
      }
    }
    return { ...best, error, target: targets[index] }
  }
  const choices = options(paints)
  const matches = targets.map((_, i) => nearest(choices, i))
  const extra = catalog
    .filter((p) => !paints.some((q) => p.id === q.id))
    .map((p) => {
      const added = options(paints, p)
      const improved = matches.map((m, i) => {
        const candidate = nearest(added, i)
        return candidate.error < m.error ? candidate : m
      })
      const gain =
        matches.reduce(
          (sum, m, i) => sum + Math.max(0, m.error - improved[i].error),
          0,
        ) / matches.length
      return { p, gain, improved }
    })
    .sort((a, b) => b.gain - a.gain)[0]
  return { matches, extra: extra?.gain > 0.005 ? extra : null }
}

// Choose a representative pixel from each of the six most common RGB bins.
export function dominant(data: Uint8ClampedArray) {
  const bins = new Map<number, { hex: string; count: number }>()
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 160) continue
    const key =
      (data[i] >> 5) * 64 + (data[i + 1] >> 5) * 8 + (data[i + 2] >> 5)
    const bin = bins.get(key)
    if (bin) bin.count++
    else
      bins.set(key, {
        count: 1,
        hex:
          '#' +
          [data[i], data[i + 1], data[i + 2]]
            .map((v) => v.toString(16).padStart(2, '0'))
            .join(''),
      })
  }
  return [...bins.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)
    .map((b) => b.hex)
}
