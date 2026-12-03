const MAX_DIMENSION = 720
const JPEG_QUALITY = 0.8

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result)
      else reject(new Error("Could not read image"))
    }
    reader.onerror = () => reject(new Error("Could not read image"))
    reader.readAsDataURL(file)
  })
}

function drawScaled(source: CanvasImageSource, width: number, height: number): string {
  const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const canvas = document.createElement("canvas")
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas unavailable")
  ctx.drawImage(source, 0, 0, w, h)
  return canvas.toDataURL("image/jpeg", JPEG_QUALITY)
}

/** Reads an image file and downscales it to a compact JPEG data URL for offline & API storage. */
export async function compressImageFile(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Invalid image file")
  const dataUrl = await readAsDataUrl(file)
  if (typeof document === "undefined" || !document.createElement("canvas").getContext("2d")) {
    return dataUrl
  }
  return new Promise((resolve) => {
    const img = new Image()
    const timer = window.setTimeout(() => resolve(dataUrl), 3000)
    const finish = (value: string) => {
      window.clearTimeout(timer)
      resolve(value)
    }
    img.onload = () => {
      try {
        finish(drawScaled(img, img.naturalWidth || img.width, img.naturalHeight || img.height))
      } catch {
        finish(dataUrl)
      }
    }
    img.onerror = () => finish(dataUrl)
    img.src = dataUrl
  })
}

/** Captures the current frame from a live <video> stream as a compact JPEG data URL. */
export function captureVideoFrame(video: HTMLVideoElement): string {
  const width = video.videoWidth || 640
  const height = video.videoHeight || 480
  return drawScaled(video, width, height)
}

export function formatPhotoTimestamp(date = new Date()): string {
  return date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
}
