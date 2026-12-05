import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"

import { config } from "../../config.ts"
import {
  detectImageExt,
  resolvePhotoPath,
  resolveStoredPhoto,
  savePhotoBuffer,
} from "./photoStorage.ts"

describe("photoStorage", () => {
  const created: string[] = []

  afterAll(async () => {
    await Promise.all(created.map((p) => fs.rm(p, { force: true }).catch(() => undefined)))
  })

  it("detects valid JPEG, PNG, and WebP magic bytes and rejects non-images", () => {
    expect(detectImageExt(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpg")
    expect(detectImageExt(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(
      "png",
    )
    expect(detectImageExt(Buffer.from("RIFF1234WEBP", "ascii"))).toBe("webp")
    expect(detectImageExt(Buffer.from("not-an-image"))).toBeNull()
  })

  it("writes a sharded photo and resolves it safely", async () => {
    const originalDir = config.photoDir
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "ld-photos-"))
    ;(config as { photoDir: string }).photoDir = tmp
    try {
      const saved = await savePhotoBuffer(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]))
      expect(saved.photoKey).toMatch(/^[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f-]{36}\.jpg$/)
      expect(saved.url).toBe(`/api/media/${saved.photoKey}`)
      const resolved = resolvePhotoPath(saved.photoKey)
      expect(resolved?.mime).toBe("image/jpeg")
      expect(resolved?.filePath.startsWith(tmp)).toBe(true)
      created.push(tmp)
    } finally {
      ;(config as { photoDir: string }).photoDir = originalDir
    }
  })

  it("rejects path traversal and invalid keys", () => {
    expect(resolvePhotoPath("../../etc/passwd")).toBeNull()
    expect(resolvePhotoPath("aa/bb/not-a-uuid.jpg")).toBeNull()
  })

  it("prefers photoKey URL over legacy inline data URL", () => {
    const key = "ab/cd/12345678-1234-4123-8123-1234567890ab.jpg"
    expect(resolveStoredPhoto(key, "data:image/jpeg;base64,abc")).toBe(`/api/media/${key}`)
    expect(resolveStoredPhoto(null, "data:image/jpeg;base64,abc")).toBe(
      "data:image/jpeg;base64,abc",
    )
    expect(resolveStoredPhoto(null, null)).toBeNull()
  })
})
