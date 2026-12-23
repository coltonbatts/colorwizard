import type { ReactNode, RefObject } from 'react'
import { Segmented, type Option } from './ui'
import type { ViewportHandle } from './viewport'

interface Props<V extends string> {
  name: string
  /** What the tool does, on the empty screen */
  pitch: string
  about: string
  /** Something is open */
  open: boolean
  view: V
  views: ReadonlyArray<Option<V>>
  onView: (view: V) => void
  file?: string
  pickLabel?: string
  onPick: () => void
  sampleLabel: string
  onSample: () => void
  opening: string | null
  dropping: boolean
  failure: string | null
  onDismiss: () => void
  viewport: RefObject<ViewportHandle>
  /** Buttons at the right end of the toolbar */
  actions: ReactNode
  children: ReactNode
  inspector: ReactNode
  /** First status text; set `busy` to emphasize it */
  status: string
  busy: boolean
  facts?: ReactNode
}

/** The frame every tool shares: toolbar, picture, settings, status line. */
export function Shell<V extends string>(p: Props<V>) {
  const zoom = (factor: number) => () => p.viewport.current?.zoom(factor)
  return (
    <div className="app">
      <header className="toolbar">
        <h1>{p.name}</h1>
        <button className="btn" onClick={p.onPick} title="Open (Cmd O)">{p.open ? p.pickLabel ?? 'Open' : 'Open'}</button>
        {p.open && <Segmented label="View" value={p.view} options={p.views} onChange={p.onView} />}
        {p.open && p.file && <span className="file" title={p.file}>{p.file}</span>}
        <span className="gap" />
        {p.open && <>
          <button className="btn" onClick={zoom(0.8)} aria-label="Zoom out" title="Zoom out (-)">−</button>
          <button className="btn" onClick={zoom(1.25)} aria-label="Zoom in" title="Zoom in (+)">+</button>
          <button className="btn" onClick={() => p.viewport.current?.fit()} title="Fit (0)">Fit</button>
          {p.actions}
        </>}
      </header>
      <main className={p.dropping ? 'stage dropping' : 'stage'} aria-busy={p.busy}>
        {p.children}
        {!p.open && (
          <div className="welcome"><div>
            <h2>{p.opening ? `Opening ${p.opening}` : p.pitch}</h2>
            <p>{p.about} Drop a picture here, paste one, or open a file. Nothing leaves this computer.</p>
            <div className="row">
              <button className="btn solid" onClick={p.onPick}>{p.pickLabel ?? 'Open a picture'}</button>
              <button className="btn line" onClick={p.onSample}>{p.sampleLabel}</button>
            </div>
          </div></div>
        )}
        {p.failure && <div className="notice" role="alert"><span>{p.failure}</span><button className="btn" onClick={p.onDismiss}>Dismiss</button></div>}
      </main>
      <aside className="inspector" aria-label="Settings">{p.inspector}</aside>
      <footer className="status" role="status">
        <span className={p.busy ? 'busy' : undefined}>{p.status}</span>
        {p.facts}
        <span className="right">Works offline. Pictures stay on this computer.</span>
      </footer>
    </div>
  )
}

export function viewportKeys(viewport: RefObject<ViewportHandle>): Record<string, () => void> {
  return {
    '0': () => viewport.current?.fit(), '1': () => viewport.current?.actualSize(),
    '=': () => viewport.current?.zoom(1.25), '+': () => viewport.current?.zoom(1.25), '-': () => viewport.current?.zoom(0.8),
  }
}
