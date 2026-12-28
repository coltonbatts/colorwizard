import { useEffect, useRef, useState } from 'react'
import { balance } from '@/lib/paint/doctor'
import s from './doctor.module.css'

export default function Sampler({
  confirmUnchanged = false,
  title,
  value,
  save,
  close,
}: {
  confirmUnchanged?: boolean
  title: string
  value: string
  save: (v: string) => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [live, setLive] = useState(false)
  const [photo, setPhoto] = useState(false)
  const [hex, setHex] = useState(value)
  const [gray, setGray] = useState<number[] | null>(null)
  const [neutral, setNeutral] = useState(false)
  const [message, setMessage] = useState('')
  const [confirm, setConfirm] = useState(false)
  const unchanged =
    confirmUnchanged && hex.toLowerCase() === value.toLowerCase()
  useEffect(() => setConfirm(false), [hex])
  const [picked, setPicked] = useState(true)
  useEffect(() => {
    dialog.current?.showModal()
    const v = video.current!
    return () => {
      ;(v.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop())
    }
  }, [])
  async function camera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      })
      if (!video.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      video.current.srcObject = stream
      setLive(true)
      setMessage('')
    } catch {
      setMessage('Camera unavailable. Allow camera access or open a photo.')
    }
  }
  function draw(
    img: HTMLVideoElement | HTMLImageElement,
    w: number,
    h: number,
  ) {
    if (!w || !h || !canvas.current) return
    const c = canvas.current,
      k = Math.min(1, 1800 / Math.max(w, h))
    c.width = Math.max(1, w * k)
    c.height = Math.max(1, h * k)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    setPhoto(true)
    setLive(false)
    setGray(null)
    setNeutral(false)
    setPicked(false)
    setMessage('')
    ;(video.current?.srcObject as MediaStream | null)
      ?.getTracks()
      .forEach((t) => t.stop())
  }
  const valid = /^#[0-9a-f]{6}$/i.test(hex)
  return (
    <dialog className={s.dialog} ref={dialog} onCancel={close}>
      <div className={s.row}>
        <h2>{title}</h2>
        <button onClick={close}>Cancel</button>
      </div>
      <div className={s.row}>
        <label className={s.file}>
          Open photo
          <input
            type="file"
            accept="image/*"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (!file) return
              const img = new Image()
              img.onload = () => {
                URL.revokeObjectURL(img.src)
                draw(img, img.naturalWidth, img.naturalHeight)
              }
              img.onerror = () => {
                URL.revokeObjectURL(img.src)
                setMessage('Cannot read photo. Try JPEG or PNG.')
              }
              img.src = URL.createObjectURL(file)
              e.target.value = ''
            }}
          />
        </label>
        {live ? (
          <button
            onClick={() => {
              const v = video.current!
              draw(v, v.videoWidth, v.videoHeight)
            }}
          >
            Capture frame
          </button>
        ) : (
          <button onClick={camera}>Use camera</button>
        )}
      </div>
      <video autoPlay muted playsInline ref={video} hidden={!live} />
      <canvas
        hidden={!photo || live}
        ref={canvas}
        onClick={(e) => {
          const c = e.currentTarget,
            r = c.getBoundingClientRect()
          const x = Math.max(
            0,
            Math.floor(((e.clientX - r.left) * c.width) / r.width) - 2,
          )
          const y = Math.max(
            0,
            Math.floor(((e.clientY - r.top) * c.height) / r.height) - 2,
          )
          const data = c
            .getContext('2d')!
            .getImageData(
              x,
              y,
              Math.min(5, c.width - x),
              Math.min(5, c.height - y),
            ).data
          const rgb = [0, 0, 0]
          let n = 0
          for (let i = 0; i < data.length; i += 4)
            if (data[i + 3] > 200) {
              n++
              for (let j = 0; j < 3; j++) rgb[j] += data[i + j]
            }
          if (!n) {
            setMessage('Choose an opaque area.')
            return
          }
          const avg = rgb.map((v) => v / n)
          if (neutral) {
            if (Math.min(...avg) < 35 || Math.max(...avg) > 230) {
              setMessage('Choose a mid-gray area away from glare.')
              return
            }
            setGray(avg)
            setNeutral(false)
            setPicked(false)
            setMessage('Gray balanced. Now tap the paint.')
            return
          }
          setHex(balance(avg, gray))
          setPicked(true)
          setMessage(
            Math.max(...avg) > 248 || Math.min(...avg) < 6
              ? 'Low confidence · possible glare or shadow.'
              : gray
                ? 'Gray balanced · still approximate.'
                : 'Uncalibrated photo · approximate.',
          )
        }}
      />
      {photo && !live ? (
        <>
          <p>
            {neutral
              ? 'Tap a neutral gray card in this photo.'
              : 'Tap the photo to sample a color.'}
          </p>
          <button
            onClick={() => {
              setNeutral(!neutral)
              setMessage('')
            }}
          >
            {neutral ? 'Cancel calibration' : 'Set gray point'}
          </button>
        </>
      ) : (
        <p>Use even light and avoid reflections. Photos stay on this device.</p>
      )}
      <p role="status">{message}</p>
      <div className={s.row}>
        <input
          aria-label="Color picker"
          type="color"
          value={valid ? hex : '#000000'}
          onChange={(e) => {
            setHex(e.target.value)
            setPicked(true)
            setMessage('')
          }}
        />
        <input
          aria-label="Hex color"
          value={hex}
          onChange={(e) => {
            setHex(e.target.value)
            setPicked(true)
            setMessage('')
          }}
        />
        <button
          className={s.primary}
          disabled={!valid || !picked || neutral || live}
          onClick={() =>
            unchanged && !confirm ? setConfirm(true) : save(hex.toUpperCase())
          }
        >
          {unchanged && confirm ? 'Confirm same color' : 'Use color'}
        </button>
      </div>
    </dialog>
  )
}
