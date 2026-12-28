import { create } from 'zustand'
import type { PersistStorage } from 'zustand/middleware'

type Row = { id: string }
type Choice = 'mine' | 'theirs'
export class EditConflict extends Error {}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// A missing record is an edit, too. Never replay an unchanged record over
// someone else's update or resurrect an unrelated deletion.
function resolve<T>(base: T, mine: T, theirs: T, choice?: Choice): T {
  if (same(base, mine) || same(mine, theirs)) return theirs
  if (same(base, theirs)) return mine
  if (!choice) throw new EditConflict()
  return choice === 'mine' ? mine : theirs
}

export function mergeRows<T extends Row>(
  base: T[],
  mine: T[],
  theirs: T[],
  choice?: Choice,
): T[] {
  const index = (rows: T[]) => new Map(rows.map((r) => [r.id, r]))
  const before = index(base),
    local = index(mine),
    remote = index(theirs)
  const result: T[] = []
  // Collections are newest first. Existing rows retain their position
  // behind additions from both tabs, including when only a note changed.
  const ids = new Set([...local.keys(), ...remote.keys()])
  const additions = [...ids].filter((id) => !before.has(id))
  for (const id of [...additions, ...before.keys()]) {
    const row = resolve(before.get(id), local.get(id), remote.get(id), choice)
    if (row) result.push(row)
  }
  return result
}

export function mergeNotes(
  base: Record<string, string>,
  mine: Record<string, string>,
  theirs: Record<string, string>,
  choice?: Choice,
) {
  const notes: Record<string, string> = {}
  for (const id of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    const text = resolve(base[id], mine[id], theirs[id], choice)
    if (text !== undefined) notes[id] = text
  }
  return notes
}

type Phase = 'ready' | 'saving' | 'failed' | 'conflict' | 'unavailable'
type Merge<T> = (base: T, mine: T, theirs: T, choice?: Choice) => T

// Keep the existing Zustand v0 envelope. The store is the editable draft;
// only a verified write advances the base used for the next three-way merge.
export function sharedRecords<T>(
  key: string,
  empty: T,
  valid: (state: T) => boolean,
  merge: Merge<T>,
) {
  const usePhase = create<Phase>(() => 'ready')
  let base = empty
  let draft = empty
  let applying = false
  let editing = false
  let writing = false
  let apply: (data: T) => void = () => {}
  function read(): T {
    const raw = localStorage.getItem(key)
    if (raw === null) return empty
    const value = JSON.parse(raw)
    if ((value.version ?? 0) !== 0 || !valid(value.state))
      throw new Error('Unrecognized saved data')
    return value.state
  }
  function publish(next: T) {
    base = next
    if (!same(draft, next)) {
      draft = next
      applying = true
      try {
        apply(next)
      } finally {
        applying = false
      }
    }
    usePhase.setState('ready')
  }
  function refresh() {
    if (editing || writing || !same(base, draft)) return
    try {
      publish(read())
    } catch {
      usePhase.setState('unavailable')
    }
  }
  async function commit(choice?: Choice) {
    if (writing) return
    writing = true
    usePhase.setState('saving')
    try {
      // Read inside the lock, including when two tabs save in the same tick.
      await navigator.locks.request(key, () => {
        const current = read()
        const next = merge(base, draft, current, choice)
        if (!same(current, next)) {
          const raw = JSON.stringify({ state: next, version: 0 })
          localStorage.setItem(key, raw)
          if (localStorage.getItem(key) !== raw)
            throw new Error('Write did not persist')
        }
        publish(next)
      })
    } catch (error) {
      usePhase.setState(error instanceof EditConflict ? 'conflict' : 'failed')
    } finally {
      writing = false
      if (usePhase.getState() === 'ready') {
        if (draft !== base && !same(draft, base)) void commit()
        else refresh()
      }
    }
  }
  const storage: PersistStorage<T> = {
    getItem() {
      if (typeof window === 'undefined') return null
      try {
        base = draft = read()
        return { state: base, version: 0 }
      } catch {
        usePhase.setState('unavailable')
        return null
      }
    },
    setItem(_, value) {
      if (applying || typeof window === 'undefined') return
      draft = value.state
      if (usePhase.getState() !== 'conflict') void commit()
    },
    removeItem() {
      localStorage.removeItem(key)
    },
  }
  function listen(update: (state: T) => void) {
    apply = update
    const changed = (e: StorageEvent) => {
      if (e.key === key || e.key === null) refresh()
    }
    const warn = (e: BeforeUnloadEvent) => {
      if (!same(base, draft)) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('storage', changed)
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    window.addEventListener('beforeunload', warn)
    refresh()
    return () => {
      window.removeEventListener('storage', changed)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
      window.removeEventListener('beforeunload', warn)
    }
  }
  function exportDraft() {
    const blob = new Blob(
      [JSON.stringify({ key, state: draft, version: 0 }, null, 2)],
      { type: 'application/json' },
    )
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = key + '-draft.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return {
    storage,
    listen,
    usePhase,
    exportDraft,
    commit,
    refresh,
    setEditing(active: boolean) {
      editing = active
      if (!active) refresh()
    },
  }
}
