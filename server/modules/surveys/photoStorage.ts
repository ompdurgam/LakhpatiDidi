// Sharded filesystem storage for survey photos (no Base64 blobs in MySQL).
import crypto from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"

import { config } from "../../config.ts"
import { badRequest } from "../../shared/errors.ts"
import { msg } from "../../shared/i18n.ts"

export const PHOTO_KEY_RE = /^[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f-]{36}\.(jpg|png|webp)$/

type PhotoExt = "jpg" | "png" | "webp"

const MIME: Record<PhotoExt, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** Inspects leading magic bytes so spoofed Content-Type headers are rejected. */
export function detectImageExt(buf: Buffer): PhotoExt | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg"
  if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIG)) return "png"
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp"
  }
  return null
}

export const photoUrl = (photoKey: string) => `/api/media/${photoKey}`

/** Returns the browser-ready URL for a stored photo_key, falling back to legacy inline data URLs. */
export function resolveStoredPhoto(photoKey: unknown, legacyPhoto: unknown): string | null {
  if (typeof photoKey === "string" && PHOTO_KEY_RE.test(photoKey)) return photoUrl(photoKey)
  return (legacyPhoto as string | null) ?? null
}

/** Resolves a validated sharded key to an absolute path inside config.photoDir. */
export function resolvePhotoPath(photoKey: string): { filePath: string; mime: string } | null {
  if (!PHOTO_KEY_RE.test(photoKey)) return null
  const ext = photoKey.slice(photoKey.lastIndexOf(".") + 1) as PhotoExt
  const filePath = path.resolve(config.photoDir, photoKey)
  const base = path.resolve(config.photoDir) + path.sep
  if (!filePath.startsWith(base)) return null
  return { filePath, mime: MIME[ext] }
}

/** Validates binary image bytes and persists them to a 2-level sharded directory. */
export async function savePhotoBuffer(buf: Buffer): Promise<{ photoKey: string; url: string }> {
  if (!buf.length) throw badRequest(msg("कृपया मान्य फोटो चुनें"))
  if (buf.length > config.maxPhotoBytes) throw badRequest(msg("फोटो का आकार बहुत बड़ा है"))
  const ext = detectImageExt(buf)
  if (!ext) throw badRequest(msg("अमान्य फोटो प्रारूप"))

  const id = crypto.randomUUID()
  const photoKey = `${id.slice(0, 2)}/${id.slice(2, 4)}/${id}.${ext}`
  const target = path.join(config.photoDir, photoKey)
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.writeFile(target, buf)
  return { photoKey, url: photoUrl(photoKey) }
}
