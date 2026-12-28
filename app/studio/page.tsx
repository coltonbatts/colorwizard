'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { usePaletteStore } from '@/lib/store/usePaletteStore'
import { studioSync, useStudio } from '@/lib/store/useStudio'
import { usePaintPalette } from '@/components/simple/PaintPalette'
import {
  makeCustomTube,
  resolvePalettePigments,
} from '@/lib/paint/palettePigments'
import { PALETTE, EARTH_TUBES } from '@/lib/spectral/palette'
import { generatePaletteId, type PaletteColor } from '@/lib/types/palette'
import Sampler from '../doctor/Sampler'
import { progress, simpleParts } from '@/lib/paint/doctor'
import Backup from './Backup'
import Reference from './Reference'
import d from '../doctor/doctor.module.css'
import s from './studio.module.css'

const library: PaletteColor[] = [...PALETTE, ...EARTH_TUBES].map((p) => ({
  id: p.id,
  displayName: p.name,
}))
const tabs = [
  'Paints',
  'Materials',
  'Mix journal',
  'What can I paint?',
  'Backup',
]
export default function Studio() {
  const active = usePaintPalette()
  const store = usePaletteStore()
  const { tubes, notes, materials, trials } = useStudio()
  useEffect(() => () => studioSync.setEditing(false), [])
  const noteEvents = {
    onFocus: () => studioSync.setEditing(true),
    onBlur: () => studioSync.setEditing(false),
  }
  const [tab, setTab] = useState(0)
  const [adding, setAdding] = useState(false)
  const [sampling, setSampling] = useState(false)
  const [hex, setHex] = useState('#BA603A')
  const [error, setError] = useState('')
  const [back, setBack] = useState('/doctor')
  useEffect(() => {
    const q = new URLSearchParams(location.search)
    if (q.get('tab') === 'backup') setTab(4)
    if (q.get('tab') === 'journal') setTab(2)
    if (q.has('target')) setBack('/doctor?' + q.toString())
  }, [])
  const paints = resolvePalettePigments(active.colors)
  const all = [
    ...active.colors,
    ...tubes,
    ...store.palettes.flatMap((p) => p.colors),
    ...library,
  ]
  const catalog = resolvePalettePigments(all)
  function change(color: PaletteColor, on: boolean) {
    const colors = on
      ? active.colors.filter((c) => c.id !== color.id)
      : [...active.colors, color]
    if (on && paints.length <= 2) return
    if (active.isDefault) {
      const id = generatePaletteId()
      store.createPalette({
        id,
        colors,
        name: 'My studio',
        createdAt: Date.now(),
        isDefault: false,
        isActive: false,
      })
      store.setActivePalette(id)
    } else store.updatePalette({ ...active, colors })
    if (color.hex && !tubes.some((t) => t.id === color.id))
      useStudio.setState(({ tubes }) => ({ tubes: [color, ...tubes] }))
  }
  return (
    <main className={d.page}>
      <div className={d.wrap}>
        <header className={d.row}>
          <Link href="/">ColorWizard</Link>
          <Link className={s.cta} href={back}>
            Color Doctor ↗
          </Link>
        </header>
        <div className={d.title}>
          <h1>
            Living <em>Palette</em>
          </h1>
          <p>
            Your studio, from the tubes on your table to the mixes worth
            repeating.
          </p>
        </div>
        <nav className={s.tabs}>
          {tabs.map((name, i) => (
            <button
              key={name}
              aria-pressed={i === tab}
              onClick={() => setTab(i)}
            >
              {name}
            </button>
          ))}
        </nav>
        {tab === 0 && (
          <>
            <div className={s.bar}>
              <div>
                <small>ACTIVE IN COLOR DOCTOR</small>
                <select
                  aria-label="Active palette"
                  value={active.id}
                  onChange={(e) => store.setActivePalette(e.target.value)}
                >
                  {store.palettes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.isDefault ? 'Core six + Burnt Sienna' : p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className={s.dots}>
                {paints.map((p) => (
                  <i key={p.id} title={p.name} style={{ background: p.hex }} />
                ))}
              </div>
              <button
                onClick={() => {
                  setAdding(!adding)
                  setError('')
                }}
              >
                {adding ? 'Cancel' : '+ Add tube'}
              </button>
            </div>
            {adding && (
              <form
                className={s.form}
                onSubmit={(e) => {
                  e.preventDefault()
                  const f = new FormData(e.currentTarget)
                  const tube = makeCustomTube(
                    String(f.get('name')),
                    hex,
                    Number(f.get('strength')),
                  )
                  if (!tube || catalog.some((c) => c.id === tube.id)) {
                    setError('Enter a unique tube name and color.')
                    return
                  }
                  change(tube, false)
                  useStudio.setState(({ notes }) => ({
                    notes: { ...notes, [tube.id]: String(f.get('note')) },
                  }))
                  setAdding(false)
                }}
              >
                <label>
                  Paint name
                  <input
                    name="name"
                    required
                    maxLength={70}
                    placeholder="Studio violet"
                  />
                </label>
                <label>
                  Brand, medium & notes
                  <input name="note" placeholder="Oil · PV23" />
                </label>
                <label>
                  Tint strength (1 = standard)
                  <input
                    name="strength"
                    type="number"
                    defaultValue="1"
                    min=".1"
                    max="20"
                    step=".1"
                    required
                  />
                </label>
                <button type="button" onClick={() => setSampling(true)}>
                  <i className={s.chip} style={{ background: hex }} /> Sample
                  color · {hex}
                </button>
                <button className={d.primary}>Save tube</button>
                <span role="alert">{error}</span>
              </form>
            )}
            <div className={s.heading}>
              <h2>Paint cabinet</h2>
              <span>
                {paints.length} active · {catalog.length} available
              </span>
            </div>
            <p>
              Switch tubes on to use them in recipes. Keep at least two active.{' '}
              {active.isDefault
                ? 'Your first change creates a personal copy.'
                : ''}
            </p>
            <div className={s.cards}>
              {catalog.map((p) => {
                const on = paints.some((a) => a.id === p.id)
                const tube = all.find((a) => a.id === p.id)!
                return (
                  <article key={p.id}>
                    <button
                      className={s.paint}
                      aria-label={p.name}
                      aria-pressed={on}
                      disabled={on && paints.length <= 2}
                      onClick={() => change(tube, on)}
                      style={{
                        background:
                          'linear-gradient(135deg,' +
                          p.hex +
                          '24,' +
                          p.hex +
                          '52)',
                      }}
                    >
                      <span className={s.badge}>
                        {on ? '✓ Active' : '+ Use'}
                      </span>
                      <span className={s.tube} style={{ color: p.hex }}>
                        <i />
                        <b>CW</b>
                      </span>
                    </button>
                    <div className={s.caption}>
                      <strong>{p.name}</strong>
                      <small>
                        {p.hex} · {p.tintingStrength}×
                      </small>
                      <details>
                        <summary>{notes[p.id] || 'Add notes'}</summary>
                        <textarea
                          aria-label={p.name + ' notes'}
                          placeholder="Brand, medium, pigment code…"
                          {...noteEvents}
                          value={notes[p.id] || ''}
                          onChange={(e) =>
                            useStudio.setState(({ notes }) => ({
                              notes: { ...notes, [p.id]: e.target.value },
                            }))
                          }
                        />
                      </details>
                      <a href={'/doctor?target=' + p.hex.slice(1)}>
                        Match color ↗
                      </a>
                      {tube.hex &&
                        !on &&
                        !store.palettes.some((a) =>
                          a.colors.some((c) => c.id === p.id),
                        ) && (
                          <button
                            onClick={() =>
                              useStudio.setState(({ tubes }) => ({
                                tubes: tubes.filter((t) => t.id !== p.id),
                              }))
                            }
                          >
                            Forget tube
                          </button>
                        )}
                    </div>
                  </article>
                )
              })}
            </div>
          </>
        )}
        {tab === 1 && (
          <section>
            <h2>Studio materials</h2>
            <p>Keep a record of your favorite tools and surfaces.</p>
            <form
              className={s.form}
              onSubmit={(e) => {
                e.preventDefault()
                const f = new FormData(e.currentTarget)
                const name = String(f.get('name')).trim()
                if (!name) return
                useStudio.setState(({ materials }) => ({
                  materials: [
                    {
                      id: generatePaletteId(),
                      name,
                      kind: String(f.get('kind')),
                      note: String(f.get('note')),
                    },
                    ...materials,
                  ],
                }))
                e.currentTarget.reset()
              }}
            >
              <select name="kind" aria-label="Type">
                {['Brush', 'Surface', 'Medium', 'Other'].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
              <input name="name" required placeholder="Material name" />
              <input name="note" placeholder="Size, brand or notes" />
              <button>Add material</button>
            </form>
            {materials.map((m) => (
              <div className={s.line} key={m.id}>
                <span>
                  {m.name}
                  <small>
                    {m.kind} · {m.note}
                  </small>
                </span>
                <button
                  onClick={() =>
                    useStudio.setState(({ materials }) => ({
                      materials: materials.filter((v) => v.id !== m.id),
                    }))
                  }
                >
                  Remove
                </button>
              </div>
            ))}
          </section>
        )}
        {tab === 2 && (
          <section>
            <h2>Mix journal</h2>
            <p>
              In Color Doctor, resample after adding half or all of the
              suggested dose and save the result. Repeat trials inform
              corrections for the same starting color and tubes.
            </p>
            {!trials.length && (
              <Link href={back}>Record your first mix in Color Doctor →</Link>
            )}
            {trials.map((t) => (
              <div className={s.record} key={t.id}>
                <strong>{progress(t.target, t.base, t.actual)}</strong>
                <div className={s.line}>
                  {['Start', 'Predicted', 'Measured', 'Target'].map(
                    (label, i) => (
                      <span key={label}>
                        <i
                          className={s.chip}
                          style={{
                            background: [
                              t.base,
                              t.predicted,
                              t.actual,
                              t.target,
                            ][i],
                          }}
                        />
                        <small>{label}</small>
                      </span>
                    ),
                  )}
                </div>
                <p>
                  {simpleParts(t.steps).base} parts {t.base} +{' '}
                  {simpleParts(t.steps)
                    .steps.map((a) => a.parts + ' ' + a.p.name)
                    .join(' + ')}{' '}
                  → {t.actual}
                </p>
                <input
                  aria-label="Mix notes"
                  placeholder="Lighting, surface, wet or dry…"
                  {...noteEvents}
                  value={t.note}
                  onChange={(e) =>
                    useStudio.setState(({ trials }) => ({
                      trials: trials.map((v) =>
                        v.id === t.id ? { ...v, note: e.target.value } : v,
                      ),
                    }))
                  }
                />
                <a
                  href={
                    '/doctor?target=' +
                    t.target.slice(1) +
                    '&mix=' +
                    t.base.slice(1)
                  }
                >
                  Repeat in Color Doctor ↗
                </a>
                <button
                  onClick={() =>
                    useStudio.setState(({ trials }) => ({
                      trials: trials.filter((v) => v.id !== t.id),
                    }))
                  }
                >
                  Remove
                </button>
              </div>
            ))}
          </section>
        )}
        <div hidden={tab !== 3}>
          <Reference
            paints={paints}
            catalog={catalog}
            activate={(id) => change(all.find((a) => a.id === id)!, false)}
          />
        </div>
        {tab === 4 && <Backup />}
        <footer>
          Stored in this browser on this device. Swatches and recipes are
          estimates.
        </footer>
      </div>
      {sampling && (
        <Sampler
          title="Tube swatch"
          value={hex}
          save={(v) => {
            setHex(v)
            setSampling(false)
          }}
          close={() => setSampling(false)}
        />
      )}
    </main>
  )
}
