import { useCallback, useRef, useState } from 'react'
import { openPicture, type OpenedPicture } from './picture'

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** One open picture. Opening another cancels the one still opening; a failed one keeps the old picture. */
export function usePicture(onOpened: (picture: OpenedPicture) => void) {
  const [picture, setPicture] = useState<OpenedPicture | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const token = useRef(0)
  const opened = useRef(onOpened)
  opened.current = onOpened
  const open = useCallback(async (file: Blob | Promise<Blob>, name: string) => {
    const mine = ++token.current
    setOpening(name)
    setFailure(null)
    try {
      const next = await openPicture(await file, name)
      if (mine !== token.current) return
      opened.current(next)
      setPicture(next)
    } catch (e) {
      if (mine === token.current) setFailure(messageOf(e))
    } finally {
      if (mine === token.current) setOpening(null)
    }
  }, [])
  const openSample = useCallback(() => open(samplePrint(), SAMPLE_NAME), [open])
  return { picture, opening, failure, setFailure, open, openSample }
}

export const SAMPLE_NAME = 'hokusai-umezawa.webp'
export const samplePrint = async () => (await fetch(new URL('../../public/images/demo/hokusai-umezawa.webp', import.meta.url))).blob()

/** Runs one export at a time and reports what went wrong. */
export function useExport(setFailure: (message: string | null) => void) {
  const [exporting, setExporting] = useState<string | null>(null)
  const running = useRef(false)
  const run = async (what: string, job: () => Promise<unknown>) => {
    if (running.current) return
    running.current = true
    setExporting(what)
    setFailure(null)
    try {
      await job()
    } catch (e) {
      setFailure(messageOf(e))
    } finally {
      running.current = false
      setExporting(null)
    }
  }
  return { exporting, run }
}
