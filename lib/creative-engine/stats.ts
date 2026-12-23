/** Summary statistics, for reports. Values that are not finite are skipped and counted. */
export interface Summary {
  count: number
  skipped: number
  mean: number
  median: number
  p05: number
  p95: number
  min: number
  max: number
}

/** `mask` limits the summary to nonzero entries. Percentiles are nearest-rank. An empty selection gives NaN, not 0. */
export function summarize(values: ArrayLike<number>, mask?: ArrayLike<number>): Summary {
  const kept: number[] = []
  let skipped = 0
  for (let i = 0; i < values.length; i++) {
    if (mask && !mask[i]) continue
    if (Number.isFinite(values[i])) kept.push(values[i])
    else skipped++
  }
  const sorted = Float64Array.from(kept).sort()
  const n = sorted.length
  const rank = (q: number) => (n === 0 ? NaN : sorted[Math.min(n - 1, Math.max(0, Math.ceil(q * n) - 1))])
  let sum = 0
  for (const v of sorted) sum += v
  return { count: n, skipped, mean: n ? sum / n : NaN, median: rank(0.5), p05: rank(0.05), p95: rank(0.95), min: rank(0), max: rank(1) }
}

/** Weighted mean and nearest-rank percentiles of `values`, for histogram entries that stand for many pixels. */
export function summarizeWeighted(values: ArrayLike<number>, weights: ArrayLike<number>): { mean: number; median: number; p95: number; max: number } {
  const order = Array.from({ length: values.length }, (_, i) => i).filter((i) => weights[i] > 0).sort((a, b) => values[a] - values[b])
  let total = 0
  let sum = 0
  for (const i of order) {
    total += weights[i]
    sum += weights[i] * values[i]
  }
  const rank = (q: number) => {
    let acc = 0
    for (const i of order) {
      acc += weights[i]
      if (acc >= q * total - 1e-9) return values[i]
    }
    return NaN
  }
  return { mean: total ? sum / total : NaN, median: rank(0.5), p95: rank(0.95), max: order.length ? values[order[order.length - 1]] : NaN }
}
