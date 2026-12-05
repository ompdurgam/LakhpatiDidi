const MAX_DIMENSION = 600
const JPEG_QUALITY = 0.72
const MAX_PHOTO_BYTES = 180_000
const DECODE_TIMEOUT_MS = 5000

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

function loadImageElement(file: File): Promise<{ img: HTMLImageElement; revoke: () => void }> {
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

/** Reads an image file and downscales it to a compact binary JPEG Blob (never returns raw multi-MB files). */
export async function compressImageBlob(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) throw new Error("Invalid image file")
  if (typeof document === "undefined" || !document.createElement("canvas").getContext("2d")) {
    if (file.size <= MAX_PHOTO_BYTES) return file
    throw new Error("Canvas unavailable for oversized image")
  }
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file)
    try {
      return await drawScaledBlob(bitmap, bitmap.width, bitmap.height)
    } finally {
      bitmap.close?.()
    }
  }
  const { img, revoke } = await loadImageElement(file)
  try {
    return await drawScaledBlob(img, img.naturalWidth || img.width, img.naturalHeight || img.height)
  } finally {
    revoke()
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
