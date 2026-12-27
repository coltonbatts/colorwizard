'use client'

import { createContext, useContext, type Dispatch, type SetStateAction } from 'react'

export interface ProjectContextValue {
  activeProjectId: number | null
  setActiveProjectId: Dispatch<SetStateAction<number | null>>
}

/** The open desktop project. Always null on the web. */
export const ProjectContext = createContext<ProjectContextValue>({
  activeProjectId: null,
  setActiveProjectId: () => {},
})

export function useProject() {
  return useContext(ProjectContext)
}
