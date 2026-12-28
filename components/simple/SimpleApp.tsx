'use client'

/**
 * ColorWizard, the simplest version of itself.
 * Two equal tools over one picture and one library. Paint: click a color for its recipe, or press P
 * to plan the whole picture. Thread: click a color for its DMC match, or map the whole picture.
 * The welcome asks which one; after that each tool shows only its own work.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { flushSync } from 'react-dom'
import { importInOrder } from '@/lib/libraryBackup'
import { averageColorAt, DEMO_PICTURE, firstSamplePixel } from '@/lib/demoPicture'
import WelcomeDoors, { type Incoming } from './WelcomeDoors'
import WelcomeWizard from './WelcomeWizard'
import { hexToRgb, rgbToHex } from '@/lib/color/conversions'
import { computeImageValueContextFromCanvas } from '@/lib/dmc/studio'
import { brushRadius, DEFAULT_BRUSH, loadBrush, storeBrush, type ThreadBrush } from '@/lib/dmc/piece/brush'
import { blackProblem, clearBlack, clearFabric, correctColor, correctLightnessRange, fabricProblem, setCorrectionOn, tapBlack, tapFabric } from '@/lib/dmc/piece/correction'
import { isLastChoice, isUnchangedCopy, recordChoice, type RecordedChoice } from '@/lib/dmc/piece/piece'
import { matchedColor, spotOnPicture, type PictureSample } from '@/lib/dmc/piece/sample'
import { canvasPictureKey, type CanvasFace } from '@/lib/paint/canvasSetup'
import type { SavedColor } from '@/lib/colorLibrary'
import { createSourceBuffer, decodeImage, decodeImageFile, isMemoryConstrained } from '@/lib/imagePipeline'
import { newId } from '@/lib/newId'
import { resolvePalettePigments } from '@/lib/paint/palettePigments'
import { BUDGETS, type Budget } from '@/lib/paint/plan/planFit'
import { formatThreadShare } from '@/lib/dmc/map/mapFit'
import ColorEntry from './ColorEntry'
import type { Arrival } from './ColorReadout'
import { usePaintPalette } from './PaintPalette'
import HoldButton from './HoldButton'
import LibraryTools from './LibraryTools'
import { useProcessDisplay, useProcessStages } from './useProcess'
import SavedStrip from './SavedStrip'
import { pileAt, renderRepaint } from './planRender'
import type { VellumMode } from './threadMapCanvas'
import { usePicturePlan } from './usePlan'
import type { PourOrigin } from './pour'
import type { PickedColor, SamplePoint } from './SimpleCanvas'
import type { MatchToolsProps, PieceMatchBindings, PieceTap } from './PieceParts'
import type { StudioTab } from './ThreadStudio'
import { usePiece } from './usePiece'
import { useSimpleLibrary } from './useSimpleLibrary'
import { useCanvasSetupState } from './useCanvasSetupState'
import { useThreadStudioState, type AppSection } from './useThreadStudioState'
import styles from './simple.module.css'
import threadStyles from './threadStudio.module.css'

export type { AppSection }

// Views that are not on the first screen load on first use, so the welcome paints sooner.
// `loadCanvas` and `loadReadout` are also warmed up once the page is idle (see SimpleApp).
const loadCanvas = () => import('./SimpleCanvas')
const loadReadout = () => import('./ColorReadout')
const SimpleCanvas = dynamic(loadCanvas)
const ColorReadout = dynamic(loadReadout)
const PlanPanel = dynamic(() => import('./PlanPanel'))
const ProcessPanel = dynamic(() => import('./ProcessPanel'))
const CanvasSetupPanel = dynamic(() => import('./CanvasSetupPanel'))
const ThreadStudio = dynamic(() => import('./ThreadStudio'))
const ThreadView = dynamic(() => import('./ThreadView'))
const MatchTools = dynamic(() => import('./PieceParts').then((parts) => parts.MatchTools))
const PieceNotice = dynamic(() => import('./PieceParts').then((parts) => parts.PieceNotice))
const PieceStrip = dynamic(() => import('./PieceParts').then((parts) => parts.PieceStrip))
// Shown only once `loadPieceList` has worked, because a failed download while drawing takes the whole app down.
const loadPieceList = () => import('./PieceList')
const PieceListPanel = dynamic(() => loadPieceList().then((list) => list.PieceListPanel))
const ContinuePiece = dynamic(() => loadPieceList().then((list) => list.ContinuePiece))

const BUDGET_KEY = 'colorwizard-simple-plan-budget'
const DEFAULT_BUDGET: Budget = 8
// Keep detail for zooming in: 4096 holds a whole 12 MP phone photo. iOS canvas memory is tighter, so it gets less.
const MAX_DIMENSION = 4096
const MAX_DIMENSION_CONSTRAINED = 3072

/** Runs `task` once the page is idle; returns a way to call it off. */
function whenIdle(task: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(task, { timeout: 3000 })
    return () => window.cancelIdleCallback(id)
  }
  const id = window.setTimeout(task, 500)
  return () => window.clearTimeout(id)
}

function loadBudget(): Budget {
  try {
    const stored = Number(window.localStorage.getItem(BUDGET_KEY))
    return (BUDGETS as readonly number[]).includes(stored) ? (stored as Budget) : DEFAULT_BUDGET
  } catch {
    return DEFAULT_BUDGET
  }
}

function storeBudget(budget: Budget) {
  try {
    window.localStorage.setItem(BUDGET_KEY, String(budget))
  } catch {
    /* the budget is a convenience; a blocked store should not break planning */
  }
}

// Reaching for localStorage can itself throw, so it happens inside the brush helpers' guards.
const brushStorage = {
  getItem: (key: string) => window.localStorage.getItem(key),
  setItem: (key: string, value: string) => window.localStorage.setItem(key, value),
}

/** The day and time, the way the reader writes them. */
const changedText = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function colorFromHex(hex: string): PickedColor | null {
  const rgb = hexToRgb(hex)
  return rgb ? { hex: hex.toUpperCase(), rgb } : null
}

export interface SimpleAppProps {
  /** Opens directly in Paint or Thread, skipping the welcome (used by `/thread`). */
  initialSection?: AppSection
}

export default function SimpleApp({ initialSection }: SimpleAppProps = {}) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [originalSource, setOriginalSource] = useState<HTMLCanvasElement | null>(null)
  const [pictureId, setPictureId] = useState(0)
  const [pictureName, setPictureName] = useState<string | undefined>()
  // `on` is the canvas that was clicked: Paint may show a crop of the picture.
  const [point, setPoint] = useState<(SamplePoint & { on: HTMLCanvasElement }) | null>(null)
  const [color, setColor] = useState<PickedColor | null>(null)
  const [arrival, setArrival] = useState<Arrival | null>(null)
  const [valueView, setValueView] = useState(false)
  const [planMode, setPlanMode] = useState(false)
  const [processMode, setProcessMode] = useState(false)
  const [processPosition, setProcessPosition] = useState(0)
  const [budget, setBudget] = useState<Budget>(DEFAULT_BUDGET)
  const [selectedPile, setSelectedPile] = useState<number | null>(null)
  const [markMisses, setMarkMisses] = useState(true)
  const [peek, setPeek] = useState(false)
  const [squint, setSquint] = useState(false)
  const [brush, setBrush] = useState<ThreadBrush>(DEFAULT_BRUSH)
  // The correction tap the next click on the picture answers, and why the last one was refused.
  const [pieceTap, setPieceTap] = useState<PieceTap>(null)
  const [tapProblem, setTapProblem] = useState<string | null>(null)
  const [compareSplit, setCompareSplit] = useState<number | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [opening, setOpening] = useState(false)
  const [entryOpen, setEntryOpen] = useState(false)
  const openRequestRef = useRef(0)
  // The welcome shows until a tool is chosen.
  const [home, setHome] = useState(!initialSection)
  // A picture or color that arrived on the welcome before a tool was chosen.
  const [incoming, setIncoming] = useState<Incoming | null>(null)
  // The tool the file chooser was opened from; null when it was opened from anywhere else.
  const chooserSectionRef = useRef<AppSection | null>(null)

  const palette = usePaintPalette()
  const pigments = useMemo(() => resolvePalettePigments(palette.colors), [palette])

  const {
    piece, saveState: pieceSaveState, canUndo: canUndoPiece, undo: undoPiece, otherPieces, openFor: openPiece, update: updatePiece, continueFrom,
    allPieces, savedPieces, importPieces, takeBackImport,
  } = usePiece()
  const [lastChoice, setLastChoice] = useState<RecordedChoice | null>(null)
  // The list of the piece's threads, in place of Match, and the thread whose spots are on the picture.
  const [pieceListOpen, setPieceListOpen] = useState(false)
  const [pieceListReady, setPieceListReady] = useState(false)
  const [pieceListFailed, setPieceListFailed] = useState(false)
  /** The latest "See all", so one still loading doesn't open over what she did next. */
  const pieceListRequestRef = useRef(0)
  const [shownSpots, setShownSpots] = useState<string | null>(null)
  const seeAllRef = useRef<HTMLButtonElement | null>(null)
  const continueRef = useRef<HTMLElement>(null)
  // The strip can take a moment to load, so whoever wants its button focused says so before it is there.
  const focusSeeAllRef = useRef(false)
  const setSeeAll = useCallback((button: HTMLButtonElement | null) => {
    seeAllRef.current = button
    if (!button || !focusSeeAllRef.current) return
    focusSeeAllRef.current = false
    button.focus()
  }, [])
  const threadPanelRef = useRef<HTMLElement>(null)
  const spots = useMemo(() => piece?.threads.find((entry) => entry.number === shownSpots)?.spots, [piece, shownSpots])
  const correction = piece?.correctionOn ? piece.correction : null
  const sample = useMemo<PictureSample | null>(() => color && { color, point }, [color, point])
  const threadColor = useMemo(() => sample && matchedColor(sample, correction), [correction, sample])

  const lib = useSimpleLibrary({ color, threadColor, point, pictureName })
  const canvasSetup = useCanvasSetupState({ originalSource, palette })
  const thread = useThreadStudioState({
    initialSection,
    originalSource,
    planMode,
    processMode,
    setupOpen: canvasSetup.setupOpen,
    peek,
    onSaveMapPull: lib.saveThreadMapPull,
  })

  const paintingCrop = canvasSetup.crop
  const pieceSpot = useMemo(
    () => sample && originalSource && spotOnPicture(sample, originalSource, paintingCrop),
    [originalSource, paintingCrop, sample],
  )

  const atWelcome = home && !originalSource && !color

  const source = thread.isThreadSection ? originalSource : canvasSetup.paintingSource

  useEffect(() => setBudget(loadBudget()), [])
  useEffect(() => setBrush(loadBrush(brushStorage)), [])

  const changeBrush = useCallback((next: ThreadBrush) => {
    setBrush(next)
    storeBrush(brushStorage, next)
  }, [])

  // Fetch the canvas and the color readout once the page has loaded and is idle, so the
  // first picture and the first click do not wait on a download, and the welcome image
  // does not share the network with them.
  useEffect(() => {
    let cancel: (() => void) | undefined
    const schedule = () => { cancel = whenIdle(() => { void loadCanvas(); void loadReadout() }) }
    if (document.readyState === 'complete') schedule()
    else window.addEventListener('load', schedule, { once: true })
    return () => {
      window.removeEventListener('load', schedule)
      cancel?.()
    }
  }, [])

  // The list next, once there is a picture to use it on. If that fails, the next sample or "See all" tries again.
  useEffect(() => {
    if (pieceListReady || !originalSource || !thread.isThreadSection) return
    return whenIdle(() => { loadPieceList().then(() => setPieceListReady(true), () => {}) })
  }, [originalSource, pieceListReady, sample, thread.isThreadSection])

  const imageValue = useMemo(() => computeImageValueContextFromCanvas(source), [source])
  const threadImageValue = useMemo(
    () => imageValue && { ...imageValue, oklabLRange: correctLightnessRange(imageValue.oklabLRange, correction) },
    [correction, imageValue],
  )
  const planState = usePicturePlan(canvasSetup.paintingSource, planMode, budget, pigments)
  const plan = planState.result

  // A new plan (another budget, palette or picture) starts with every pile showing.
  useEffect(() => setSelectedPile(null), [plan])

  const changeBudget = useCallback((next: Budget) => {
    setBudget(next)
    storeBudget(next)
  }, [])

  const processStages = useProcessStages(canvasSetup.paintingSource, processMode)
  const processDisplay = useProcessDisplay(processStages, processPosition)

  // The repaint the stage shows in Plan view; the original while the peek button is held.
  const planDisplay = useMemo(() => {
    if (!planMode || peek || !plan) return null
    const canvas = document.createElement('canvas')
    canvas.width = plan.width
    canvas.height = plan.height
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const image = ctx.createImageData(plan.width, plan.height)
    image.data.set(renderRepaint(plan, { selected: selectedPile, markMisses }))
    ctx.putImageData(image, 0, 0)
    return canvas
  }, [planMode, peek, plan, selectedPile, markMisses])

  const renderDisplay = !planMode && !processMode && thread.isThreadMapActive ? thread.threadMapRenderer : null
  const display = planMode
    ? planDisplay
    : processMode && !peek
      ? processDisplay
      : thread.isThreadMapActive
        ? thread.threadMapFallbackDisplay
        : null

  const {
    restoreForPicture,
    closeSetup,
    setMarkTool,
    setupOpen,
    markTool,
    canvasDraft,
    crop,
    placeMarkAt,
  } = canvasSetup
  const { setSavedColor } = lib
  const {
    resetForNewPicture,
    undoThreadMap,
    redoThreadMap,
    stepSelectedSlot,
    setSelectedThreadSlot,
    selectSlotAtPoint,
    setThreadTab,
    setSection,
  } = thread

  const armTap = useCallback((next: PieceTap) => {
    setPieceTap(next)
    setTapProblem(null)
  }, [])

  const closePieceList = useCallback(() => {
    ++pieceListRequestRef.current
    setPieceListFailed(false)
    setPieceListOpen(false)
    setShownSpots(null)
  }, [])

  const openPieceList = async () => {
    armTap(null)
    const request = ++pieceListRequestRef.current
    const loaded = await loadPieceList().then(() => true, () => false)
    if (loaded) setPieceListReady(true)
    if (request !== pieceListRequestRef.current) return
    setPieceListFailed(!loaded)
    setPieceListOpen(loaded)
  }

  // The taps and the list belong to Match, so choosing a tab, a tool or another picture drops them.
  // Done where the choice is made: a tab still loading its code never commits, so an effect could miss it.
  const leaveMatch = useCallback(() => {
    armTap(null)
    closePieceList()
  }, [armTap, closePieceList])

  const changeThreadTab = useCallback((next: StudioTab) => {
    leaveMatch()
    setThreadTab(next)
  }, [leaveMatch, setThreadTab])

  // The phone's tabs share one scroller, so each would otherwise open where the last one was left.
  const threadScrollRef = useRef<HTMLDivElement>(null)
  useEffect(() => { threadScrollRef.current?.scrollTo(0, 0) }, [thread.threadTab])

  const enterSection = useCallback((next: AppSection) => {
    leaveMatch()
    setHome(false)
    setIncoming(null)
    setSection(next)
  }, [leaveMatch, setSection])

  /** Opens a picture; resolves to its pixel buffer, or null if it failed or a newer choice won. */
  const openPicture = useCallback(async (
    decode: () => Promise<HTMLImageElement>,
    name: string,
    key?: () => Promise<string | null>,
    section?: AppSection,
  ): Promise<HTMLCanvasElement | null> => {
    const request = ++openRequestRef.current
    setOpening(true)
    setError(null)
    try {
      const [image, pictureKey] = await Promise.all([decode(), key?.() ?? null])
      const buffer = await createSourceBuffer(image, isMemoryConstrained() ? MAX_DIMENSION_CONSTRAINED : MAX_DIMENSION)
      if (request !== openRequestRef.current) return null
      // A label or note still being typed is saved when its field loses the focus, which must be while its piece or color is open.
      const typing = document.activeElement
      if (typing instanceof HTMLInputElement || typing instanceof HTMLTextAreaElement) typing.blur()
      if (section) enterSection(section)
      setOriginalSource(buffer)
      restoreForPicture(pictureKey)
      openPiece(pictureKey, name)
      leaveMatch()
      setPictureId((id) => id + 1)
      setPictureName(name)
      setPoint(null)
      setColor(null)
      setSavedColor(null)
      setValueView(false)
      setPlanMode(false)
      setProcessMode(false)
      setProcessPosition(0)
      setSelectedPile(null)
      setCompareSplit(null)
      resetForNewPicture()
      return buffer
    } catch {
      if (request === openRequestRef.current) setError('Couldn’t open that picture. Try a JPEG or PNG.')
      return null
    } finally {
      if (request === openRequestRef.current) setOpening(false)
    }
  }, [enterSection, leaveMatch, openPiece, resetForNewPicture, restoreForPicture, setSavedColor])

  /** `section` is the tool the file was opened for; without one, the welcome asks and an open tool keeps it. */
  const openFile = useCallback(async (file: File | null | undefined, section?: AppSection | null) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      ++openRequestRef.current
      setOpening(false)
      setError('That file isn’t a picture.')
      return
    }
    if (atWelcome && !section) {
      // The newest choice wins: stop waiting for a picture that is still opening.
      ++openRequestRef.current
      setOpening(false)
      setError(null)
      setIncoming({ kind: 'picture', file })
      return
    }
    await openPicture(() => decodeImageFile(file), file.name, () => canvasPictureKey(file), section ?? undefined)
  }, [atWelcome, openPicture])

  const restoredKey = useRef('')
  useEffect(() => {
    const query = new URLSearchParams(location.search)
    const key = query.get('artwork')
    if (!key || !/^[a-f0-9]{64}$/.test(key) || restoredKey.current === key) return
    restoredKey.current = key
    void openPicture(async () => {
      const { original } = await import('@/lib/archiveImages')
      const src = await original(key)
      if (!src) throw Error('Missing restored picture')
      return decodeImageFile(await (await fetch(src)).blob())
    }, 'Restored artwork', async () => key, query.get('tool') === 'paint' ? 'paint' : 'thread')
  }, [openPicture])

  // The demo opens a real picture with a first sample already taken, as if it had been clicked.
  const openDemo = async (section: AppSection) => {
    const buffer = await openPicture(() => decodeImage(DEMO_PICTURE.src), DEMO_PICTURE.name, async () => DEMO_PICTURE.src, section)
    const ctx = buffer?.getContext('2d', { willReadFrequently: true })
    if (!buffer || !ctx) return
    const { x, y } = firstSamplePixel(buffer.width, buffer.height)
    const radius = DEMO_PICTURE.sampleRadius
    const left = Math.max(0, x - radius), top = Math.max(0, y - radius)
    const area = ctx.getImageData(left, top, Math.min(buffer.width - left, 2 * radius + 1), Math.min(buffer.height - top, 2 * radius + 1))
    const rgb = averageColorAt(area.data, area.width, area.height, x - left, y - top, radius)
    setPoint({ x, y, radius, on: buffer })
    arrive(undefined)
    setColor({ rgb, hex: rgbToHex(rgb.r, rgb.g, rgb.b).toUpperCase() })
    setThreadTab('match')
  }

  const choosePictureFor = useCallback((section: AppSection | null) => {
    chooserSectionRef.current = section
    fileInputRef.current?.click()
  }, [])
  const choosePicture = useCallback(() => choosePictureFor(null), [choosePictureFor])

  const arrive = useCallback((origin: PourOrigin | undefined) => {
    setArrival(origin ? (current) => ({ id: (current?.id ?? 0) + 1, origin }) : null)
  }, [])

  const lockCanvas = (face: CanvasFace) => {
    canvasSetup.lockCanvasFace(face)
    setPoint(null)
    setColor(null)
    setSelectedPile(null)
    setCompareSplit(null)
  }

  const toggleCanvasSetup = () => {
    canvasSetup.setSetupOpen(!canvasSetup.setupOpen)
    canvasSetup.setMarkTool(null)
    setPeek(false)
    setPlanMode(false)
    setProcessMode(false)
    setValueView(false)
    setEntryOpen(false)
  }

  const showCanvasPlan = () => {
    canvasSetup.closeSetup()
    setProcessMode(false)
    setPeek(false)
    setPlanMode(true)
  }

  const handleSample = useCallback((nextPoint: SamplePoint, picked: PickedColor, origin?: PourOrigin) => {
    if (setupOpen && markTool && canvasDraft && originalSource && crop && source) {
      if (!origin) return
      placeMarkAt(nextPoint, source)
      return
    }

    // The process view shows a calculated stage, not the picture: there is no color to read on it.
    if (processMode) return
    if (planMode) {
      // In the Plan view a click picks the pile that paints that spot; a deliberate click on the same pile lets go.
      if (!plan || !source) return
      const pile = pileAt(plan, nextPoint.x, nextPoint.y, source.width, source.height)
      setSelectedPile((current) => (origin && current === pile ? null : pile))
      return
    }
    if (thread.isThreadMapActive) {
      // In Thread Map a click isolates that DMC thread on the canvas; clicking it again shows all threads.
      if (!thread.threadMap || !source) return
      selectSlotAtPoint(nextPoint.x, nextPoint.y, source.width, source.height, Boolean(origin))
      return
    }
    if (pieceTap) {
      // Only a deliberate click, or lifting the finger after aiming, answers the tap. It isn't a sample.
      if (!origin || !piece) return
      const fabric = piece.correction?.fabric
      const problem = pieceTap === 'fabric' ? fabricProblem(picked.hex) : fabric ? blackProblem(picked.hex, fabric) : null
      setTapProblem(problem)
      // A refused tap keeps waiting for a better spot.
      if (problem) return
      const mark = pieceTap === 'fabric' ? tapFabric : tapBlack
      updatePiece((current) => mark(current, picked.hex, Date.now()))
      setPieceTap(null)
      return
    }
    if (!source) return
    closePieceList()
    setSavedColor(null)
    setPoint({ ...nextPoint, on: source })
    setColor(picked)
    setThreadTab('match')
    // The answer is at the top of the phone card.
    threadScrollRef.current?.scrollTo(0, 0)
    arrive(origin)
  }, [
    arrive,
    canvasDraft,
    closePieceList,
    crop,
    markTool,
    originalSource,
    piece,
    pieceTap,
    placeMarkAt,
    plan,
    planMode,
    processMode,
    selectSlotAtPoint,
    setSavedColor,
    setThreadTab,
    setupOpen,
    source,
    thread.isThreadMapActive,
    thread.threadMap,
    updatePiece,
  ])

  const openColor = useCallback((hex: string, origin?: PourOrigin) => {
    const picked = colorFromHex(hex)
    if (!picked) return
    setSavedColor(null)
    setPoint(null)
    setColor(picked)
    arrive(origin)
  }, [arrive, setSavedColor])

  const openTyped = useCallback((hex: string) => {
    setEntryOpen(false)
    setPlanMode(false)
    setProcessMode(false)
    openColor(hex)
  }, [openColor])

  const changeSection = (next: AppSection) => {
    enterSection(next)
    canvasSetup.closeSetup()
    if (next === 'thread') {
      setPeek(false)
      setPlanMode(false)
      setProcessMode(false)
      setEntryOpen(false)
    }
  }

  const placeIncoming = (section: AppSection) => {
    if (!incoming) return
    setIncoming(null)
    if (incoming.kind === 'picture') {
      void openFile(incoming.file, section)
      return
    }
    enterSection(section)
    openColor(incoming.hex)
    setThreadTab('match')
  }

  // The same color in the other tool. The picture and the sample stay as they are.
  const matchInThread = () => {
    changeSection('thread')
    setThreadTab('match')
  }

  const handleOpenSaved = (entry: SavedColor, origin?: PourOrigin) => {
    openColor(entry.hex, origin)
    lib.setSavedColor(entry)
    setPlanMode(false)
    setProcessMode(false)
    changeThreadTab('match')
  }

  const libraryTools = (
    <LibraryTools
      library={lib.library}
      libraryReadable={lib.savedReadable}
      pieces={allPieces}
      savedPieces={savedPieces}
      onImport={(fileColors, filePieces) => importInOrder(
        () => !filePieces || importPieces(filePieces),
        () => !fileColors || lib.importBackup(fileColors),
        () => !filePieces || takeBackImport(),
      )}
    />
  )

  const savedList = lib.library.colors.length > 0 && (
    <SavedStrip
      library={lib.library}
      activeId={lib.savedColor?.id ?? null}
      filter={lib.collectionFilter}
      onFilter={lib.setCollectionFilter}
      onOpen={(entry, origin) => {
        // From the welcome, a color saved only as a thread opens in Thread; any other opens in Paint.
        if (atWelcome) enterSection(entry.attachments.thread && !entry.attachments.paint ? 'thread' : 'paint')
        handleOpenSaved(entry, origin)
      }}
      onRemove={lib.handleRemoveColor}
      onDeleteCollection={lib.handleDeleteCollection}
    />
  )

  // Drop or paste a picture anywhere; V for values; P for the plan; hold B for the original; hold Q to squint; ⌘O to open.
  useEffect(() => {
    const onDragOver = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      setIsDragging(true)
    }
    const onDragLeave = (event: DragEvent) => {
      if (event.relatedTarget === null) setIsDragging(false)
    }
    const onDrop = (event: DragEvent) => {
      event.preventDefault()
      setIsDragging(false)
      void openFile(event.dataTransfer?.files[0])
    }
    const onPaste = (event: ClipboardEvent) => {
      const item = Array.from(event.clipboardData?.items ?? []).find((entry) => entry.type.startsWith('image/'))
      if (item) void openFile(item.getAsFile())
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (
        target.tagName === 'INPUT'
        || target.tagName === 'TEXTAREA'
        || target.isContentEditable
        || target.getAttribute('role') === 'slider'
      ) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'o') {
        event.preventDefault()
        choosePicture()
      } else if ((event.metaKey || event.ctrlKey) && thread.isThreadMapActive && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) redoThreadMap()
        else undoThreadMap()
      } else if ((event.metaKey || event.ctrlKey) && thread.isThreadMapActive && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        redoThreadMap()
      } else if (event.metaKey || event.ctrlKey || event.altKey) {
        return
      } else if (event.key.toLowerCase() === 'v') {
        setValueView((on) => !on)
      } else if (event.key.toLowerCase() === 'p' && source && !thread.isThreadSection) {
        closeSetup()
        setPeek(false)
        setProcessMode(false)
        setPlanMode((on) => !on)
      } else if (event.key.toLowerCase() === 's' && (thread.isThreadMapActive || planMode)) {
        setCompareSplit((cur) => (cur === null ? 0.5 : null))
      } else if (event.key.toLowerCase() === 'b') {
        setPeek(true)
      } else if (event.key.toLowerCase() === 'q') {
        setSquint(true)
      } else if (event.key === 'Escape') {
        setIncoming(null)
        setMarkTool(null)
        armTap(null)
        setSelectedPile(null)
        setSelectedThreadSlot((cur) => {
          if (cur === null) setCompareSplit(null)
          return null
        })
      } else if (
        thread.isThreadMapActive
        && thread.threadMap
        && thread.threadMap.slots.length > 0
        && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')
      ) {
        event.preventDefault()
        stepSelectedSlot(event.key === 'ArrowRight' ? 1 : -1)
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'b') setPeek(false)
      if (event.key.toLowerCase() === 'q') setSquint(false)
    }
    const onBlur = () => { setPeek(false); setSquint(false) }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    window.addEventListener('paste', onPaste)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
      window.removeEventListener('paste', onPaste)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [
    armTap,
    choosePicture,
    closeSetup,
    openFile,
    planMode,
    redoThreadMap,
    setMarkTool,
    setSelectedThreadSlot,
    source,
    stepSelectedSlot,
    thread.isThreadMapActive,
    thread.isThreadSection,
    thread.threadMap,
    undoThreadMap,
  ])

  const fileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept="image/*"
      hidden
      onChange={(event) => {
        void openFile(event.target.files?.[0], chooserSectionRef.current)
        chooserSectionRef.current = null
        event.target.value = ''
      }}
    />
  )

  const modeSwitch = (
    <div className={threadStyles.modeSwitch} role="group" aria-label="Tool">
      <button type="button" aria-pressed={!thread.isThreadSection} onClick={() => changeSection('paint')}>Paint</button>
      <button type="button" aria-pressed={thread.isThreadSection} onClick={() => changeSection('thread')}>Thread</button>
    </div>
  )

  const corrected = threadColor !== color
  const matchTools: MatchToolsProps = {
    brush,
    onBrushChange: changeBrush,
    correct: {
      correction: piece?.correction ?? null,
      on: correction !== null,
      tap: pieceTap,
      problem: tapProblem,
      onTap: armTap,
      onClear: (kind) => {
        armTap(null)
        updatePiece((current) => (kind === 'fabric' ? clearFabric : clearBlack)(current, Date.now()))
      },
      onToggle: (on) => updatePiece((current) => setCorrectionOn(current, on, Date.now())),
    },
  }

  const pieceMatch: PieceMatchBindings = {
    piece,
    sample,
    spot: pieceSpot,
    correct: (rgb) => correctColor(rgb, correction),
    size: originalSource && { width: originalSource.width, height: originalSource.height },
    onUse: (chosen, label) => {
      if (!pieceSpot) return
      const at = Date.now()
      updatePiece((current) => {
        const next = recordChoice(current, chosen, { ...pieceSpot, id: newId(), label, at })
        if (next !== current) setLastChoice({ number: chosen.number, spot: pieceSpot, at })
        return next
      })
      threadScrollRef.current?.scrollTo(0, 0)
    },
    canUndo: (number) => canUndoPiece && !!piece && !!pieceSpot && isLastChoice(piece, lastChoice, number, pieceSpot),
    onUndo: undoPiece,
  }

  // A picture with no threads has nothing to list, but may be a copy of one that does.
  const pieceStrip = piece && (piece.threads.length > 0
    ? (
      <PieceStrip
        piece={piece}
        seeAllRef={setSeeAll}
        onSeeAll={() => void openPieceList()}
        listFailed={pieceListFailed}
        onUndo={canUndoPiece && isUnchangedCopy(piece) ? () => {
          flushSync(undoPiece)
          continueRef.current?.focus({ preventScroll: true })
        } : undefined}
      />
    )
    : pieceListReady && (
      <ContinuePiece
        summaryRef={continueRef}
        pieces={otherPieces.map((entry) => ({ piece: entry, changed: changedText(entry.updatedAt) }))}
        keepsCorrection={piece.correction !== null}
        onChoose={(key) => { focusSeeAllRef.current = true; continueFrom(key) }}
      />
    ))

  const pieceList = piece && pieceListOpen && (
    <PieceListPanel
      piece={piece}
      canUndo={canUndoPiece}
      shownSpots={shownSpots}
      onUpdate={updatePiece}
      onUndo={undoPiece}
      onShowSpots={setShownSpots}
      onBack={() => {
        flushSync(closePieceList)
        // Removing every thread takes the strip away too.
        ;(seeAllRef.current ?? threadPanelRef.current)?.focus()
      }}
    />
  )

  const threadStudioProps = {
    source,
    pictureName,
    imageValue: threadImageValue,
    color: threadColor,
    corrected,
    savedColor: lib.savedColor,
    library: lib.library,
    canSave: lib.savedReadable,
    collectionFilter: lib.collectionFilter,
    onFilterCollection: lib.setCollectionFilter,
    onSaveThread: lib.saveThreadDirect,
    onSaveThreadsBatch: lib.saveThreadsBatch,
    onRemoveColor: lib.handleRemoveColor,
    onNote: lib.handleNote,
    onCreateCollection: lib.createNamedCollection,
    onDeleteCollection: lib.handleDeleteCollection,
    onOpenSaved: (entry: SavedColor) => handleOpenSaved(entry),
    onChoosePicture: choosePicture,
    onMixInPaint: () => changeSection('paint'),
    valueView,
    onToggleValueView: () => setValueView((on) => !on),
    libraryTools,
    threadMap: thread.threadMapBindings,
    matchTools,
    pieceMatch,
    pieceStrip,
    pieceList,
  }

  // In Thread, where the piece is used.
  const pieceNotice = source && thread.threadTab === 'match' && <PieceNotice saveState={pieceSaveState} />

  const notices = (
    <>
      {opening && <p className={styles.notice} role="status">Opening picture…</p>}
      {error && <p className={styles.notice} role="alert">{error}</p>}
      {lib.saveError && <p className={styles.notice} role="alert">{lib.saveError}</p>}
    </>
  )

  // Within reach of the thumb. Paint and Thread are one tap apart.
  const phoneBar = thread.isPhone && (
    <div className={styles.phoneBar}>
      {thread.phoneThreadView && <button type="button" className={styles.phoneOpen} onClick={choosePicture}>Open…</button>}
      <div className={styles.viewSwitch} role="group" aria-label="Tool">
        <button type="button" aria-pressed={!thread.phoneThreadView} onClick={() => changeSection('paint')}>Paint</button>
        <button type="button" aria-pressed={thread.phoneThreadView} onClick={() => changeSection('thread')}>Thread</button>
      </div>
    </div>
  )

  // Only with nothing open, so going back to the welcome never loses work.
  const brand = source || color
    ? <span className={styles.wordmarkSmall}>ColorWizard</span>
    : <button type="button" className={`${styles.wordmarkSmall} ${styles.wordmarkHome}`} title="Back to the welcome" onClick={() => setHome(true)}>ColorWizard</button>

  if (!source && !color) {
    if (!atWelcome && thread.isThreadSection) {
      return (
        <main id="main-content" className={`${styles.app} ${threadStyles.standaloneApp} ${isDragging ? styles.dragging : ''}`}>
          {fileInput}
          <header className={threadStyles.standaloneHeader}>
            <div className={threadStyles.standaloneBrand}>
              {brand}
              {modeSwitch}
            </div>
            <div className={threadStyles.standaloneActions}>
              <button type="button" className={threadStyles.btnSecondary} onClick={choosePicture}>
                {opening ? 'Opening…' : 'Open photo…'}
              </button>
            </div>
          </header>
          {notices}
          <ThreadStudio {...threadStudioProps} standalone />
        </main>
      )
    }
  }

  if (atWelcome) {
    return (
      <main id="main-content" className={`${styles.app} ${styles.welcome} ${isDragging ? styles.dragging : ''}`}>
        {fileInput}
        <div className={styles.welcomeBody}>
          <WelcomeWizard disabled={opening} onPickColor={(hex) => { setError(null); setIncoming({ kind: 'color', hex }) }} />

          <div className={styles.welcomeCopy}>
            <header className={styles.welcomeMasthead}>
              <h1 className={styles.welcomeMark}>ColorWizard</h1>
            </header>

            <WelcomeDoors
              incoming={incoming}
              opening={opening}
              onOpen={choosePictureFor}
              onDemo={(section) => void openDemo(section)}
              onPlace={placeIncoming}
              onCancel={() => setIncoming(null)}
            />
            <p className={styles.welcomePrivacy}>Drop a picture anywhere. It stays on your device. <a style={{textDecoration:"underline"}} href="/doctor">Color Doctor</a> · <a style={{textDecoration:"underline"}} href="/studio">Living Palette →</a></p>

            {(error || opening || isDragging) && (
              <p className={styles.welcomeFeedback} role={error ? 'alert' : 'status'}>
                {error ?? (opening ? 'Opening picture…' : 'Drop your picture anywhere.')}
              </p>
            )}

            <div className={styles.welcomeTools}>
              <button type="button" onClick={() => changeSection('thread')}>Browse DMC threads</button>
              <details className={styles.libraryDisclosure}>
                <summary>Library</summary>
                <div className={styles.libraryContents}>
                  {savedList}
                  {libraryTools}
                  {lib.saveError && <p role="alert" className={styles.smallNote}>{lib.saveError}</p>}
                </div>
              </details>
            </div>
          </div>
        </div>
      </main>
    )
  }

  return (
    <main id="main-content" className={`${styles.app} ${styles.workspace} ${thread.phoneThreadView ? styles.threadWorkspace : ''} ${isDragging ? styles.dragging : ''}`}>
      {fileInput}
      {source ? <SimpleCanvas
        key={pictureId}
        source={source}
        display={display}
        renderDisplay={renderDisplay}
        drawGuide={canvasSetup.canvasDraft && !thread.isThreadSection ? canvasSetup.drawGuide : undefined}
        renderNavigator={thread.threadMapNavigator}
        showNavigator
        compareSplit={!peek && (thread.isThreadMapActive || planMode) ? compareSplit : null}
        onCompareSplitChange={setCompareSplit}
        compareLabels={thread.isThreadMapActive ? ['Original', thread.threadMapOutline ? 'Outline' : 'Map'] : ['Original', 'Plan']}
        label={
          planMode
            ? `Your picture repainted with ${plan?.plan.piles.length ?? budget} piles. Click a part to see its pile, drag to move, scroll or pinch to zoom.`
            : processMode
              ? 'A calculated stage of painting your picture. Drag to move, scroll or pinch to zoom.'
              : thread.isThreadMapActive
                ? `Your photo mapped to ${thread.threadMap?.slots.length ?? thread.threadMapBudget} DMC threads. Click a part to isolate its thread, drag to move, scroll or pinch to zoom.`
                : undefined
        }
        valueView={valueView}
        squint={squint}
        lightStage={thread.isThreadSection}
        focusRegion={thread.focusRegion}
        clickOnAimEnd={pieceTap !== null}
        discRadius={thread.isThreadSection && !thread.isThreadMapActive ? brushRadius(brush, source.width, source.height) : null}
        spots={thread.isThreadSection && !thread.isThreadMapActive ? spots : undefined}
        spotsOf={shownSpots}
        point={canvasSetup.setupOpen || planMode || processMode || thread.isThreadMapActive || spots ? null : point}
        onSample={handleSample}
        onHoverPixel={thread.isThreadMapActive ? thread.handleHoverPixel : undefined}
      >
        {thread.isThreadMapActive && thread.threadMap && thread.selectedThreadSlot !== null && thread.threadMap.slots[thread.selectedThreadSlot] && (() => {
          const activeSlot = thread.threadMap.slots[thread.selectedThreadSlot]
          const previewingActive = thread.previewThreadSwap?.slotIndex === thread.selectedThreadSlot ? thread.previewThreadSwap.thread : null
          const shownThread = previewingActive ?? activeSlot.thread
          const count = thread.threadMap.slots.length
          const hex = shownThread.hex
          const r = parseInt(hex.slice(1, 3), 16)
          const g = parseInt(hex.slice(3, 5), 16)
          const b = parseInt(hex.slice(5, 7), 16)
          const ink = (r * 299 + g * 587 + b * 114) / 1000 > 135 ? '#111111' : '#ffffff'
          const nextVellum: VellumMode = thread.vellumMode === 'tracing' ? 'photo' : thread.vellumMode === 'photo' ? 'paper' : 'tracing'
          const vellumLabel = thread.vellumMode === 'tracing' ? 'Tracing' : thread.vellumMode === 'photo' ? 'Photo' : 'Paper'
          return (
            <div className={threadStyles.stitchFocusBar} role="region" aria-label="Isolated thread">
              <span
                className={threadStyles.stitchFocusSwatch}
                style={{ backgroundColor: hex, color: ink }}
                aria-hidden="true"
              >
                {activeSlot.index + 1}
              </span>
              <div className={threadStyles.stitchFocusInfo}>
                <strong>
                  DMC {shownThread.number} · {formatThreadShare(activeSlot.area)}
                  {previewingActive ? ' · Preview' : ''}
                </strong>
                <span>{shownThread.name}</span>
              </div>
              <div className={threadStyles.stitchFocusNav}>
                <button
                  type="button"
                  className={threadStyles.stitchFocusBtn}
                  aria-label="Previous thread"
                  title="Previous thread (←)"
                  onClick={() => thread.setSelectedThreadSlot((thread.selectedThreadSlot! - 1 + count) % count)}
                >
                  ‹
                </button>
                <button
                  type="button"
                  className={threadStyles.stitchFocusBtn}
                  aria-label="Next thread"
                  title="Next thread (→)"
                  onClick={() => thread.setSelectedThreadSlot((thread.selectedThreadSlot! + 1) % count)}
                >
                  ›
                </button>
                {!thread.threadMapOutline && (
                  <button
                    type="button"
                    className={threadStyles.stitchFocusBtn}
                    title={`Background reference: ${vellumLabel}. Click to cycle Tracing / Photo / Paper.`}
                    onClick={() => thread.setVellumMode(nextVellum)}
                  >
                    {vellumLabel}
                  </button>
                )}
                <button
                  type="button"
                  className={`${threadStyles.stitchFocusBtn} ${threadStyles.stitchFocusBtnPrimary}`}
                  title="Zoom in on where this thread goes"
                  onClick={thread.zoomToSelectedSlot}
                >
                  Zoom in
                </button>
                <button
                  type="button"
                  className={threadStyles.stitchFocusBtn}
                  title="Show all threads (Esc)"
                  onClick={() => thread.setSelectedThreadSlot(null)}
                >
                  All
                </button>
              </div>
            </div>
          )
        })()}
        {thread.isThreadMapActive && !peek && !thread.threadMapOutline && thread.threadMap && thread.previewThreadSwap && thread.threadMap.slots[thread.previewThreadSwap.slotIndex] ? (() => {
          const slot = thread.threadMap.slots[thread.previewThreadSwap.slotIndex]
          const prev = thread.previewThreadSwap.thread
          const isOriginalPeek = Boolean(slot.originalThread && slot.originalThread.id === prev.id)
          return (
            <div className={threadStyles.hoverThreadPill} role="status" aria-live="polite">
              <span className={threadStyles.previewPair} aria-hidden="true">
                <i style={{ backgroundColor: slot.thread.hex }} />
                <i style={{ backgroundColor: prev.hex }} />
              </span>
              <strong>
                {isOriginalPeek
                  ? `Original #${slot.index + 1} · DMC ${prev.number}`
                  : `Preview #${slot.index + 1} · DMC ${prev.number}`}
              </strong>
              <span className={threadStyles.hoverThreadName}>{prev.name}</span>
            </div>
          )
        })() : thread.isThreadMapActive && !peek && thread.threadMap && thread.hoveredThreadSlot !== null && thread.hoveredThreadSlot !== thread.selectedThreadSlot && thread.threadMap.slots[thread.hoveredThreadSlot] && (() => {
          const hoveredSlot = thread.threadMap.slots[thread.hoveredThreadSlot]
          const hex = hoveredSlot.thread.hex
          const r = parseInt(hex.slice(1, 3), 16)
          const g = parseInt(hex.slice(3, 5), 16)
          const b = parseInt(hex.slice(5, 7), 16)
          const ink = (r * 299 + g * 587 + b * 114) / 1000 > 135 ? '#111111' : '#ffffff'
          return (
            <div className={threadStyles.hoverThreadPill} aria-hidden="true">
              <span
                className={threadStyles.hoverThreadDot}
                style={{ backgroundColor: hex, color: ink }}
              >
                {hoveredSlot.index + 1}
              </span>
              <strong>DMC {hoveredSlot.thread.number}</strong>
              <span className={threadStyles.hoverThreadName}>{hoveredSlot.thread.name}</span>
              <span className={threadStyles.hoverThreadShare}>{formatThreadShare(hoveredSlot.area)}</span>
            </div>
          )
        })()}
        {((planMode && plan) || (processMode && processStages) || (thread.isThreadMapActive && thread.threadMap)) && (
          <div className={styles.stageOverlay}>
            {thread.isThreadMapActive && thread.threadMap && (
              <div className={threadStyles.stageViewBar} role="group" aria-label="Thread map display">
                <button
                  type="button"
                  className={threadStyles.stagePillBtn}
                  aria-pressed={!thread.threadMapOutline}
                  onClick={() => thread.setThreadMapOutline(false)}
                >
                  Map
                </button>
                <button
                  type="button"
                  className={threadStyles.stagePillBtn}
                  aria-pressed={thread.threadMapOutline}
                  onClick={() => thread.setThreadMapOutline(true)}
                  title="Clean black-and-white region outline for fabric transfer"
                >
                  Outline
                </button>
                {thread.threadMapOutline && (
                  <>
                    <span className={threadStyles.stageDivider} aria-hidden="true" />
                    <button
                      type="button"
                      className={threadStyles.stagePillBtn}
                      aria-pressed={thread.threadMapOutlineNumbers}
                      onClick={() => thread.setThreadMapOutlineNumbers((on) => !on)}
                      title="Show subtle thread slot numbers inside regions"
                    >
                      Numbers
                    </button>
                    <button
                      type="button"
                      className={threadStyles.stagePillBtn}
                      aria-pressed={thread.threadMapOutlineMirror}
                      onClick={() => {
                        thread.setThreadMapOutlineMirror((on) => {
                          if (!on) setCompareSplit(null)
                          return !on
                        })
                      }}
                      title="Mirror outline horizontally for iron-on or back-of-fabric transfer"
                    >
                      Mirror
                    </button>
                  </>
                )}
                <span className={threadStyles.stageDivider} aria-hidden="true" />
                <button
                  type="button"
                  className={threadStyles.stagePillBtn}
                  aria-pressed={compareSplit !== null}
                  onClick={() => {
                    setCompareSplit((cur) => {
                      if (cur === null) {
                        thread.setThreadMapOutlineMirror(false)
                        return 0.5
                      }
                      return null
                    })
                  }}
                  title="Drag a split curtain between original photo and map (S)"
                >
                  Split
                </button>
              </div>
            )}
            <HoldButton held={peek} onHold={setPeek} title="Hold to see the original picture (B)">
              {peek ? 'Original' : 'Hold for original'}
            </HoldButton>
          </div>
        )}
        {!planMode && !processMode && !thread.isThreadMapActive && (
          <div className={styles.stageOverlay}>
            <HoldButton held={squint} onHold={setSquint} title="Hold to squint: detail melts into big shapes (Q)">
              {squint ? 'Squinting' : 'Hold to squint'}
            </HoldButton>
          </div>
        )}
      </SimpleCanvas> : (
        <div className={styles.recoveredStage}>
          <p>{lib.savedColor ? (thread.isThreadSection ? 'Saved DMC thread' : 'Saved color & recipe') : 'No picture open'}</p>
          <p className={styles.smallNote}>{color ? 'Open a picture to sample more colors.' : 'Open a picture to start, or type a color.'}</p>
          <button type="button" className={styles.primaryButton} onClick={choosePicture}>Open picture</button>
        </div>
      )}

      {thread.phoneThreadView ? (
        <aside ref={threadPanelRef} tabIndex={-1} className={`${styles.panel} ${styles.threadPanel}`} aria-label="Thread">
          <div className={threadStyles.phoneSubBar} role="tablist" aria-label="Thread studio views">
            <button type="button" role="tab" aria-selected={thread.threadTab === 'match'} onClick={() => changeThreadTab('match')}>Match</button>
            <button type="button" role="tab" aria-selected={thread.threadTab === 'map'} onClick={() => changeThreadTab('map')}>Map</button>
            <button type="button" role="tab" aria-selected={thread.threadTab === 'browse'} onClick={() => changeThreadTab('browse')}>Browse</button>
            <button type="button" role="tab" aria-selected={thread.threadTab === 'tray'} onClick={() => changeThreadTab('tray')}>Tray</button>
            <span className={threadStyles.phoneSubSpacer} />
            {source && (
              <button type="button" aria-pressed={valueView} onClick={() => setValueView((on) => !on)} title="Show values only">
                Value
              </button>
            )}
          </div>
          {notices}
          {pieceNotice}
          <div ref={threadScrollRef} className={styles.threadScroll}>
            {thread.threadTab === 'match' ? (
              <>
                {pieceList}
                {/* Kept while the list is open, so the thread being tried is still there after it. */}
                <div hidden={!!pieceList}>
                  {source && <MatchTools {...matchTools} />}
                  {threadColor
                    ? <ThreadView hex={threadColor.hex} corrected={corrected} savedColor={lib.savedColor} existing={lib.findExistingByHex(threadColor.hex)} canSave={lib.savedReadable} onSave={lib.saveCurrent} pieceMatch={pieceMatch} />
                    : <p className={styles.threadEmpty}>Tap the picture to find a thread.<small>Hold and slide to aim with the loupe.</small></p>}
                  {pieceStrip}
                  {color && <button type="button" className={styles.crossLink} onClick={() => changeSection('paint')}>Mix this in paint →</button>}
                  {savedList}
                </div>
              </>
            ) : (
              <ThreadStudio {...threadStudioProps} activeTab={thread.threadTab} onTabChange={changeThreadTab} hideSubTabs />
            )}
          </div>
          {phoneBar}
        </aside>
      ) : thread.isThreadSection ? (
        <aside ref={threadPanelRef} tabIndex={-1} className={styles.panel} aria-label="Thread">
          <div className={`${styles.toolbar} ${threadStyles.brightToolbar}`}>
            <span className={styles.wordmarkSmall}>ColorWizard</span>
            {modeSwitch}
            <div className={styles.toolbarButtons}>
              <button type="button" onClick={choosePicture} title="Open a picture (⌘O)">Open…</button>
              <button type="button" onClick={() => setValueView((on) => !on)} disabled={!source} aria-pressed={valueView} title="Show values only (V)">Value</button>
            </div>
          </div>
          {notices}
          {pieceNotice}
          <ThreadStudio {...threadStudioProps} activeTab={thread.threadTab} onTabChange={changeThreadTab} />
        </aside>
      ) : (
      <aside className={`${styles.panel} ${styles.colorPanel}`} aria-label={canvasSetup.setupOpen ? 'Canvas setup' : planMode ? 'Plan' : processMode ? 'Painting process' : 'Paint'}>
        <div className={styles.toolbar}>
          {!thread.isPhone && brand}
          {!thread.isPhone && modeSwitch}
          <div className={styles.toolbarButtons}>
            <button type="button" onClick={choosePicture} title="Open a picture (⌘O)">Open…</button>
            <button type="button" onClick={() => { canvasSetup.closeSetup(); setEntryOpen((on) => !on) }} aria-pressed={entryOpen} title="Type an exact color">Color…</button>
            <button type="button" onClick={() => { canvasSetup.closeSetup(); setPeek(false); setProcessMode(false); setPlanMode((on) => !on) }} disabled={!source} aria-pressed={planMode} title="Plan the whole picture: N piles of paint and where each goes (P)">Plan</button>
            <button type="button" onClick={() => { canvasSetup.closeSetup(); setPeek(false); setPlanMode(false); setProcessMode((on) => !on) }} disabled={!source} aria-pressed={processMode} title="Step through painting this picture, from toned canvas to underpainting">Process</button>
            <button type="button" onClick={() => setValueView((on) => !on)} disabled={!source} aria-pressed={valueView} title="Show values only (V)">Value</button>
            <button type="button" onClick={toggleCanvasSetup} disabled={!source} aria-pressed={canvasSetup.setupOpen}>Canvas setup</button>
          </div>
        </div>

        {entryOpen && <div className={styles.entryBar}><ColorEntry autoFocus onSubmit={openTyped} onCancel={() => setEntryOpen(false)} /></div>}
        {notices}
        <div className={styles.panelBody}>
          {canvasSetup.setupOpen && originalSource ? (
            <CanvasSetupPanel
              key={pictureId}
              source={originalSource}
              draft={canvasSetup.canvasDraft}
              crop={canvasSetup.crop}
              tool={canvasSetup.markTool}
              setTool={canvasSetup.setMarkTool}
              onLock={lockCanvas}
              onChange={canvasSetup.updateCanvasDraft}
              onPlan={showCanvasPlan}
              status={canvasSetup.draftStatus}
              palette={palette}
              trials={canvasSetup.trialRecipes}
            />
          ) : processMode ? (
            <ProcessPanel stages={processStages} position={processPosition} onPosition={setProcessPosition} />
          ) : planMode ? (
            <PlanPanel
              state={planState}
              budget={budget}
              onBudget={changeBudget}
              palette={palette}
              selected={plan && selectedPile !== null && selectedPile < plan.plan.piles.length ? selectedPile : null}
              onSelect={setSelectedPile}
              markMisses={markMisses}
              onMarkMisses={setMarkMisses}
              pictureName={pictureName}
              pictureSource={canvasSetup.paintingSource}
              canvasTransfer={canvasSetup.canvasDraft && canvasSetup.crop && originalSource ? { draft: canvasSetup.canvasDraft, crop: canvasSetup.crop, source: originalSource, trials: canvasSetup.trialRecipes } : undefined}
            />
          ) : color ? (
            <>
            <a style={{display:"block",textDecoration:"underline",marginBottom:12}} href={`/doctor?target=${color.hex.slice(1)}`} target="_blank" rel="noopener">Correct this mix in Color Doctor ↗</a>
            <ColorReadout
              color={color}
              arrival={arrival}
              canSave={lib.savedReadable}
              // A thread saved with a corrected color isn't this color's saved entry.
              savedColor={lib.savedColor?.hex.toUpperCase() === color.hex ? lib.savedColor : null}
              existing={lib.findExistingByHex(color.hex)}
              onSave={lib.saveCurrent}
              onNote={lib.handleNote}
              collections={lib.library.collections}
              onToggleCollection={lib.toggleCollection}
              onCreateCollection={lib.createAndAssignCollection}
              onRecalculate={() => lib.setSavedColor(null)}
              onOpenColor={openColor}
              onMatchThread={matchInThread}
            />
            </>
          ) : (
            <p className={styles.emptyReadout}>{source ? 'Pick a color from the picture.' : 'Your recipe will appear here.'}</p>
          )}
        </div>

        {!canvasSetup.setupOpen && !planMode && !processMode && (
          <details className={`${styles.libraryDisclosure} ${styles.workspaceLibrary}`}>
            <summary>Library</summary>
            <div className={styles.libraryContents}>{savedList}{libraryTools}</div>
          </details>
        )}
        {phoneBar}
      </aside>
      )}
    </main>
  )
}
