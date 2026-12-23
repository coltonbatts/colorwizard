import { useEffect, useId, useState, type ReactNode } from 'react'

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      <h2>{title}{aside !== undefined && <small>{aside}</small>}</h2>
      {children}
    </section>
  )
}

interface NumberProps {
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  onChange: (value: number) => void
  disabled?: boolean
  title?: string
}

/** Keeps what is being typed; only a complete number inside the limits is passed on. */
function NumberInput({ id, value, min, max, step = 1, onChange, disabled, label }: NumberProps & { id?: string }) {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => setText(null), [value])
  const shown = text ?? String(value)
  const parsed = Number(shown)
  const valid = shown.trim() !== '' && Number.isFinite(parsed) && parsed >= min && parsed <= max
  return (
    <input
      id={id} type="number" inputMode="decimal" aria-label={id ? undefined : label} aria-invalid={!valid} disabled={disabled}
      min={min} max={max} step={step} value={shown}
      onChange={(e) => {
        setText(e.target.value)
        const v = Number(e.target.value)
        if (e.target.value.trim() !== '' && Number.isFinite(v) && v >= min && v <= max && v !== value) onChange(v)
      }}
      onBlur={() => {
        if (!valid && Number.isFinite(parsed) && shown.trim() !== '') onChange(Math.min(max, Math.max(min, parsed)))
        setText(null)
      }}
    />
  )
}

export function NumberField(props: NumberProps) {
  const id = useId()
  return (
    <div className="field" title={props.title}>
      <label htmlFor={id}>{props.label}</label>
      <span className="pair"><NumberInput id={id} {...props} /><span className="unit">{props.unit}</span></span>
    </div>
  )
}

export function Slider(props: NumberProps) {
  const id = useId()
  return (
    <div className="field" title={props.title}>
      <label htmlFor={id}>{props.label}</label>
      <span className="pair slider">
        <input id={id} type="range" min={props.min} max={props.max} step={props.step ?? 1} value={props.value} disabled={props.disabled} onChange={(e) => props.onChange(Number(e.target.value))} />
        <NumberInput {...props} />
        {props.unit !== undefined && <span className="unit">{props.unit}</span>}
      </span>
    </div>
  )
}

export interface Option<T> {
  value: T
  label: string
  disabled?: boolean
}

export function Select<T extends string | number>({ label, value, options, onChange, title, disabled }: { label: string; value: T; options: ReadonlyArray<Option<T>>; onChange: (v: T) => void; title?: string; disabled?: boolean }) {
  const id = useId()
  return (
    <div className="field" title={title}>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={String(value)} disabled={disabled} onChange={(e) => onChange(options.find((o) => String(o.value) === e.target.value)!.value)}>
        {options.map((o) => <option key={String(o.value)} value={String(o.value)} disabled={o.disabled}>{o.label}</option>)}
      </select>
    </div>
  )
}

export function Segmented<T extends string>({ label, value, options, onChange, wide }: { label: string; value: T; options: ReadonlyArray<Option<T>>; onChange: (v: T) => void; wide?: boolean }) {
  return (
    <span className={wide ? 'seg wide' : 'seg'} role="group" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" aria-pressed={o.value === value} disabled={o.disabled} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </span>
  )
}

export function Check({ label, checked, onChange, disabled, title }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; title?: string }) {
  return (
    <label className="check" title={title}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  )
}

export function Key({ rows }: { rows: ReadonlyArray<readonly [string, ReactNode]> }) {
  return <dl className="key">{rows.map(([k, v]) => <Row key={k} name={k}>{v}</Row>)}</dl>
}
const Row = ({ name, children }: { name: string; children: ReactNode }) => <><dt>{name}</dt><dd>{children}</dd></>

export const percent = (share: number, digits = 1) => `${(share * 100).toFixed(digits)}%`
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
