import { escapeXml, mm, svgDocument } from '../../../lib/creative-engine/svg'
import { csvRow } from '../../shared/save'
import { CLEAR_MISS, type DirectorReport, type DirectorSettings } from './director'

export const CAVEAT = 'Distances are CIEDE2000 on screen colors. They say how close the flat colors are on screen, not in print, paint or thread.'

const r = (v: number, places = 3) => Number(v.toFixed(places))
const cssName = (name: string) => name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

export function paletteCss(report: DirectorReport): string {
  const used = new Set<string>()
  const lines = report.palette.map((c, i) => {
    let name = cssName(c.name) || `color-${i + 1}`
    if (/^\d/.test(name)) name = `color-${name}`
    const base = name
    for (let k = 2; used.has(name); k++) name = `${base}-${k}`
    used.add(name)
    return `  --${name}: ${c.hex.toLowerCase()};`
  })
  return `:root {\n${lines.join('\n')}\n}\n`
}

export function paletteSvg(report: DirectorReport, title: string): string {
  const cols = Math.min(4, Math.max(1, report.palette.length))
  const w = 45
  const h = 40
  const rows = Math.ceil(report.palette.length / cols)
  const body = report.palette.map((c, i) => {
    const x = 10 + (i % cols) * w
    const y = 10 + Math.floor(i / cols) * h
    return `<g><rect x="${mm(x)}" y="${mm(y)}" width="${w - 5}" height="24" fill="${c.hex}"/><text x="${mm(x)}" y="${mm(y + 29)}" font-family="Helvetica, Arial, sans-serif" font-size="3.6" font-weight="700">${escapeXml(c.name)}</text><text x="${mm(x)}" y="${mm(y + 33.5)}" font-family="Helvetica, Arial, sans-serif" font-size="3.2">${c.hex}  ${(c.usage * 100).toFixed(1)}%</text></g>`
  }).join('\n')
  return svgDocument({ widthMm: 15 + cols * w, heightMm: 15 + rows * h }, `${title}, palette`, body)
}

export function reportCsv(report: DirectorReport, names: ReadonlyMap<number, string>, pull: number[] | null): string {
  const head = ['picture', 'say_share', 'shared_mean_dE00', 'shared_median_dE00', 'shared_p95_dE00', `share_over_${CLEAR_MISS}_dE00`, 'own_palette_mean_dE00', 'cost_of_sharing_dE00', 'pull_on_others_dE00', ...report.palette.map((c) => `uses_${c.hex}`)]
  const rows = report.pictures.map((p, i) => csvRow([names.get(p.id) ?? '', r(p.weight, 4), r(p.shared.mean), r(p.shared.median), r(p.shared.p95), r(p.shared.missShare, 4), r(p.own.mean), r(p.shared.mean - p.own.mean), pull ? r(pull[i]) : '', ...p.usage.map((u) => r(u, 4))]))
  const all = csvRow(['All pictures', 1, r(report.all.mean), r(report.all.median), r(report.all.p95), r(report.all.missShare, 4), r(report.own.mean), r(report.all.mean - report.own.mean), '', ...report.palette.map((c) => r(c.usage, 4))])
  return `${[csvRow(head), ...rows, all].join('\n')}\n`
}

export function paletteJson(report: DirectorReport, names: ReadonlyMap<number, string>, pull: number[] | null, s: DirectorSettings): string {
  return `${JSON.stringify({
    format: 'palette-director',
    formatVersion: 1,
    palette: report.palette.map((c, i) => ({ number: i + 1, name: c.name, hex: c.hex, chosenBy: c.locked ? 'you' : 'fit', usage: r(c.usage, 4) })),
    candidates: s.shelf ? { source: 'your list', colors: s.shelf } : { source: 'colors found in the pictures' },
    weighting: s.weighting,
    metric: 'CIEDE2000',
    collection: { shared: roundFit(report.all), ownPalettes: roundFit(report.own) },
    pictures: report.pictures.map((p, i) => ({
      name: names.get(p.id) ?? '', shareOfSay: r(p.weight, 4), shared: roundFit(p.shared), ownPalette: { colors: p.ownPalette, ...roundFit(p.own) },
      pullOnOthers: pull ? r(pull[i]) : null, usage: p.usage.map((u) => r(u, 4)), lightnessInTenths: p.lightness.map((v) => r(v, 4)), chromaInTens: p.chroma.map((v) => r(v, 4)),
      poorlyServedColors: p.lost.map((l) => ({ hex: l.hex, share: r(l.share, 4), deltaE00: r(l.deltaE, 1) })),
    })),
    note: CAVEAT,
  }, null, 2)}\n`
}
const roundFit = (f: { mean: number; median: number; p95: number; missShare: number }) => ({ mean: r(f.mean), median: r(f.median), p95: r(f.p95), shareOver10: r(f.missShare, 4) })
