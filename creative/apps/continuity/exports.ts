import { escapeXml } from '../../../lib/creative-engine/svg'
import { csvRow } from '../../shared/save'
import { MIN_VALID, type Region, type Stats, type Tolerances } from './continuity'

export const CAVEAT = 'Both files are read as sRGB pictures, as a display shows them. L* and ΔE describe how they look. The light ratio compares displayed light, not scene exposure, so do not read it as stops. Log, RAW and HDR footage is not supported.'

const r = (v: number, places = 2) => (Number.isFinite(v) ? Number(v.toFixed(places)) : NaN)
export const signed = (v: number, places = 1) => (Number.isFinite(v) ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(places)}` : 'none')

export function headline(s: Stats): string {
  if (!(s.validShare > 0)) return 'The frames do not overlap.'
  const d = s.meanDeltaL
  const size = Math.abs(d)
  if (size < 0.5) return 'Overall brightness matches.'
  return `The comparison is ${size.toFixed(1)} L* ${d > 0 ? 'lighter' : 'darker'} overall.`
}

export function regionsCsv(rows: ReadonlyArray<{ region: Region | null; stats: Stats }>, t: Tolerances): string {
  const head = ['region', 'x', 'y', 'width', 'height', 'compared_share', 'measurable', 'reference_L', 'comparison_L', 'mean_delta_L', 'p95_abs_delta_L', 'mean_dE00', 'p95_dE00', 'display_light_ratio_log2_median', 'ratio_left_out_share', `share_over_${t.lightness}_L`, `share_over_${t.color}_dE00`]
  return `${[csvRow(head), ...rows.map(({ region, stats: s }) => {
    const ok = s.validShare >= MIN_VALID
    const v = (x: number, p = 2) => (ok ? r(x, p) : NaN)
    return csvRow([region?.name ?? 'Whole frame', r(region?.x ?? 0, 4), r(region?.y ?? 0, 4), r(region?.width ?? 1, 4), r(region?.height ?? 1, 4), r(s.validShare, 4), ok ? 'yes' : 'no', v(s.lightnessA), v(s.lightnessB), v(s.meanDeltaL), v(s.p95AbsDeltaL), v(s.meanDeltaE), v(s.p95DeltaE), v(s.lightRatio, 3), v(s.ratioSkipped, 4), v(s.overLightness, 4), v(s.overColor, 4)])
  })].join('\n')}\n`
}

export function reportHtml(o: { reference: string; comparison: string; whole: Stats; rows: ReadonlyArray<{ region: Region; stats: Stats }>; tolerances: Tolerances; images: { sideBySide: string; annotated: string }; overlay: string; working: string }): string {
  const row = (name: string, s: Stats) => s.validShare < MIN_VALID
    ? `<tr><td>${escapeXml(name)}</td><td colspan="6">Not measured: only ${(s.validShare * 100).toFixed(0)}% of it is in both frames.</td></tr>`
    : `<tr><td>${escapeXml(name)}</td><td>${s.lightnessA.toFixed(1)}</td><td>${s.lightnessB.toFixed(1)}</td><td>${signed(s.meanDeltaL)}</td><td>${s.meanDeltaE.toFixed(1)}</td><td>${(s.overLightness * 100).toFixed(0)}%</td><td>${(s.overColor * 100).toFixed(0)}%</td></tr>`
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeXml(o.reference)} and ${escapeXml(o.comparison)}</title>
<style>
@page { margin: 12mm }
* { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact }
body { font: 10px/14px "Helvetica Neue", Helvetica, Arial, sans-serif; color: #000; max-width: 186mm; margin: 0 auto }
h1 { font-size: 20px; line-height: 24px; letter-spacing: -0.01em; border-bottom: 2px solid #000; padding-bottom: 8px }
p { margin: 6px 0 }
img { display: block; width: 100%; max-height: 95mm; object-fit: contain; object-position: left; margin-top: 8px }
table { width: 100%; border-collapse: collapse; margin-top: 10px; font-variant-numeric: tabular-nums }
th { font-weight: 400; text-align: right; border-bottom: 1px solid #000; padding: 2px 4px; vertical-align: bottom }
td { text-align: right; border-bottom: 1px solid #bbb; padding: 3px 4px }
th:first-child, td:first-child, td[colspan] { text-align: left }
tr { break-inside: avoid }
</style></head><body>
<h1>${escapeXml(headline(o.whole))}</h1>
<p>Reference: ${escapeXml(o.reference)}. Comparison: ${escapeXml(o.comparison)}. Compared at ${escapeXml(o.working)}; ${(o.whole.validShare * 100).toFixed(0)}% of the frame has picture in both.</p>
<img src="${o.images.sideBySide}" alt="Both frames side by side">
<img src="${o.images.annotated}" alt="${escapeXml(o.overlay)}">
<p>${escapeXml(o.overlay)}</p>
<table><thead><tr><th>Area</th><th>Reference L*</th><th>Comparison L*</th><th>Difference L*</th><th>Average ΔE</th><th>Over ${o.tolerances.lightness} L*</th><th>Over ${o.tolerances.color} ΔE</th></tr></thead><tbody>
${row('Whole frame', o.whole)}
${o.rows.map((x) => row(x.region.name, x.stats)).join('\n')}
</tbody></table>
<p>${escapeXml(CAVEAT)}</p>
</body></html>
`
}
