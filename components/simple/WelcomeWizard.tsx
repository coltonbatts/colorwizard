'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { rgbToHex } from '@/lib/color/conversions'
import styles from './simple.module.css'

type LiveSample = {
  hex: string
  lightness: number
  temp: 'Warm' | 'Cool' | 'Neutral'
}

function rgbToLightness(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const s = c / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  const y = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  const lStar = y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y
  return Math.max(0, Math.min(100, Math.round(lStar)))
}

function rgbToTemp(r: number, g: number, b: number): 'Warm' | 'Cool' | 'Neutral' {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  if (max - min < 18) return 'Neutral'
  return r + g * 0.25 >= b + g * 0.15 ? 'Warm' : 'Cool'
}

const DEFAULT_SAMPLE: LiveSample = {
  hex: '#D64A3E',
  lightness: 48,
  temp: 'Warm',
}

export default function WelcomeWizard({
  disabled,
  onPickColor,
}: {
  disabled: boolean
  onPickColor: (hex: string) => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const samplerRef = useRef<HTMLCanvasElement | null>(null)
  const hoverPosRef = useRef<{ x: number; y: number } | null>(null)
  const [sample, setSample] = useState<LiveSample>(DEFAULT_SAMPLE)
  const [reticle, setReticle] = useState<{ x: number; y: number } | null>(null)

  const sampleVideoAt = useCallback((nx: number, ny: number): LiveSample | null => {
    const video = videoRef.current
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null
    let canvas = samplerRef.current
    if (!canvas) {
      canvas = document.createElement('canvas')
      canvas.width = 5
      canvas.height = 5
      samplerRef.current = canvas
    }
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    const sx = Math.max(0, Math.min(video.videoWidth - 5, Math.round(nx * video.videoWidth) - 2))
    const sy = Math.max(0, Math.min(video.videoHeight - 5, Math.round(ny * video.videoHeight) - 2))
    try {
      ctx.drawImage(video, sx, sy, 5, 5, 0, 0, 5, 5)
      const data = ctx.getImageData(0, 0, 5, 5).data
      let r = 0, g = 0, b = 0
      const pixels = data.length / 4
      for (let i = 0; i < data.length; i += 4) {
        r += data[i]
        g += data[i + 1]
        b += data[i + 2]
      }
      const avgR = Math.round(r / pixels)
      const avgG = Math.round(g / pixels)
      const avgB = Math.round(b / pixels)
      return {
        hex: rgbToHex(avgR, avgG, avgB).toUpperCase(),
        lightness: rgbToLightness(avgR, avgG, avgB),
        temp: rgbToTemp(avgR, avgG, avgB),
      }
    } catch {
      return null
    }
  }, [])

  useEffect(() => {
    const video = videoRef.current
    if (!video || typeof window === 'undefined' || !window.matchMedia) return
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => {
      if (query.matches) {
        video.pause()
      } else {
        void video.play().catch(() => {})
      }
    }
    sync()
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])

  // Gently sample the shifting moon (or the hovered spot) as the loop plays.
  useEffect(() => {
    const id = window.setInterval(() => {
      const pos = hoverPosRef.current ?? { x: 0.5, y: 0.16 }
      const next = sampleVideoAt(pos.x, pos.y)
      if (next) {
        setSample((prev) => (prev.hex === next.hex ? prev : next))
      }
    }, 180)
    return () => window.clearInterval(id)
  }, [sampleVideoAt])

  const updateFromPointer = (event: React.PointerEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const nx = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
    const ny = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))
    hoverPosRef.current = { x: nx, y: ny }
    if (event.pointerType !== 'touch') {
      setReticle({ x: nx * 100, y: ny * 100 })
    }
    const next = sampleVideoAt(nx, ny)
    if (next) setSample(next)
  }

  const clearPointer = () => {
    hoverPosRef.current = null
    setReticle(null)
  }

  return (
    <figure className={styles.welcomePlate}>
      <button
        type="button"
        className={styles.wizardFrame}
        disabled={disabled}
        aria-label={`Sample color from the wizard (${sample.hex}). Click to mix it.`}
        onPointerMove={updateFromPointer}
        onPointerLeave={clearPointer}
        onPointerCancel={clearPointer}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          if (event.detail && rect.width && rect.height) {
            const nx = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
            const ny = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))
            const picked = sampleVideoAt(nx, ny)
            if (picked) {
              onPickColor(picked.hex)
              return
            }
          }
          onPickColor(sample.hex)
        }}
      >
        <video
          ref={videoRef}
          className={styles.wizardVideo}
          width={560}
          height={704}
          autoPlay
          loop
          muted
          playsInline
          preload="metadata"
          poster="/videos/welcome-wizard-poster.webp"
        >
          <source src="/videos/welcome-wizard.webm" type="video/webm" />
          <source src="/videos/welcome-wizard.mp4" type="video/mp4" />
        </video>
        {reticle && (
          <span
            className={styles.wizardReticle}
            style={{ left: `${reticle.x}%`, top: `${reticle.y}%`, backgroundColor: sample.hex }}
            aria-hidden="true"
          />
        )}
      </button>

      <figcaption className={styles.wizardTelemetry}>
        <span className={styles.telemetrySwatch} style={{ backgroundColor: sample.hex }} aria-hidden="true" />
        <span className={styles.telemetryHex}>{sample.hex}</span>
        <span className={styles.telemetryMeta}>L* {sample.lightness} · {sample.temp}</span>
        <span className={styles.telemetryHint}>{reticle ? 'click to mix' : 'hover to sample'}</span>
      </figcaption>
    </figure>
  )
}
