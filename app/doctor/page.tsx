'use client'
import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  compare,
  correct,
  simpleParts,
  halfTrial,
  progress,
  recipeKey,
} from '@/lib/paint/doctor'
import { resolvePalettePigments } from '@/lib/paint/palettePigments'
import PaintPalette, { usePaintPalette } from '@/components/simple/PaintPalette'
import Sampler from './Sampler'
import s from './doctor.module.css'

import { studioSync, useStudio } from '@/lib/store/useStudio'
import { recalled, previousTrials, type Trial } from '@/lib/paint/living'
import { generatePaletteId } from '@/lib/types/palette'
const demo = ['#DF946E', '#995454']
export default function Doctor() {
  const trials = useStudio((state) => state.trials)
  const [pending, setPending] = useState<Trial | null>(null)
  const [savedId, setSaved] = useState<string | null>(null)
  const phase = studioSync.usePhase()
  const saved = phase === 'ready' && trials.some((t) => t.id === savedId)
  const measuring = useRef<Pick<Trial, 'steps' | 'predicted'> | null>(null)
  const palette = usePaintPalette()
  const signature = JSON.stringify([palette.id, palette.colors])
  const previous = useRef(signature)
  const [announcement, announce] = useState('')
  useEffect(() => {
    if (previous.current === signature) return
    previous.current = signature
    window.speechSynthesis?.cancel()
    announce(
      'Palette updated · ' +
        palette.name +
        ' · ' +
        palette.colors.length +
        ' tubes. New suggestions use these paints.',
    )
  }, [signature, palette.name, palette.colors.length])
  const [target, setTarget] = useState(demo[0])
  const [samples, setSamples] = useState([demo[1]])
  const [edit, setEdit] = useState('')
  const [example, setExample] = useState(true)
  useEffect(() => {
    const query = new URLSearchParams(location.search).get('target')
    if (query && /^[a-f0-9]{6}$/i.test(query)) {
      setTarget('#' + query)
      const mix = new URLSearchParams(location.search).get('mix')
      setSamples(mix && /^[a-f0-9]{6}$/i.test(mix) ? ['#' + mix] : [])
      setExample(false)
    }
    return () => window.speechSynthesis?.cancel()
  }, [])
  const sample = samples.at(-1)
  const paints = useMemo(
    () => resolvePalettePigments(palette.colors),
    [palette],
  )
  const past = useMemo(
    () => previousTrials(example ? [] : trials, sample || '', paints),
    [example, trials, sample, paints],
  )
  const estimate = useMemo(
    () =>
      sample
        ? correct(
            target,
            sample,
            paints,
            new Map([...past].map(([key, t]) => [key, t.actual])),
          )
        : null,
    [target, sample, paints, past],
  )
  const memory =
    !example && sample && estimate && estimate.error >= 0.025
      ? recalled(trials, target, sample, paints)
      : undefined
  const observed = estimate ? past.get(recipeKey(estimate.steps)) : undefined
  const repeat =
    observed ||
    (memory &&
    estimate &&
    compare(target, memory.actual).delta <= estimate.error + 0.015
      ? memory
      : null)
  const result = repeat ? { steps: repeat.steps, hex: repeat.actual } : estimate
  const dose = simpleParts(result?.steps || [])
  function record(half: boolean) {
    if (!pending) return
    const entry = half
      ? { ...pending, ...halfTrial(pending.base, pending.steps) }
      : pending
    useStudio.setState((state) => ({ trials: [entry, ...state.trials] }))
    setSaved(entry.id)
    setPending(null)
  }
  const studio =
    '/studio' +
    (target && !example
      ? '?target=' + target.slice(1) + (sample ? '&mix=' + sample.slice(1) : '')
      : '')
  const diff = sample ? compare(target, sample) : null
  const close = diff && diff.delta < 0.025
  const recipe = dose.steps
    .map(
      ({ p, parts }) =>
        parts + ' ' + (parts === 1 ? 'part' : 'parts') + ' of ' + p.name,
    )
    .join(' and ')
  const traits = diff?.axes
    .filter(([, d]) => Math.abs(d) > 0.015)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, 2)
    .map(([, d, low, high]) => (d < 0 ? low : high).toLowerCase())
    .join(' and ')
  const diagnosis =
    traits && !close
      ? 'Compared with the target, your mix looks ' + traits + '. '
      : ''
  const instruction = recipe
    ? diagnosis +
      'For ' +
      dose.base +
      ' parts of your mix, try ' +
      recipe +
      '. Try half the addition first, then sample again.'
    : close
      ? 'Close match. Check a dry swatch in the same light.'
      : 'Try a fresh pile or change your paints.'
  return (
    <main className={s.page}>
      <div className={s.wrap}>
        <header className={s.row}>
          <Link href="/">ColorWizard</Link>
          <button
            onClick={() => {
              setSamples([])
              setExample(false)
              setTarget('')
              setPending(null)
              setSaved(null)
              window.speechSynthesis?.cancel()
            }}
          >
            ↺ Start over
          </button>
        </header>
        <div className={s.title}>
          <h1>
            Color <em>Doctor</em>
          </h1>
          <p>Match a reference with the paint already on your palette.</p>
        </div>
        <div className={s.grid}>
          <section>
            <div className={s.row}>
              <h2>Compare colors</h2>
              <small>
                {example
                  ? 'Example pair'
                  : samples.length
                    ? 'Sample ' + samples.length
                    : 'New session'}
              </small>
            </div>
            <div role="status">{announcement}</div>
            {example && (
              <p>
                Practice only. Example adjustments stay out of your journal.
                Choose a target or enter your own mix to begin.
              </p>
            )}
            <div className={s.pair}>
              {[target, sample].map((hex, i) => (
                <button
                  key={i}
                  disabled={i === 1 && !target}
                  onClick={() => setEdit(i ? 'Your mix' : 'Target')}
                  style={{
                    background: hex || '#e6e2d8',
                    color:
                      hex && compare('#000000', hex).delta < 0.61
                        ? 'white'
                        : '#20251f',
                  }}
                >
                  <span>
                    {i ? 'Your mix' : 'Target'} <b>↗</b>
                  </span>
                  <code>{hex || '＋ Add color'}</code>
                </button>
              ))}
            </div>
            <p>
              Tap either swatch to open a photo, use the camera or enter a hex
              code.
            </p>
            {diff && (
              <>
                <h2>How your mix differs</h2>
                {diff.axes.map(([name, d, low, high]) => (
                  <div className={s.axis} key={name}>
                    <span>{name}</span>
                    <div>
                      <i
                        style={{
                          left: Math.min(98, Math.max(2, 50 + d * 200)) + '%',
                        }}
                      />
                    </div>
                    <strong>
                      {Math.abs(d) < 0.015 ? 'Similar' : d < 0 ? low : high}
                    </strong>
                  </div>
                ))}
              </>
            )}
          </section>
          <div>
            {pending && (
              <div className={s.saveTrial}>
                <strong>
                  {progress(pending.target, pending.base, pending.actual)}
                </strong>
                <p>
                  How much did you add to {simpleParts(pending.steps).base}{' '}
                  parts of the previous mix? Save only a dose you measured.
                </p>
                <p>
                  Full dose ·{' '}
                  {simpleParts(pending.steps)
                    .steps.map((a) => a.parts + ' × ' + a.p.name)
                    .join(' + ')}
                </p>
                <button onClick={() => record(true)}>Save half dose</button>
                <button onClick={() => record(false)}>Save full dose</button>
                <button onClick={() => setPending(null)}>Skip</button>
              </div>
            )}
            <section className={s.plan} aria-live="polite">
              <small>
                ✦ &nbsp; {repeat ? 'From your mix journal' : 'Next adjustment'}
              </small>
              <h2>
                {!result
                  ? 'Sample your colors'
                  : close
                    ? 'Close match'
                    : recipe
                      ? 'Try a test pile'
                      : 'Start a fresh pile'}
              </h2>
              {!result ? (
                <p>
                  {target
                    ? 'Choose Your mix to sample the paint on your palette.'
                    : 'Choose Target to set your reference color.'}
                </p>
              ) : (
                <>
                  {recipe ? (
                    <>
                      <p>
                        {diagnosis}For every <strong>{dose.base} parts</strong>{' '}
                        of your current mix, try
                      </p>
                      {dose.steps.map(({ p, parts }) => (
                        <div className={s.tube} key={p.id}>
                          <i style={{ background: p.hex }} />
                          {p.name}
                          <strong>
                            {parts === 0.25 ? '¼' : parts === 0.5 ? '½' : parts}{' '}
                            {parts === 1 ? 'part' : 'parts'}
                          </strong>
                        </div>
                      ))}
                      <p>
                        Use equal-sized dabs. Try half the addition first, then
                        resample.
                      </p>
                      <div className={s.preview}>
                        <i style={{ background: sample }} />
                        <i style={{ background: result.hex }} />
                        <i style={{ background: target }} />
                      </div>
                      <div className={s.row}>
                        <span>Now</span>
                        <span>{repeat ? 'Last result' : 'Predicted'}</span>
                        <span>Target</span>
                      </div>
                      {sample && (
                        <p>
                          {repeat ? 'Recorded' : 'Estimated'} ·{' '}
                          {progress(target, sample, result.hex)}
                          {compare(target, result.hex).delta > 0.08
                            ? ' · Still a visible gap. Test a small pile first.'
                            : ''}
                        </p>
                      )}
                    </>
                  ) : (
                    <p>{instruction}</p>
                  )}
                  <div className={s.actions}>
                    <button
                      onClick={() => {
                        measuring.current = result?.steps.length
                          ? {
                              predicted: repeat?.predicted || result.hex,
                              steps: result.steps,
                            }
                          : null
                        setEdit('Resample mix')
                      }}
                    >
                      Resample mix →
                    </button>
                    <button
                      onClick={() => {
                        if (window.speechSynthesis) {
                          speechSynthesis.cancel()
                          speechSynthesis.speak(
                            new SpeechSynthesisUtterance(instruction),
                          )
                        } else alert('Speech unavailable in this browser.')
                      }}
                    >
                      Read aloud
                    </button>
                  </div>
                </>
              )}
            </section>
            <div className={s.studio}>
              <Link href={studio}>Living Palette ↗</Link>
              <span>
                {palette.name} · {palette.colors.length} tubes
              </span>
            </div>
            {savedId && phase === 'saving' && <p role="status">Saving dose…</p>}
            {saved && (
              <Link
                href={
                  studio + (studio.includes('?') ? '&' : '?') + 'tab=journal'
                }
              >
                Saved · Open mix journal →
              </Link>
            )}
            <details className={s.paints}>
              <summary>Your paints · {palette.colors.length} tubes</summary>
              <PaintPalette palette={palette} />
            </details>
          </div>
        </div>
        {samples.length > 1 && (
          <section>
            <div className={s.row}>
              <h2>Mix history</h2>
              <button
                onClick={() => {
                  setPending(null)
                  setSaved(null)
                  setSamples(samples.slice(0, -1))
                }}
              >
                Undo last
              </button>
            </div>
            {samples.map((hex, i) => (
              <div key={i} className={s.tube}>
                <i style={{ background: hex }} />#{i + 1} · {hex}
                <strong>
                  {(compare(target, hex).delta * 100).toFixed(1)} ΔE OK × 100
                </strong>
              </div>
            ))}
            <p>
              Lower numbers are closer to your target. History lasts until you
              leave this page.
            </p>
          </section>
        )}
        <footer>
          Estimates only. Camera settings, lighting and pigment strength affect
          the result. Compare dry swatches under the same light.
        </footer>
      </div>
      {edit && (
        <Sampler
          title={edit}
          confirmUnchanged
          value={(edit === 'Target' ? target : sample) || '#808080'}
          close={() => setEdit('')}
          save={(v) => {
            window.speechSynthesis?.cancel()
            setSaved(null)
            setPending(
              edit === 'Resample mix' && !example && sample && measuring.current
                ? {
                    id: generatePaletteId(),
                    target,
                    base: sample,
                    actual: v,
                    ...measuring.current,
                    note: '',
                  }
                : null,
            )
            if (edit === 'Target') {
              setTarget(v)
              setSamples(example ? [] : samples.slice(-1))
            } else setSamples(edit === 'Resample mix' ? [...samples, v] : [v])
            if (edit !== 'Resample mix') setExample(false)
            setEdit('')
          }}
        />
      )}
    </main>
  )
}
