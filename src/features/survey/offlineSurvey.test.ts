import { beforeEach, describe, expect, it, vi } from "vitest"

const post = vi.fn()
const uploadBinary = vi.fn()
vi.mock("@/api/client", () => {
  class ApiError extends Error {
    status: number
    constructor(status: number, message: string) {
      super(message)
      this.status = status
    }
  }
  return {
    ApiError,
    api: (...args: unknown[]) => post(...args),
    uploadBinary: (...args: unknown[]) => uploadBinary(...args),
  }
})

const { ApiError } = await import("@/api/client")
const {
  clearDraft,
  flushOutbox,
  loadDraft,
  queueSurvey,
  readOutbox,
  resetOfflineStoreForTest,
  saveDraft,
} = await import("./offlineSurvey")

describe("offline surveys", () => {
  beforeEach(() => {
    resetOfflineStoreForTest()
    post.mockReset()
    uploadBinary.mockReset()
  })

  it("keeps a draft per household until it is cleared", async () => {
    const photoBlob = new Blob(["jpg"], { type: "image/jpeg" })
    await saveDraft("HH-1", {
      responses: { आयु: "34" },
      incomeEntries: [],
      step: 3,
      livelihoods: ["E"],
      photoBlob,
      savedAt: "2026-11-12T10:00:00Z",
    })
    const loaded = await loadDraft("HH-1")
    expect(loaded?.step).toBe(3)
    expect(loaded?.photoBlob).toBe(photoBlob)
    expect(await loadDraft("HH-2")).toBeNull()
    await clearDraft("HH-1")
    expect(await loadDraft("HH-1")).toBeNull()
  })

  it("uploads photo once, caches photoKey, and sends survey when online", async () => {
    const blob = new Blob(["img-bytes"], { type: "image/jpeg" })
    await queueSurvey("रीना", { householdCode: "HH-1" }, blob)

    // Photo succeeds, survey submission drops offline: photoKey must be cached so retry skips re-upload.
    uploadBinary.mockResolvedValueOnce({
      photoKey: "ab/cd/1234.jpg",
      url: "/api/media/ab/cd/1234.jpg",
    })
    post.mockRejectedValueOnce(new ApiError(0, "offline"))
    expect(await flushOutbox()).toBe(0)
    expect(readOutbox()).toHaveLength(1)
    expect(readOutbox()[0].photoKey).toBe("ab/cd/1234.jpg")
    expect(readOutbox()[0].photoBlob).toBeUndefined()

    post.mockResolvedValueOnce({ hhCode: "HH-1" })
    expect(await flushOutbox()).toBe(1)
    expect(uploadBinary).toHaveBeenCalledTimes(1)
    expect(post).toHaveBeenLastCalledWith("/surveys", {
      body: { householdCode: "HH-1", photoKey: "ab/cd/1234.jpg" },
    })
    expect(readOutbox()).toHaveLength(0)
  })

  it("keeps a survey the server refused, with the reason, instead of retrying it", async () => {
    await queueSurvey("रीना", { householdCode: "HH-1" })
    post.mockRejectedValueOnce(new ApiError(400, "गाँव चुनें"))
    await flushOutbox()
    expect(readOutbox()[0].error).toBe("गाँव चुनें")
    await flushOutbox()
    expect(post).toHaveBeenCalledTimes(1)
  })
})
