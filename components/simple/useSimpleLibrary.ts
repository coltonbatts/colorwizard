'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  changeLibrary,
  collectionNameProblem,
  createCollection,
  deleteCollection,
  emptyLibrary,
  findByHex,
  LIBRARY_KEY,
  loadLibrary,
  removeColor,
  saveColor,
  setMembership,
  setNote,
  type ColorLibrary,
  type SaveInput,
  type SavedColor,
} from '@/lib/colorLibrary'
import { mergeLibraries } from '@/lib/libraryBackup'
import { newId } from '@/lib/newId'
import type { PickedColor, SamplePoint } from './SimpleCanvas'
import type { ThreadSavePayload } from './ThreadStudio'

const LIBRARY_LOAD_ERROR =
  'Saved colors couldn’t be read. Saving is unavailable; existing data has been kept. Try allowing browser storage and reload.'
const LIBRARY_SAVE_ERROR =
  'Couldn’t save changes on this device. Browser storage may be full or blocked. Your recipe is still here; try saving again.'
const PULL_SAVE_ERROR = 'Couldn’t save the pull on this device. Try again.'
const COLLECTION_SAVE_ERROR = 'Couldn’t save the collection on this device. Try again.'

export function findUpdatedSavedColor(
  current: SavedColor | null,
  next: ColorLibrary,
): SavedColor | null {
  return current ? next.colors.find((entry) => entry.id === current.id) ?? null : current
}

export function saveThreadsIntoLibrary(
  library: ColorLibrary,
  threadsToSave: ThreadSavePayload[],
  options: {
    now: number
    createId: () => string
    collectionId?: string | null
    pictureName?: string
  },
): { library: ColorLibrary; count: number } {
  let working = library
  let count = 0
  for (const thread of threadsToSave) {
    const saved = saveColor(working, {
      id: options.createId(),
      hex: thread.hex.toUpperCase(),
      name: thread.name,
      now: options.now,
      pictureName: options.pictureName,
      thread,
    })
    working = options.collectionId
      ? setMembership(saved.library, saved.color.id, options.collectionId, true, options.now)
      : saved.library
    count++
  }
  return { library: working, count }
}

export function buildThreadMapPullLibrary(
  library: ColorLibrary,
  threadsToSave: ThreadSavePayload[],
  requestedName: string,
  options: {
    now: number
    createId: () => string
    pictureName?: string
  },
): { library: ColorLibrary; collectionId: string | null; collectionName: string } | null {
  if (threadsToSave.length === 0) return null
  const made = createCollection(library, {
    id: options.createId(),
    name: requestedName,
    now: options.now,
  })
  const collectionId = made.collection?.id ?? null
  const { library: working } = saveThreadsIntoLibrary(made.library, threadsToSave, {
    now: options.now,
    createId: options.createId,
    collectionId,
    pictureName: options.pictureName,
  })
  return {
    library: working,
    collectionId,
    collectionName: made.collection?.name ?? 'All',
  }
}

export interface UseSimpleLibraryOptions {
  /** The color as sampled, which Paint saves. */
  color: PickedColor | null
  /** The color Thread matched: `color`, with any correction applied. */
  threadColor: PickedColor | null
  point: SamplePoint | null
  pictureName: string | undefined
}

export function useSimpleLibrary({ color, threadColor, point, pictureName }: UseSimpleLibraryOptions) {
  const [library, setLibrary] = useState<ColorLibrary>(emptyLibrary)
  const [savedColor, setSavedColor] = useState<SavedColor | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedReadable, setSavedReadable] = useState(false)
  const [collectionFilter, setCollectionFilter] = useState<string | null>(null)

  useEffect(() => {
    try {
      setLibrary(loadLibrary(window.localStorage))
      setSavedReadable(true)
    } catch {
      setSaveError(LIBRARY_LOAD_ERROR)
    }
  }, [])

  const accept = useCallback((next: ColorLibrary) => {
    setLibrary(next)
    setSavedColor((current) => findUpdatedSavedColor(current, next))
    setCollectionFilter((current) => next.collections.some((entry) => entry.id === current) ? current : null)
  }, [])

  // Another tab saved. Cleared storage doesn't take away what is on screen; the next change saves it again.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== LIBRARY_KEY || event.newValue === null) return
      try {
        accept(loadLibrary(window.localStorage))
        setSavedReadable(true)
        setSaveError((current) => current === LIBRARY_LOAD_ERROR ? null : current)
      } catch {
        setSaveError(LIBRARY_LOAD_ERROR)
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [accept])

  /** Saves a change to what is stored now. Returns the new library, or null when it wasn't saved. */
  const updateLibrary = useCallback((change: (current: ColorLibrary) => ColorLibrary): ColorLibrary | null => {
    if (!savedReadable) return null
    // Reaching for localStorage can itself throw, so it happens inside changeLibrary's guards.
    const storage = {
      getItem: (key: string) => window.localStorage.getItem(key),
      setItem: (key: string, value: string) => window.localStorage.setItem(key, value),
    }
    const result = changeLibrary(storage, library, change)
    if (result.status !== 'saved') {
      setSaveError(result.status === 'failed' ? LIBRARY_SAVE_ERROR : LIBRARY_LOAD_ERROR)
      return null
    }
    accept(result.library)
    setSaveError(null)
    return result.library
  }, [accept, library, savedReadable])

  const saveCurrent = useCallback((result: Pick<SaveInput, 'name' | 'paint' | 'thread'>) => {
    const picked = result.thread ? threadColor : color
    if (!picked) return null
    let updated = false
    const next = updateLibrary((current) => {
      const saved = saveColor(current, {
        id: newId(),
        hex: picked.hex,
        now: Date.now(),
        pictureName: point ? pictureName : undefined,
        ...result,
      })
      updated = saved.updated
      return saved.library
    })
    if (!next) return null
    setSavedColor(findByHex(next, picked.hex) ?? null)
    return updated ? ('updated' as const) : ('created' as const)
  }, [color, pictureName, point, threadColor, updateLibrary])

  const saveThreadDirect = useCallback((
    thread: ThreadSavePayload,
    options?: { sampleHex?: string; colorName?: string; collectionId?: string | null },
  ) => {
    const hex = (options?.sampleHex ?? thread.hex).toUpperCase()
    const now = Date.now()
    let updated = false
    const next = updateLibrary((current) => {
      const saved = saveColor(current, {
        id: newId(),
        hex,
        name: options?.colorName || thread.name,
        now,
        pictureName: point && options?.sampleHex ? pictureName : undefined,
        thread,
      })
      updated = saved.updated
      return options?.collectionId
        ? setMembership(saved.library, saved.color.id, options.collectionId, true, now)
        : saved.library
    })
    if (!next) return null
    if (threadColor?.hex === hex) setSavedColor(findByHex(next, hex) ?? null)
    return updated ? ('updated' as const) : ('created' as const)
  }, [pictureName, point, threadColor?.hex, updateLibrary])

  const saveThreadsBatch = useCallback((
    threadsToSave: ThreadSavePayload[],
    options?: { collectionId?: string | null },
  ) => {
    if (threadsToSave.length === 0) return 0
    const saved = updateLibrary((current) => saveThreadsIntoLibrary(current, threadsToSave, {
      now: Date.now(),
      createId: newId,
      collectionId: options?.collectionId,
    }).library)
    return saved ? threadsToSave.length : 0
  }, [updateLibrary])

  const saveThreadMapPull = useCallback((threadsToSave: ThreadSavePayload[], requestedName: string) => {
    let built: ReturnType<typeof buildThreadMapPullLibrary> = null
    const saved = threadsToSave.length > 0 && updateLibrary((current) => {
      built = buildThreadMapPullLibrary(current, threadsToSave, requestedName, {
        now: Date.now(),
        createId: newId,
        pictureName,
      })
      return built?.library ?? current
    })
    const pull = built as ReturnType<typeof buildThreadMapPullLibrary>
    if (!saved || !pull) return null
    if (pull.collectionId) setCollectionFilter(pull.collectionId)
    return pull.collectionName
  }, [pictureName, updateLibrary])

  /** Returns the new collection's id, or why it wasn't made. With a color, puts it in the collection too. */
  const addCollection = useCallback((name: string, failure: string, colorId?: string) => {
    const id = newId()
    const now = Date.now()
    let problem = collectionNameProblem(library, name)
    if (problem) return problem
    const saved = updateLibrary((current) => {
      // Another tab may have just taken the name.
      problem = collectionNameProblem(current, name)
      const made = createCollection(current, { id, name, now }).library
      return colorId ? setMembership(made, colorId, id, true, now) : made
    })
    return problem ?? (saved ? { id } : failure)
  }, [library, updateLibrary])

  const createNamedCollection = useCallback((name: string) => addCollection(name, PULL_SAVE_ERROR), [addCollection])

  const createAndAssignCollection = useCallback((colorId: string, name: string) => {
    const made = addCollection(name, COLLECTION_SAVE_ERROR, colorId)
    return typeof made === 'string' ? made : null
  }, [addCollection])

  const toggleCollection = useCallback((colorId: string, collectionId: string, member: boolean) =>
    updateLibrary((current) => setMembership(current, colorId, collectionId, member, Date.now())) !== null,
  [updateLibrary])

  const handleNote = useCallback((id: string, note: string) =>
    updateLibrary((current) => setNote(current, id, note, Date.now())) !== null,
  [updateLibrary])

  const handleRemoveColor = useCallback((entry: SavedColor) => {
    updateLibrary((current) => removeColor(current, entry.id))
  }, [updateLibrary])

  const handleDeleteCollection = useCallback((collectionId: string) => {
    if (updateLibrary((current) => deleteCollection(current, collectionId))) setCollectionFilter(null)
  }, [updateLibrary])

  /** Merges a backup's colors into what is saved now. */
  const importBackup = useCallback((file: ColorLibrary) => {
    if (!updateLibrary((current) => mergeLibraries(current, file, newId).library)) return false
    setCollectionFilter(null)
    return true
  }, [updateLibrary])

  const findExistingByHex = useCallback((hex: string) => findByHex(library, hex) ?? null, [library])

  return {
    library,
    savedColor,
    setSavedColor,
    saveError,
    savedReadable,
    collectionFilter,
    setCollectionFilter,
    saveCurrent,
    saveThreadDirect,
    saveThreadsBatch,
    saveThreadMapPull,
    createNamedCollection,
    toggleCollection,
    createAndAssignCollection,
    handleNote,
    handleRemoveColor,
    handleDeleteCollection,
    importBackup,
    findExistingByHex,
  }
}
