import { useEffect, useState, type ReactNode } from 'react'
import { formatLength, fromMm, toMm } from '../../lib/creative-engine/physical'
import type { LengthUnit } from '../../lib/creative-engine/types'
import { Check, Key, NumberField, Section, Segmented } from './ui'

export interface SizeSettings {
  widthMm: number
  heightMm: number
  unit: LengthUnit
  marks: boolean
  marginMm: number
}

export const round2 = (v: number) => Math.round(v * 100) / 100
/** A length in the chosen unit, rounded for a number field */
export const inUnit = (mm: number, unit: LengthUnit) => Number(fromMm(mm, unit).toFixed(unit === 'in' ? 3 : 2))

/** A length typed in the chosen unit and kept in millimeters. */
export function LengthField({ label, mm, unit, min, max, step, title, onChange }: { label: string; mm: number; unit: LengthUnit; min: number; max: number; step: number; title?: string; onChange: (mm: number) => void }) {
  const metric = unit === 'mm'
  const limit = (v: number) => (metric ? v : Number((v / 25.4).toFixed(3)))
  return <NumberField label={label} value={inUnit(mm, unit)} min={limit(min)} max={limit(max)} step={metric ? step : limit(step)} unit={unit} title={title} onChange={(v) => onChange(toMm(v, unit))} />
}

/** Artwork size with proportions kept, registration marks and page size. `ratio` is height / width. */
export function SizeFields({ settings: s, ratio, pageName, onChange, children }: { settings: SizeSettings; ratio: number | null; pageName: string; onChange: (patch: Partial<SizeSettings>) => void; children?: ReactNode }) {
  const [locked, setLocked] = useState(true)
  useEffect(() => setLocked(true), [ratio])
  const keep = locked && ratio
  const margin = s.marks ? s.marginMm * 2 : 0
  return (
    <Section title="Size" aside={<Segmented label="Unit" value={s.unit} onChange={(unit: LengthUnit) => onChange({ unit })} options={[{ value: 'mm', label: 'mm' }, { value: 'in', label: 'in' }]} />}>
      <LengthField label="Artwork width" mm={s.widthMm} unit={s.unit} min={5} max={5000} step={1} onChange={(widthMm) => onChange(keep ? { widthMm, heightMm: round2(widthMm * ratio) } : { widthMm })} />
      <LengthField label="Artwork height" mm={s.heightMm} unit={s.unit} min={1} max={5000} step={1} onChange={(heightMm) => onChange(keep ? { heightMm, widthMm: round2(heightMm / ratio) } : { heightMm })} />
      <Check label="Keep proportions" checked={locked} onChange={(v) => { setLocked(v); if (v && ratio) onChange({ heightMm: round2(s.widthMm * ratio) }) }} />
      {children}
      <Check label="Registration marks" checked={s.marks} onChange={(marks) => onChange({ marks })} />
      {s.marks && <LengthField label="Margin" mm={s.marginMm} unit={s.unit} min={7} max={100} step={1} onChange={(marginMm) => onChange({ marginMm })} />}
      <Key rows={[[pageName, `${formatLength(s.widthMm + margin, s.unit)} x ${formatLength(s.heightMm + margin, s.unit)}`]]} />
    </Section>
  )
}

export const TRACE_SIDES = [512, 1024, 2048, 3072]
/** Working resolutions up to the picture's own size. */
export const traceOptions = (longSide: number) => TRACE_SIDES.map((s) => {
  const redundant = longSide > 0 && TRACE_SIDES.some((t) => t < s && t >= longSide)
  return { value: s, label: !redundant && longSide && longSide <= s ? `${longSide} px (all of it)` : `${s} px`, disabled: redundant }
})
