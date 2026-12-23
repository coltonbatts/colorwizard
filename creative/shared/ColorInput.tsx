import { useEffect, useRef, useState } from 'react'
import { parseHex } from '../../lib/creative-engine/palette'

/** A swatch that opens the system color picker, and the same color as text. */
export function ColorInput({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  // The picker sends a stream of colors while it is open; only the one it closes on counts.
  const picker = useRef<HTMLInputElement>(null)
  const change = useRef(onChange)
  change.current = onChange
  useEffect(() => {
    const el = picker.current!
    const done = () => change.current(el.value.toUpperCase())
    el.addEventListener('change', done)
    return () => el.removeEventListener('change', done)
  }, [])
  const commit = (raw: string) => {
    const hex = parseHex(raw)
    if (hex && hex !== value) onChange(hex)
    else setText(value)
  }
  return (
    <span className="pair color">
      <input type="color" aria-label={`${label}, picker`} ref={picker} value={(parseHex(text) ?? value).toLowerCase()} onChange={(e) => setText(e.target.value.toUpperCase())} />
      <input type="text" aria-label={label} spellCheck={false} maxLength={7} value={text} aria-invalid={!parseHex(text)} onChange={(e) => setText(e.target.value)} onBlur={(e) => commit(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') commit(e.currentTarget.value) }} />
    </span>
  )
}
