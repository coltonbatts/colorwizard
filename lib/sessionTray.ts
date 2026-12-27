/** Swatches kept with "Add to Session". The web has one tray; each desktop project has its own. */
export interface SessionColor {
  id: string
  hex: string
  rgb: { r: number; g: number; b: number }
  label: string
  timestamp: number
}

const SHARED_KEY = 'colorwizard-session-palette'

export function sessionTrayKey(projectId: number | null): string {
  return projectId === null ? SHARED_KEY : `${SHARED_KEY}:project:${projectId}`
}

export function loadSessionTray(projectId: number | null): SessionColor[] {
  try {
    const key = sessionTrayKey(projectId)
    let saved = localStorage.getItem(key)
    if (saved === null && projectId !== null) {
      // Desktop projects used to share one tray. The first project opened takes those swatches.
      saved = localStorage.getItem(SHARED_KEY)
      if (saved !== null) {
        localStorage.setItem(key, saved)
        localStorage.removeItem(SHARED_KEY)
      }
    }
    const colors: unknown = saved ? JSON.parse(saved) : []
    return Array.isArray(colors) ? colors : []
  } catch (e) {
    console.error('Failed to load session palette', e)
    return []
  }
}

export function saveSessionTray(projectId: number | null, colors: SessionColor[]): void {
  try {
    localStorage.setItem(sessionTrayKey(projectId), JSON.stringify(colors))
  } catch (e) {
    console.error('Failed to save session palette', e)
  }
}

export function deleteSessionTray(projectId: number): void {
  try {
    localStorage.removeItem(sessionTrayKey(projectId))
  } catch (e) {
    console.error('Failed to delete session palette', e)
  }
}
