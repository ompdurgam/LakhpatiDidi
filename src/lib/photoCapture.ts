const MAX_DIMENSION = 600
const JPEG_QUALITY = 0.72
const MAX_PHOTO_BYTES = 180_000
const DECODE_TIMEOUT_MS = 5000

export type RotateDeg = 0 | 90 | 180 | 270

export type CropTransform = {
  zoom: number
  offsetX: number
  offsetY: number
  rotateDeg: RotateDeg
  boxSize: number
}

export const isCanvasSupported = () =>
  typeof document !== "undefined" && Boolean(document.createElement("canvas").getContext("2d"))

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result)
      else reject(new Error("Could not read image"))
    }
    reader.onerror = () => reject(new Error("Could not read image"))
    reader.readAsDataURL(blob)
  })
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob === "function") {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode image"))),
        "image/jpeg",
        quality,
      )
      return
    }
    try {
      const dataUrl = canvas.toDataURL("image/jpeg", quality)
      const [, base64 = ""] = dataUrl.split(",")
      const bin = atob(base64)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
      resolve(new Blob([bytes], { type: "image/jpeg" }))
    } catch {
      reject(new Error("Could not encode image"))
    }
  })
}

async function encodeCanvasUnderLimit(canvas: HTMLCanvasElement): Promise<Blob> {
  let lastBlob: Blob | null = null
  for (const quality of [0.78, 0.65, 0.54]) {
    lastBlob = await canvasToJpegBlob(canvas, quality)
    if (lastBlob.size <= MAX_PHOTO_BYTES) return lastBlob
  }
  return lastBlob!
}

async function drawScaledBlob(
  source: CanvasImageSource,
  width: number,
  height: number,
): Promise<Blob> {
  const attempts: [number, number][] = [
    [MAX_DIMENSION, JPEG_QUALITY],
    [MAX_DIMENSION, 0.58],
    [480, 0.55],
  ]
  const canvas = document.createElement("canvas")
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas unavailable")

  let lastBlob: Blob | null = null
  for (const [maxDim, quality] of attempts) {
    const scale = Math.min(1, maxDim / Math.max(width, height))
    const w = Math.max(1, Math.round(width * scale))
    const h = Math.max(1, Math.round(height * scale))
    canvas.width = w
    canvas.height = h
    ctx.drawImage(source, 0, 0, w, h)
    lastBlob = await canvasToJpegBlob(canvas, quality)
    if (lastBlob.size <= MAX_PHOTO_BYTES) return lastBlob
  }
  return lastBlob!
}

function loadImageElement(file: Blob): Promise<{ img: HTMLImageElement; revoke: () => void }> {
  return new Promise((resolve, reject) => {
    const hasObjectUrl = typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
    const srcPromise = hasObjectUrl
      ? Promise.resolve({ src: URL.createObjectURL(file), revoke: () => URL.revokeObjectURL(src) })
      : blobToDataUrl(file).then((src) => ({ src, revoke: () => {} }))

    let src = ""
    let revoke = () => {}
    void srcPromise
      .then((res) => {
        src = res.src
        revoke = res.revoke
        const img = new Image()
        const timer = window.setTimeout(() => {
          revoke()
          reject(new Error("Image decode timeout"))
        }, DECODE_TIMEOUT_MS)
        img.onload = () => {
          window.clearTimeout(timer)
          resolve({ img, revoke })
        }
        img.onerror = () => {
          window.clearTimeout(timer)
          revoke()
          reject(new Error("Invalid image file"))
        }
        img.src = src
      })
      .catch(reject)
  })
}

export type DrawableSource = {
  source: CanvasImageSource
  width: number
  height: number
  release: () => void
}

/** Decodes an image Blob/File into a reusable CanvasImageSource with explicit cleanup. */
export async function loadDrawableSource(file: Blob): Promise<DrawableSource> {
  if (file.type && !file.type.startsWith("image/")) throw new Error("Invalid image file")
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file)
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      release: () => bitmap.close?.(),
    }
  }
  const { img, revoke } = await loadImageElement(file)
  return {
    source: img,
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    release: revoke,
  }
}

/** Clamps pan offsets so the rotated & zoomed image always covers the square crop box. */
export function clampCropTransform(
  width: number,
  height: number,
  transform: CropTransform,
): { offsetX: number; offsetY: number; scale: number } {
  const effW = transform.rotateDeg % 180 === 0 ? width : height
  const effH = transform.rotateDeg % 180 === 0 ? height : width
  const zoom = Math.max(1, Math.min(3, transform.zoom))
  const box = Math.max(1, transform.boxSize)
  const scale = (box / Math.max(1, Math.min(effW, effH))) * zoom
  const maxX = Math.max(0, (effW * scale - box) / 2)
  const maxY = Math.max(0, (effH * scale - box) / 2)
  return {
    offsetX: Math.max(-maxX, Math.min(maxX, transform.offsetX)),
    offsetY: Math.max(-maxY, Math.min(maxY, transform.offsetY)),
    scale,
  }
}

/** Draws the transformed image into a square canvas (used for both live preview and final crop export). */
export function drawCroppedToCanvas(
  canvas: HTMLCanvasElement,
  source: CanvasImageSource,
  width: number,
  height: number,
  targetSize: number,
  transform: CropTransform,
) {
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas unavailable")
  const { offsetX, offsetY, scale } = clampCropTransform(width, height, transform)
  const ratio = targetSize / Math.max(1, transform.boxSize)
  const outScale = scale * ratio
  canvas.width = targetSize
  canvas.height = targetSize
  ctx.clearRect(0, 0, targetSize, targetSize)
  ctx.save()
  ctx.translate(targetSize / 2 + offsetX * ratio, targetSize / 2 + offsetY * ratio)
  ctx.rotate((transform.rotateDeg * Math.PI) / 180)
  ctx.drawImage(
    source,
    (-width * outScale) / 2,
    (-height * outScale) / 2,
    width * outScale,
    height * outScale,
  )
  ctx.restore()
}

/** Renders the cropped & rotated square region into a compact JPEG Blob (<= 180 KB). */
export async function cropSourceToBlob(
  source: CanvasImageSource,
  width: number,
  height: number,
  transform: CropTransform,
): Promise<Blob> {
  const canvas = document.createElement("canvas")
  drawCroppedToCanvas(canvas, source, width, height, MAX_DIMENSION, transform)
  return encodeCanvasUnderLimit(canvas)
}

/** Captures a live <video> frame at native resolution into a Blob so it can be cropped cleanly. */
export async function captureVideoRawBlob(video: HTMLVideoElement): Promise<Blob> {
  const width = video.videoWidth || 640
  const height = video.videoHeight || 480
  const canvas = document.createElement("canvas")
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas unavailable")
  canvas.width = width
  canvas.height = height
  ctx.drawImage(video, 0, 0, width, height)
  return canvasToJpegBlob(canvas, 0.9)
}

/** Reads an image file and downscales it to a compact binary JPEG Blob (never returns raw multi-MB files). */
export async function compressImageBlob(file: Blob): Promise<Blob> {
  if (file.type && !file.type.startsWith("image/")) throw new Error("Invalid image file")
  if (!isCanvasSupported()) {
    if (file.size <= MAX_PHOTO_BYTES) return file
    throw new Error("Canvas unavailable for oversized image")
  }
  const loaded = await loadDrawableSource(file)
  try {
    return await drawScaledBlob(loaded.source, loaded.width, loaded.height)
  } finally {
    loaded.release()
  }
}

/** Captures the current frame from a live <video> stream as a compact binary JPEG Blob. */
export async function captureVideoBlob(video: HTMLVideoElement): Promise<Blob> {
  const width = video.videoWidth || 640
  const height = video.videoHeight || 480
  return drawScaledBlob(video, width, height)
}

/** Creates a lightweight preview URL for a Blob (falls back to data URL in environments without createObjectURL). */
export async function createPreviewUrl(blob: Blob): Promise<string> {
  if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    return URL.createObjectURL(blob)
  }
  return blobToDataUrl(blob)
}

/** Reads an image file and downscales it to a compact JPEG data URL (used for inline AI photo checks). */
export async function compressImageFile(file: File): Promise<string> {
  return blobToDataUrl(await compressImageBlob(file))
}

export function formatPhotoTimestamp(date = new Date()): string {
  return date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
}
