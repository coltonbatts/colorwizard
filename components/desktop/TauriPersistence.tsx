/**
 * Tauri Persistence Layer - Bridges zustand stores to SQLite on Desktop.
 *
 * When running in Tauri:
 * - On mount: loads persisted data from SQLite into stores
 * - On store changes: debounced save to SQLite
 *
 * When running in browser: no-op, localStorage continues to work as before.
 */
'use client'

import { useEffect, useMemo, useRef, useCallback, useState } from 'react'
import { isCalibrationStale, type CalibrationData } from '@/lib/calibration'
import { usePaletteStore } from '@/lib/store/usePaletteStore'
import { usePaintPaletteStore, type PaintPalette } from '@/lib/store/usePaintPaletteStore'
import { useSessionStore } from '@/lib/store/useSessionStore'
import { useCalibrationStore } from '@/lib/store/useCalibrationStore'
import { useCanvasStore } from '@/lib/store/useCanvasStore'
import { useLayoutStore } from '@/lib/store/useLayoutStore'
import { DEFAULT_PALETTE, type Palette } from '@/lib/types/palette'
import { DEFAULT_CANVAS_SETTINGS, type CanvasSettings } from '@/lib/types/canvas'
import { rgbToHsl } from '@/lib/color/conversions'
import { generatePaintRecipe } from '@/lib/colorMixer'
import type { PinnedColor } from '@/lib/types/pinnedColor'
import { DEFAULT_VALUE_SCALE_SETTINGS, type ValueScaleSettings } from '@/lib/types/valueScale'
import { isDesktopApp } from '@/lib/desktop/detect'
import {
  initDatabase,
  loadPalettes,
  loadPinnedColors,
  savePalettes,
  savePinnedColors,
  setAppSetting,
  getAppSetting,
  sanitizeDesktopProjectImageSrc,
  updateProject,
} from '@/lib/desktop/tauriClient'

interface TauriPersistenceProps {
  projectId: number | null
  onLoadFailed?: (projectId: number) => void
  onReady?: (projectId: number) => void
  /** When opening a brand-new project from the library with a file already chosen, seed the canvas once after hydrate. */
  seedReferenceAbsolutePath?: string | null
  onSeedReferenceConsumed?: () => void
  /** When true (e.g. user continued without a working local DB), skip SQLite hydrate/save and avoid IPC spam. */
  persistenceDisabled?: boolean
}

const DEFAULT_SIDEBAR_WIDTH = 360
const DEFAULT_REFERENCE_TRANSFORM = { x: 0, y: 0, scale: 1, rotation: 0 }
const DEFAULT_VIEW_TRANSFORM_STATE = {
  zoomLevel: 1,
  panOffset: { x: 0, y: 0 },
}
const DEFAULT_CALIBRATION_UI_STATE = {
  rulerGridEnabled: false,
  rulerGridSpacing: 1 as 0.25 | 0.5 | 1 | 2,
  gridOpacity: 0.3,
  measurementLayer: 'reference' as 'reference' | 'painting',
}
const DEFAULT_PAINT_PALETTE_STATE = {
  selectedPaintIds: [] as string[],
  savedPalettes: [] as PaintPalette[],
  activePaletteId: null as string | null,
  isDirty: false,
}

type SurfaceBounds = { x: number; y: number; width: number; height: number }

interface PersistedCanvasState {
  referenceImage: string | null
  surfaceImage: string | null
  surfaceBounds: SurfaceBounds | null
  referenceOpacity: number
  referenceLocked: boolean
  referenceTransform: { x: number; y: number; scale: number; rotation: number }
  valueScaleSettings: ValueScaleSettings
  activeValueBandIndex: number
  canvasSettings: CanvasSettings
}

interface PersistedCalibrationState {
  calibration: CalibrationData | null
  rulerGridEnabled: boolean
  rulerGridSpacing: 0.25 | 0.5 | 1 | 2
  gridOpacity: number
  measurementLayer: 'reference' | 'painting'
}

interface PersistedLayoutState {
  sidebarCollapsed: boolean
  compactMode: boolean
  sidebarWidth: number
  simpleMode: boolean
}

interface PersistedPaintPaletteState {
  selectedPaintIds: string[]
  savedPalettes: PaintPalette[]
  activePaletteId: string | null
  isDirty: boolean
}

function projectSettingKey(projectId: number, key: string): string {
  return `project:${projectId}:${key}`
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function sanitizeSurfaceBounds(value: unknown): SurfaceBounds | null {
  if (!value || typeof value !== 'object') return null
  const bounds = value as Partial<SurfaceBounds>
  if (
    typeof bounds.x !== 'number' ||
    typeof bounds.y !== 'number' ||
    typeof bounds.width !== 'number' ||
    typeof bounds.height !== 'number'
  ) {
    return null
  }

  return {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
  }
}

function defaultActiveValueBandIndex(steps: number): number {
  const s = Math.max(1, Math.floor(steps))
  return Math.max(0, Math.floor((s - 1) / 2))
}

function sanitizeCanvasState(value: unknown): PersistedCanvasState {
  const raw = value && typeof value === 'object' ? (value as Partial<PersistedCanvasState>) : {}
  const rawTransform: Partial<PersistedCanvasState['referenceTransform']> =
    raw.referenceTransform && typeof raw.referenceTransform === 'object'
      ? raw.referenceTransform
      : {}
  const rawValueScale: Partial<ValueScaleSettings> =
    raw.valueScaleSettings && typeof raw.valueScaleSettings === 'object'
      ? raw.valueScaleSettings
      : {}
  const rawCanvasSettings: Partial<CanvasSettings> =
    raw.canvasSettings && typeof raw.canvasSettings === 'object'
      ? raw.canvasSettings
      : {}

  return {
    referenceImage: sanitizeDesktopProjectImageSrc(raw.referenceImage ?? null),
    surfaceImage: sanitizeDesktopProjectImageSrc(raw.surfaceImage ?? null),
    surfaceBounds: sanitizeSurfaceBounds(raw.surfaceBounds),
    referenceOpacity: asNumber(raw.referenceOpacity, 1),
    referenceLocked: raw.referenceLocked === true,
    referenceTransform: {
      x: asNumber(rawTransform.x, DEFAULT_REFERENCE_TRANSFORM.x),
      y: asNumber(rawTransform.y, DEFAULT_REFERENCE_TRANSFORM.y),
      scale: asNumber(rawTransform.scale, DEFAULT_REFERENCE_TRANSFORM.scale),
      rotation: asNumber(rawTransform.rotation, DEFAULT_REFERENCE_TRANSFORM.rotation),
    },
    valueScaleSettings: {
      ...DEFAULT_VALUE_SCALE_SETTINGS,
      ...rawValueScale,
      enabled: rawValueScale.enabled === true,
      steps: asNumber(rawValueScale.steps, DEFAULT_VALUE_SCALE_SETTINGS.steps),
      opacity: asNumber(rawValueScale.opacity, DEFAULT_VALUE_SCALE_SETTINGS.opacity),
    },
    activeValueBandIndex: (() => {
      const steps = asNumber(rawValueScale.steps, DEFAULT_VALUE_SCALE_SETTINGS.steps)
      const maxIdx = Math.max(0, steps - 1)
      const idx = asNumber(raw.activeValueBandIndex, defaultActiveValueBandIndex(steps))
      return Math.min(Math.max(0, Math.floor(idx)), maxIdx)
    })(),
    canvasSettings: {
      ...DEFAULT_CANVAS_SETTINGS,
      ...rawCanvasSettings,
      enabled: rawCanvasSettings.enabled === true,
      width: asNumber(rawCanvasSettings.width, DEFAULT_CANVAS_SETTINGS.width),
      height: asNumber(rawCanvasSettings.height, DEFAULT_CANVAS_SETTINGS.height),
      unit: rawCanvasSettings.unit === 'cm' ? 'cm' : 'in',
    },
  }
}

function sanitizeCalibrationState(value: unknown): PersistedCalibrationState {
  const raw = value && typeof value === 'object' ? (value as Partial<PersistedCalibrationState>) : {}

  return {
    calibration: raw.calibration ?? null,
    rulerGridEnabled: raw.rulerGridEnabled === true,
    rulerGridSpacing: raw.rulerGridSpacing === 0.25 || raw.rulerGridSpacing === 0.5 || raw.rulerGridSpacing === 2
      ? raw.rulerGridSpacing
      : DEFAULT_CALIBRATION_UI_STATE.rulerGridSpacing,
    gridOpacity: asNumber(raw.gridOpacity, DEFAULT_CALIBRATION_UI_STATE.gridOpacity),
    measurementLayer: raw.measurementLayer === 'painting' ? 'painting' : 'reference',
  }
}

function sanitizeLayoutState(value: unknown): PersistedLayoutState {
  const raw = value && typeof value === 'object' ? (value as Partial<PersistedLayoutState>) : {}

  return {
    sidebarCollapsed: raw.sidebarCollapsed === true,
    compactMode: raw.compactMode === true,
    sidebarWidth: asNumber(raw.sidebarWidth, DEFAULT_SIDEBAR_WIDTH),
    simpleMode: raw.simpleMode !== false,
  }
}

function sanitizePaintPaletteState(value: unknown): PersistedPaintPaletteState {
  const raw = value && typeof value === 'object' ? (value as Partial<PersistedPaintPaletteState>) : {}

  return {
    selectedPaintIds: Array.isArray(raw.selectedPaintIds)
      ? raw.selectedPaintIds.filter((paintId): paintId is string => typeof paintId === 'string')
      : DEFAULT_PAINT_PALETTE_STATE.selectedPaintIds,
    savedPalettes: Array.isArray(raw.savedPalettes)
      ? raw.savedPalettes.filter((palette): palette is PaintPalette => {
          return (
            typeof palette === 'object' &&
            palette !== null &&
            typeof palette.id === 'string' &&
            typeof palette.name === 'string' &&
            Array.isArray(palette.paintIds)
          )
        })
      : DEFAULT_PAINT_PALETTE_STATE.savedPalettes,
    activePaletteId: typeof raw.activePaletteId === 'string' ? raw.activePaletteId : null,
    isDirty: raw.isDirty === true,
  }
}

// SQLite stores notes, not the full UI pin. Never silently drop an unreadable row.
function hydratePin(row: unknown): PinnedColor {
  const pin = row as Partial<PinnedColor> & { notes?: string }
  const rgb = pin?.rgb
  if (typeof pin?.id !== 'string' || typeof pin.hex !== 'string' ||
      !rgb || ![rgb.r, rgb.g, rgb.b].every(Number.isFinite)) {
    throw new Error('Invalid pinned color')
  }
  const hsl = pin.hsl ?? rgbToHsl(rgb.r, rgb.g, rgb.b)
  return {
    ...pin, id: pin.id, hex: pin.hex, rgb, hsl,
    label: pin.label ?? (pin.notes || pin.hex),
    timestamp: pin.timestamp ?? 0,
    spectralRecipe: pin.spectralRecipe ?? null,
    fallbackRecipe: pin.fallbackRecipe ?? generatePaintRecipe(hsl),
    dmcMatches: pin.dmcMatches ?? [],
  }
}

interface PersistedProjectSnapshot {
  palettes: Palette[]
  pinnedColors: PinnedColor[]
  canvasState: PersistedCanvasState
  calibrationState: PersistedCalibrationState
  layoutState: PersistedLayoutState
  paintPaletteState: PersistedPaintPaletteState
}

// The gallery can mount while the outgoing project's exit flush is still in flight.
const pendingSaves = new Map<number, Promise<boolean>>()

export async function waitForProjectSaves() {
  for (const [id, saved] of pendingSaves) {
    if (!(await saved)) throw Error('Study '+id+' did not finish saving. Reopen and save it before backing up.')
  }
}

function persistDesktopProjectState(projectId: number, snapshot: PersistedProjectSnapshot): void {
  const { palettes, pinnedColors, canvasState, calibrationState, layoutState, paintPaletteState } = snapshot
  const save = async () => {
    const results = await Promise.allSettled([
      savePalettes(projectId, palettes),
      savePinnedColors(projectId, pinnedColors),
      setAppSetting(projectSettingKey(projectId, 'canvas'), JSON.stringify(canvasState)),
      setAppSetting(projectSettingKey(projectId, 'calibration'), JSON.stringify(calibrationState)),
      setAppSetting(projectSettingKey(projectId, 'layout'), JSON.stringify(layoutState)),
      setAppSetting(projectSettingKey(projectId, 'paintPalette'), JSON.stringify(paintPaletteState)),
      updateProject(projectId, undefined, canvasState.referenceImage),
    ])
    for (const result of results) {
      if (result.status === 'rejected') console.error('[Tauri] Study save failed:', result.reason)
    }
    return results.every(result => result.status === 'fulfilled')
  }
  const previous = pendingSaves.get(projectId)
  const pending = previous ? previous.then(save) : save()
  pendingSaves.set(projectId, pending)
  void pending.then(ok => {
    if (ok && pendingSaves.get(projectId) === pending) pendingSaves.delete(projectId)
  })
}

/** Reads latest state from stores (not React closures) so lifecycle flushes are never stale. */
function persistDesktopProjectSnapshot(projectId: number): void {
  const palettes = usePaletteStore.getState().palettes
  const pinnedColors = useSessionStore.getState().pinnedColors
  const cal = useCalibrationStore.getState()
  const layout = useLayoutStore.getState()
  const c = useCanvasStore.getState()
  const pp = usePaintPaletteStore.getState()

  persistDesktopProjectState(projectId, {
    palettes,
    pinnedColors,
    canvasState: {
      referenceImage: sanitizeDesktopProjectImageSrc(c.referenceImage),
      surfaceImage: sanitizeDesktopProjectImageSrc(c.surfaceImage),
      surfaceBounds: c.surfaceBounds,
      referenceOpacity: c.referenceOpacity,
      referenceLocked: c.referenceLocked,
      referenceTransform: c.referenceTransform,
      valueScaleSettings: c.valueScaleSettings,
      activeValueBandIndex: c.activeValueBandIndex,
      canvasSettings: c.canvasSettings,
    },
    calibrationState: {
      calibration: cal.calibration,
      rulerGridEnabled: cal.rulerGridEnabled,
      rulerGridSpacing: cal.rulerGridSpacing,
      gridOpacity: cal.gridOpacity,
      measurementLayer: cal.measurementLayer,
    },
    layoutState: {
      sidebarCollapsed: layout.sidebarCollapsed,
      compactMode: layout.compactMode,
      sidebarWidth: layout.sidebarWidth,
      simpleMode: layout.simpleMode,
    },
    paintPaletteState: {
      selectedPaintIds: pp.selectedPaintIds,
      savedPalettes: pp.savedPalettes,
      activePaletteId: pp.activePaletteId,
      isDirty: pp.isDirty,
    },
  })
}

async function loadProjectSetting<T>(
  projectId: number,
  key: string,
  sanitize: (value: unknown) => T,
): Promise<T> {
  const raw = await getAppSetting(projectSettingKey(projectId, key))
  if (raw === null) return sanitize(undefined)
  const value: unknown = JSON.parse(raw)
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Invalid project setting: ${key}`)
  }
  return sanitize(value)
}

export default function TauriPersistence({
  projectId,
  onReady,
  onLoadFailed,
  seedReferenceAbsolutePath,
  onSeedReferenceConsumed,
  persistenceDisabled = false,
}: TauriPersistenceProps) {
  const hasInitializedRef = useRef(false)
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hydratedProjectIdRef = useRef<number | null>(null)
  /** One-shot path for “Open image” from the library; do not put in hydrate deps (would re-run load when cleared). */
  const pendingSeedPathRef = useRef<string | null>(null)

  const palettes = usePaletteStore((s) => s.palettes)
  const pinnedColors = useSessionStore((s) => s.pinnedColors)
  const calibration = useCalibrationStore((s) => s.calibration)
  const rulerGridEnabled = useCalibrationStore((s) => s.rulerGridEnabled)
  const rulerGridSpacing = useCalibrationStore((s) => s.rulerGridSpacing)
  const gridOpacity = useCalibrationStore((s) => s.gridOpacity)
  const measurementLayer = useCalibrationStore((s) => s.measurementLayer)
  const sidebarCollapsed = useLayoutStore((s) => s.sidebarCollapsed)
  const compactMode = useLayoutStore((s) => s.compactMode)
  const sidebarWidth = useLayoutStore((s) => s.sidebarWidth)
  const simpleMode = useLayoutStore((s) => s.simpleMode)
  const referenceImage = useCanvasStore((s) => s.referenceImage)
  const surfaceImage = useCanvasStore((s) => s.surfaceImage)
  const surfaceBounds = useCanvasStore((s) => s.surfaceBounds)
  const referenceOpacity = useCanvasStore((s) => s.referenceOpacity)
  const referenceLocked = useCanvasStore((s) => s.referenceLocked)
  const referenceTransform = useCanvasStore((s) => s.referenceTransform)
  const valueScaleSettings = useCanvasStore((s) => s.valueScaleSettings)
  const activeValueBandIndex = useCanvasStore((s) => s.activeValueBandIndex)
  const canvasSettings = useCanvasStore((s) => s.canvasSettings)
  const selectedPaintIds = usePaintPaletteStore((s) => s.selectedPaintIds)
  const savedPaintPalettes = usePaintPaletteStore((s) => s.savedPalettes)
  const activePaintPaletteId = usePaintPaletteStore((s) => s.activePaletteId)
  const isPaintPaletteDirty = usePaintPaletteStore((s) => s.isDirty)

  const [hydratedProjectId, setHydratedProjectId] = useState<number | null>(null)

  const persistenceActive = isDesktopApp() && !persistenceDisabled

  useEffect(() => {
    hydratedProjectIdRef.current = hydratedProjectId
  }, [hydratedProjectId])

  useEffect(() => {
    if (seedReferenceAbsolutePath) {
      pendingSeedPathRef.current = seedReferenceAbsolutePath
    }
  }, [seedReferenceAbsolutePath])

  const resetProjectState = useCallback(() => {
    usePaletteStore.setState({ palettes: [DEFAULT_PALETTE] })
    usePaintPaletteStore.getState().resetPersistedState()
    useSessionStore.setState({
      sampledColor: null,
      activeHighlightColor: null,
      pinnedColors: [],
      valueModeEnabled: false,
      lastSampleTime: 0,
    })
    useCalibrationStore.setState({
      calibration: null,
      calibrationStale: false,
      measureMode: false,
      measurePointA: null,
      measurePointB: null,
      measurementLayer: DEFAULT_CALIBRATION_UI_STATE.measurementLayer,
      rulerGridEnabled: DEFAULT_CALIBRATION_UI_STATE.rulerGridEnabled,
      rulerGridSpacing: DEFAULT_CALIBRATION_UI_STATE.rulerGridSpacing,
      gridOpacity: DEFAULT_CALIBRATION_UI_STATE.gridOpacity,
      transformState: DEFAULT_VIEW_TRANSFORM_STATE,
    })
    useLayoutStore.setState({
      sidebarCollapsed: false,
      compactMode: false,
      sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
      simpleMode: true,
    })
    useCanvasStore.setState({
      image: null,
      surfaceImage: null,
      surfaceBounds: null,
      referenceImage: null,
      referenceOpacity: 1,
      referenceLocked: false,
      referenceTransform: DEFAULT_REFERENCE_TRANSFORM,
      valueScaleSettings: DEFAULT_VALUE_SCALE_SETTINGS,
      activeValueBandIndex: defaultActiveValueBandIndex(DEFAULT_VALUE_SCALE_SETTINGS.steps),
      histogramBins: [],
      valueScaleResult: null,
      breakdownValue: 0,
      transformState: DEFAULT_VIEW_TRANSFORM_STATE,
      canvasSettings: DEFAULT_CANVAS_SETTINGS,
    })
  }, [])

  useEffect(() => {
    if (!persistenceActive || hasInitializedRef.current) return
    hasInitializedRef.current = true

    initDatabase().catch((err) => {
      console.error('[Tauri] DB init failed:', err)
    })
  }, [persistenceActive])

  useEffect(() => {
    if (!isDesktopApp()) return

    hydratedProjectIdRef.current = null
    if (projectId === null) {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
      setHydratedProjectId(null)
      return
    }

    if (persistenceDisabled) {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
      setHydratedProjectId(null)
      resetProjectState()
      const pathToSeed = pendingSeedPathRef.current
      pendingSeedPathRef.current = null
      if (pathToSeed) {
        const currentRef = useCanvasStore.getState().referenceImage
        if (!currentRef) {
          useCanvasStore.setState({ referenceImage: pathToSeed })
        }
        onSeedReferenceConsumed?.()
      }
      setHydratedProjectId(projectId)
      onReady?.(projectId)
      return
    }

    console.log('[Tauri] Loading project', projectId)
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
    setHydratedProjectId(null)
    resetProjectState()

    let cancelled = false

    const hydrateProject = async () => {
      // Only a complete read may enable autosave or the exit flush. Missing rows are valid.
      const [raw, colors, canvasState, calibrationState, layoutState, paintPaletteState] = await Promise.all([
        loadPalettes(projectId),
        loadPinnedColors(projectId),
        loadProjectSetting(projectId, 'canvas', sanitizeCanvasState),
        loadProjectSetting(projectId, 'calibration', sanitizeCalibrationState),
        loadProjectSetting(projectId, 'layout', sanitizeLayoutState),
        loadProjectSetting(projectId, 'paintPalette', sanitizePaintPaletteState),
      ])
      if (cancelled) return

      const palettes = raw.map((p) => {
        const obj = p as Record<string, unknown>
        if (!Array.isArray(obj.colors)) throw new Error('Invalid palette colors')
        return {
          id: (obj.id as string) || 'default',
          name: (obj.name as string) || 'Palette',
          colors: obj.colors,
          isActive: obj.isActive === true,
          isDefault: obj.isDefault === true,
          createdAt: (obj.createdAt as number) || 0,
        }
      })
      const pinnedColors = colors.map(hydratePin)
      usePaletteStore.setState({ palettes: palettes.length ? palettes : [DEFAULT_PALETTE] })
      useSessionStore.setState({ pinnedColors })
      useCanvasStore.setState({
        image: null,
        referenceImage: canvasState.referenceImage,
        surfaceImage: canvasState.surfaceImage,
        surfaceBounds: canvasState.surfaceBounds,
        referenceOpacity: canvasState.referenceOpacity,
        referenceLocked: canvasState.referenceLocked,
        referenceTransform: canvasState.referenceTransform,
        valueScaleSettings: canvasState.valueScaleSettings,
        activeValueBandIndex: canvasState.activeValueBandIndex,
        histogramBins: [],
        valueScaleResult: null,
        breakdownValue: 0,
        canvasSettings: canvasState.canvasSettings,
      })
      useCalibrationStore.setState({
        calibration: calibrationState.calibration,
        calibrationStale: calibrationState.calibration ? isCalibrationStale(calibrationState.calibration) : false,
        measurementLayer: calibrationState.measurementLayer,
        rulerGridEnabled: calibrationState.rulerGridEnabled,
        rulerGridSpacing: calibrationState.rulerGridSpacing,
        gridOpacity: calibrationState.gridOpacity,
      })
      useLayoutStore.setState(layoutState)
      usePaintPaletteStore.getState().hydratePersistedState(paintPaletteState)

      const pathToSeed = pendingSeedPathRef.current
      pendingSeedPathRef.current = null
      if (pathToSeed) {
        const currentRef = useCanvasStore.getState().referenceImage
        if (!currentRef) {
          useCanvasStore.setState({ referenceImage: pathToSeed })
        }
        onSeedReferenceConsumed?.()
      }

      setHydratedProjectId(projectId)
      onReady?.(projectId)
    }

    hydrateProject().catch((error) => {
      if (cancelled) return
      console.error('[Tauri] Project load failed. Saving disabled.', error)
      onLoadFailed?.(projectId)
    })

    return () => {
      cancelled = true
    }
  }, [onLoadFailed, onReady, onSeedReferenceConsumed, persistenceDisabled, projectId, resetProjectState])

  const persistedSnapshot = useMemo<PersistedProjectSnapshot>(
    () => ({
      palettes,
      pinnedColors,
      canvasState: {
        referenceImage: sanitizeDesktopProjectImageSrc(referenceImage),
        surfaceImage: sanitizeDesktopProjectImageSrc(surfaceImage),
        surfaceBounds,
        referenceOpacity,
        referenceLocked,
        referenceTransform,
        valueScaleSettings,
        activeValueBandIndex,
        canvasSettings,
      },
      calibrationState: {
        calibration,
        rulerGridEnabled,
        rulerGridSpacing,
        gridOpacity,
        measurementLayer,
      },
      layoutState: {
        sidebarCollapsed,
        compactMode,
        sidebarWidth,
        simpleMode,
      },
      paintPaletteState: {
        selectedPaintIds,
        savedPalettes: savedPaintPalettes,
        activePaletteId: activePaintPaletteId,
        isDirty: isPaintPaletteDirty,
      },
    }),
    [
      activePaintPaletteId,
      activeValueBandIndex,
      calibration,
      canvasSettings,
      compactMode,
      gridOpacity,
      isPaintPaletteDirty,
      measurementLayer,
      palettes,
      pinnedColors,
      referenceImage,
      referenceLocked,
      referenceOpacity,
      referenceTransform,
      rulerGridEnabled,
      rulerGridSpacing,
      savedPaintPalettes,
      selectedPaintIds,
      sidebarCollapsed,
      sidebarWidth,
      simpleMode,
      surfaceBounds,
      surfaceImage,
      valueScaleSettings,
    ],
  )

  useEffect(() => {
    if (!persistenceActive || hydratedProjectId === null || hydratedProjectId !== projectId) {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
      return
    }

    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)

    saveTimeoutRef.current = setTimeout(() => {
      persistDesktopProjectState(hydratedProjectId, persistedSnapshot)
    }, 500)
  }, [hydratedProjectId, persistedSnapshot, persistenceActive, projectId])

  const flushPendingSave = useCallback(() => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
      saveTimeoutRef.current = null
    }
    if (!persistenceActive) return
    const pid = hydratedProjectIdRef.current
    if (pid === null) return
    persistDesktopProjectSnapshot(pid)
  }, [persistenceActive])

  useEffect(() => {
    if (!persistenceActive) return

    window.addEventListener('pagehide', flushPendingSave)
    window.addEventListener('beforeunload', flushPendingSave)

    return () => {
      flushPendingSave()
      window.removeEventListener('pagehide', flushPendingSave)
      window.removeEventListener('beforeunload', flushPendingSave)
    }
  }, [flushPendingSave, persistenceActive])

  return null
}
