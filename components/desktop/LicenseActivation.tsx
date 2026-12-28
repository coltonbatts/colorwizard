/**
 * LicenseActivation - Modal shown when no valid license key is found in Tauri.
 * Prompts the user to unlock the local app copy.
 */
'use client'

import { useState, useEffect, useLayoutEffect, useCallback, useId, useRef } from 'react'
import { isDesktopApp } from '@/lib/desktop/detect'
import { validateLicenseKey, setLicenseKey, getLicenseKey } from '@/lib/desktop/tauriClient'

interface LicenseActivationProps {
  onActivated: () => void
  demo?: boolean
}

// Only recognize complete keys. An incomplete edit, typo or extra digit must
// remain visible rather than silently changing which key gets submitted.
function completeKey(text: string) {
  const match = /^(\s*(?:cw[-\s]*)?)([a-f0-9]{4})([-\s]*)([a-f0-9]{4})([-\s]*)([a-f0-9]{4})\s*$/i.exec(text)
  if (!match) return null
  const [, prefix, first, gap, second, lastGap, third] = match
  const value = ('CW-' + first + '-' + second + '-' + third).toUpperCase()
  // Map the caret within each group, preserving either side of a separator.
  const position = (offset: number) => {
    const index = offset - prefix.length
    if (index <= 4) return 3 + Math.max(0, index)
    if (index <= 8 + gap.length) return 8 + Math.max(0, index - 4 - gap.length)
    return 13 + Math.max(0, Math.min(4, index - 8 - gap.length - lastGap.length))
  }
  return { value, position }
}

export default function LicenseActivation({ onActivated, demo = false }: LicenseActivationProps) {
  const [entry, setEntry] = useState({ value: '', caret: 0 })
  const key = entry.value
  const [error, setError] = useState<string | null>(null)
  const [isValidating, setIsValidating] = useState(false)
  const [hasChecked, setHasChecked] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const inputId = useId()

  useEffect(() => {
    if (!isDesktopApp()) {
      setHasChecked(true)
      return
    }

    getLicenseKey().then((existingKey) => {
      if (existingKey) {
        onActivated()
      }
      setHasChecked(true)
    }).catch(() => {
      setHasChecked(true)
    })
  }, [onActivated])

  const handleValidate = useCallback(async () => {
    if (!key.trim()) {
      setError('Please enter a license key')
      return
    }

    const complete = completeKey(key)
    if (!complete) {
      setError('Check the 12 digits or letters A–F. The CW- prefix is optional.')
      return
    }
    setIsValidating(true)
    setError(null)

    const formatted = complete.value
    const valid = await validateLicenseKey(formatted)

    if (valid) {
      await setLicenseKey(formatted)
      onActivated()
    } else {
      setError('Invalid license key. Please check and try again.')
    }

    setIsValidating(false)
  }, [key, onActivated])

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleValidate()
    }
  }

  useLayoutEffect(() => {
    inputRef.current?.setSelectionRange(entry.caret, entry.caret)
  }, [entry])

  const edit = (text: string, caret: number, deleting = false) => {
    const complete = deleting ? null : completeKey(text)
    const value = complete?.value ?? text
    setEntry({
      value,
      caret: complete && text.toUpperCase() !== value ? complete.position(caret) : caret,
    })
    setError(null)
  }

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { value, selectionStart } = e.currentTarget
    const input = e.nativeEvent as InputEvent
    edit(value, selectionStart ?? value.length, input.inputType?.startsWith('delete'))
  }

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault()
    const input = e.currentTarget
    const start = input.selectionStart ?? input.value.length
    const end = input.selectionEnd ?? start
    const pasted = e.clipboardData.getData('text/plain').trim()
    if (!pasted) return
    edit(input.value.slice(0, start) + pasted + input.value.slice(end), start + pasted.length)
  }

  if (!isDesktopApp() || !hasChecked) return null

  if (demo) {
    return null
  }

  return (
    <div className="license-activation fixed inset-0 z-[100] flex items-center justify-center bg-paper-shell p-6">
      <div className="license-activation-panel w-full max-w-md bg-paper-elevated border border-ink-hairline shadow-lg p-8 md:p-10 rounded-lg text-ink">
        <div className="mb-8">
          <p className="text-section">Desktop activation</p>
          <h2 className="mt-3 font-serif font-bold text-3xl tracking-tight">
            ColorWizard Pro
          </h2>
          <p className="mt-2 text-sm text-ink-secondary">
            Enter the license key for this Mac.
          </p>
        </div>

        <div className="mb-4">
          <label htmlFor={inputId} className="mb-2 block text-sm font-semibold">
            License key
          </label>
          <input
            id={inputId}
            name="license-key"
            ref={inputRef}
            type="text"
            autoComplete="off"
            value={key}
            onChange={handleChange}
            onPaste={handlePaste}
            onKeyDown={handleKeyDown}
            placeholder="CW-XXXX-XXXX-XXXX"
            spellCheck={false}
            autoCorrect="off"
            aria-describedby={error ? `${inputId}-error` : undefined}
            aria-invalid={Boolean(error)}
            className={`min-h-12 w-full border bg-paper-elevated px-4 py-3 text-center font-mono text-lg tracking-widest text-ink placeholder:text-ink-faint transition-[background-color,border-color,box-shadow] duration-200 focus:outline-none focus:ring-2 focus:ring-subsignal/40 focus:border-subsignal ${
              error ? 'border-danger focus:border-danger focus:ring-danger/40' : 'border-stone-300'
            }`}
            disabled={isValidating}
            autoFocus
          />
          {error && (
            <p id={`${inputId}-error`} className="mt-2 text-sm text-danger">{error}</p>
          )}
        </div>

        <button
          type="button"
          onClick={handleValidate}
          disabled={!key.trim() || isValidating}
          className={`mb-6 min-h-12 w-full border text-xs uppercase tracking-widest font-black transition-[background-color,border-color,color,transform] duration-200 active:scale-[0.985] ${
            !key.trim() || isValidating
              ? 'border-ink-hairline bg-paper-recessed text-ink-muted cursor-not-allowed opacity-60'
              : 'border-ink bg-ink text-paper-elevated hover:bg-transparent hover:text-ink hover:border-ink'
          }`}
        >
          {isValidating ? 'Validating…' : 'Unlock'}
        </button>

        <div className="border-t border-ink-hairline pt-4">
          <p className="text-xs text-ink-muted">
            Activation is stored locally on this Mac.
          </p>
        </div>
      </div>
    </div>
  )
}
