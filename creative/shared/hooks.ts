import { useCallback, useEffect, useRef, useState } from 'react'

export interface TaskState<I, O> {
  busy: boolean
  /** The latest finished result, with the input it was made from: it may be older than the current input */
  done: { input: I; output: O; ms: number } | null
  error: string | null
}

/**
 * Runs `run(input)` whenever the input changes, one call at a time and always ending on the newest
 * input: anything superseded while waiting is skipped, never queued. Results from before `source`
 * changed are dropped, so one picture's result can never appear under another.
 */
export function useLatestTask<I, O>(run: (input: I) => Promise<O>, input: I | null, source: unknown, delay = 60): TaskState<I, O> {
  // `settled` is the input that last finished or failed. Busy is worked out while drawing, so there
  // is no moment where a new input shows an old "up to date".
  const [state, setState] = useState<{ settled: I | null; done: TaskState<I, O>['done']; error: string | null }>({ settled: null, done: null, error: null })
  const wanted = useRef<{ input: I | null; source: unknown }>({ input, source })
  wanted.current = { input, source }
  const running = useRef(false)
  const runRef = useRef(run)
  runRef.current = run
  const alive = useRef(true)

  const pump = useCallback(async () => {
    if (running.current) return
    running.current = true
    let last: I | null = null
    while (alive.current && wanted.current.input !== null && wanted.current.input !== last) {
      const { input: now, source: from } = wanted.current
      last = now
      const t0 = performance.now()
      try {
        const output = await runRef.current(now!)
        if (alive.current && wanted.current.source === from) {
          setState({ settled: now, done: { input: now!, output, ms: performance.now() - t0 }, error: null })
        }
      } catch (e) {
        if (alive.current && wanted.current.source === from) {
          setState((s) => ({ ...s, settled: now, error: e instanceof Error ? e.message : String(e) }))
        }
      }
    }
    running.current = false
  }, [])

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])
  useEffect(() => { setState({ settled: null, done: null, error: null }) }, [source])
  useEffect(() => {
    if (input === null) return
    const timer = setTimeout(() => void pump(), delay)
    return () => clearTimeout(timer)
  }, [input, source, delay, pump])
  return { busy: input !== null && state.settled !== input, done: state.done, error: state.error }
}

/** Drop, paste and pick files. Returns props for the drop area and a function that opens the picker. */
export function useIntake(onFiles: (files: File[]) => void, multiple = false) {
  const [dropping, setDropping] = useState(false)
  const handler = useRef(onFiles)
  handler.current = onFiles
  const pick = useCallback(() => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.multiple = multiple
    input.style.display = 'none'
    input.dataset.role = 'picture-input'
    document.querySelectorAll('input[data-role=picture-input]').forEach((n) => n.remove())
    document.body.append(input)
    input.onchange = () => {
      if (input.files?.length) handler.current([...input.files])
      input.remove()
    }
    input.click()
  }, [multiple])
  useEffect(() => {
    let depth = 0
    const isFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files')
    const enter = (e: DragEvent) => { if (isFiles(e)) { depth++; setDropping(true) } }
    const leave = (e: DragEvent) => { if (isFiles(e) && --depth <= 0) { depth = 0; setDropping(false) } }
    const over = (e: DragEvent) => { if (isFiles(e)) e.preventDefault() }
    const drop = (e: DragEvent) => {
      if (!isFiles(e)) return
      e.preventDefault()
      depth = 0
      setDropping(false)
      const files = [...e.dataTransfer!.files]
      if (files.length) handler.current(multiple ? files : files.slice(0, 1))
    }
    const paste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'))
      if (files.length) {
        e.preventDefault()
        handler.current(multiple ? files : files.slice(0, 1))
      }
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
      window.removeEventListener('paste', paste)
    }
  }, [multiple])
  return { dropping, pick }
}

/** Single-key shortcuts, ignored while typing in a field. Keys are matched as `event.key`, or `mod+key`. */
export function useShortcuts(map: Record<string, () => void>) {
  const latest = useRef(map)
  latest.current = map
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      const typing = el.matches('input:not([type=range]):not([type=checkbox]), select, textarea')
      const mod = e.metaKey || e.ctrlKey
      if (e.altKey || (typing && !mod)) return
      const action = latest.current[(mod ? 'mod+' : '') + e.key.toLowerCase()]
      if (action) {
        e.preventDefault()
        action()
      }
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])
}
