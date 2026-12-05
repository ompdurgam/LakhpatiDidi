import { type PointerEvent, useEffect, useRef, useState } from "react"

import { Modal } from "@/components/ui/Modal"
import { useTr } from "@/i18n/tr"
import {
  clampCropTransform,
  compressImageBlob,
  cropSourceToBlob,
  type DrawableSource,
  drawCroppedToCanvas,
  loadDrawableSource,
  type RotateDeg,
} from "@/lib/photoCapture"

const BOX_SIZE = 260

/** Interactive square crop, zoom, and 90-degree rotate modal for captured/uploaded Didi photos. */
export function PhotoCropModal({
  sourceBlob,
  onSave,
  onCancel,
  onError,
}: {
  sourceBlob: Blob
  onSave: (cropped: Blob) => void
  onCancel: () => void
  onError: () => void
}) {
  const tr = useTr()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const loadedRef = useRef<DrawableSource | null>(null)
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  )
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [rotateDeg, setRotateDeg] = useState<RotateDeg>(0)
  const [offset, setOffset] = useState({ x: 0, y: 0 })

  useEffect(() => {
    let active = true
    setReady(false)
    setZoom(1)
    setRotateDeg(0)
    setOffset({ x: 0, y: 0 })
    void loadDrawableSource(sourceBlob)
      .then((loaded) => {
        if (!active) {
          loaded.release()
          return
        }
        loadedRef.current?.release()
        loadedRef.current = loaded
        setReady(true)
      })
      .catch(() => {
        if (active) onError()
      })
    return () => {
      active = false
      loadedRef.current?.release()
      loadedRef.current = null
    }
  }, [sourceBlob, onError])

  useEffect(() => {
    const loaded = loadedRef.current
    const canvas = canvasRef.current
    if (!ready || !loaded || !canvas) return
    drawCroppedToCanvas(canvas, loaded.source, loaded.width, loaded.height, BOX_SIZE, {
      zoom,
      offsetX: offset.x,
      offsetY: offset.y,
      rotateDeg,
      boxSize: BOX_SIZE,
    })
  }, [ready, zoom, rotateDeg, offset])

  const updateOffset = (nextX: number, nextY: number, nextZoom = zoom, nextRot = rotateDeg) => {
    const loaded = loadedRef.current
    if (!loaded) return
    const clamped = clampCropTransform(loaded.width, loaded.height, {
      zoom: nextZoom,
      offsetX: nextX,
      offsetY: nextY,
      rotateDeg: nextRot,
      boxSize: BOX_SIZE,
    })
    setOffset({ x: clamped.offsetX, y: clamped.offsetY })
  }

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId)
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: offset.x, origY: offset.y }
  }

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current) return
    updateOffset(
      dragRef.current.origX + (e.clientX - dragRef.current.startX),
      dragRef.current.origY + (e.clientY - dragRef.current.startY),
    )
  }

  const endDrag = () => {
    dragRef.current = null
  }

  const rotate = () => {
    const next = ((rotateDeg + 90) % 360) as RotateDeg
    setRotateDeg(next)
    updateOffset(0, 0, zoom, next)
  }

  const confirmCrop = async () => {
    const loaded = loadedRef.current
    if (!loaded || busy) return
    setBusy(true)
    try {
      const blob = await cropSourceToBlob(loaded.source, loaded.width, loaded.height, {
        zoom,
        offsetX: offset.x,
        offsetY: offset.y,
        rotateDeg,
        boxSize: BOX_SIZE,
      })
      onSave(blob)
    } catch {
      onError()
    } finally {
      setBusy(false)
    }
  }

  const keepFull = async () => {
    if (busy) return
    setBusy(true)
    try {
      onSave(await compressImageBlob(sourceBlob))
    } catch {
      onError()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={tr("फोटो क्रॉप और समायोजित करें")}
      onClose={onCancel}
      className="scheme-consent-modal photo-crop-modal"
      scrimClassName="scheme-consent-scrim"
    >
      <p className="photo-crop-hint">{tr("फोटो को खींचकर फ्रेम में सेट करें")}</p>
      <div className="photo-crop-stage">
        <canvas
          ref={canvasRef}
          width={BOX_SIZE}
          height={BOX_SIZE}
          data-testid="photo-crop-canvas"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        />
        <div className="photo-crop-grid" aria-hidden="true" />
      </div>
      <div className="photo-crop-controls">
        <label>
          <span>{tr("ज़ूम")}</span>
          <input
            type="range"
            min={1}
            max={3}
            step={0.05}
            value={zoom}
            aria-label={tr("ज़ूम")}
            onChange={(e) => {
              const nextZoom = Number(e.target.value)
              setZoom(nextZoom)
              updateOffset(offset.x, offset.y, nextZoom)
            }}
          />
        </label>
        <button type="button" className="secondary" onClick={rotate} disabled={!ready || busy}>
          ↻ {tr("90° घुमाएँ")}
        </button>
      </div>
      <div className="photo-crop-actions">
        <button
          type="button"
          className="primary"
          disabled={!ready || busy}
          onClick={() => void confirmCrop()}
        >
          {tr("क्रॉप कर सहेजें")}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={!ready || busy}
          onClick={() => void keepFull()}
        >
          {tr("पूरा फोटो रखें")}
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={onCancel}>
          {tr("रद्द करें")}
        </button>
      </div>
    </Modal>
  )
}
