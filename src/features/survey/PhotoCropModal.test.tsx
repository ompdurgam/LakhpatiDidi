import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import * as photoCapture from "@/lib/photoCapture"

import { PhotoCropModal } from "./PhotoCropModal"

describe("clampCropTransform", () => {
  it("clamps pan offsets to keep the crop frame covered across rotations", () => {
    // 1200x600 landscape at 1x inside 260px box: scale = 260/600, effW*scale = 520 -> maxX = 130, maxY = 0
    expect(
      photoCapture.clampCropTransform(1200, 600, {
        zoom: 1,
        offsetX: 500,
        offsetY: 80,
        rotateDeg: 0,
        boxSize: 260,
      }),
    ).toMatchObject({ offsetX: 130, offsetY: 0 })

    // Rotated 90 deg becomes 600x1200 portrait -> maxX = 0, maxY = 130
    expect(
      photoCapture.clampCropTransform(1200, 600, {
        zoom: 1,
        offsetX: 80,
        offsetY: -500,
        rotateDeg: 90,
        boxSize: 260,
      }),
    ).toMatchObject({ offsetX: 0, offsetY: -130 })
  })
})

describe("PhotoCropModal", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it("loads image, rotates 90°, zooms, and saves cropped blob", async () => {
    const release = vi.fn()
    vi.spyOn(photoCapture, "loadDrawableSource").mockResolvedValue({
      source: {} as CanvasImageSource,
      width: 1200,
      height: 800,
      release,
    })
    const drawSpy = vi.spyOn(photoCapture, "drawCroppedToCanvas").mockImplementation(() => {})
    const croppedBlob = new Blob(["cropped"], { type: "image/jpeg" })
    const cropSpy = vi.spyOn(photoCapture, "cropSourceToBlob").mockResolvedValue(croppedBlob)

    const onSave = vi.fn()
    render(
      <PhotoCropModal
        sourceBlob={new Blob(["raw"], { type: "image/jpeg" })}
        onSave={onSave}
        onCancel={() => {}}
        onError={() => {}}
      />,
    )

    const saveBtn = await screen.findByRole("button", { name: "क्रॉप कर सहेजें" })
    await waitFor(() => expect(saveBtn).toBeEnabled())

    fireEvent.change(screen.getByLabelText("ज़ूम"), { target: { value: "2" } })
    fireEvent.click(screen.getByRole("button", { name: /90° घुमाएँ/ }))
    fireEvent.click(saveBtn)

    await waitFor(() => expect(onSave).toHaveBeenCalledWith(croppedBlob))
    expect(cropSpy).toHaveBeenCalledWith(
      expect.anything(),
      1200,
      800,
      expect.objectContaining({ zoom: 2, rotateDeg: 90 }),
    )
    expect(drawSpy).toHaveBeenCalled()
  })

  it("supports keeping the full photo without cropping", async () => {
    vi.spyOn(photoCapture, "loadDrawableSource").mockResolvedValue({
      source: {} as CanvasImageSource,
      width: 800,
      height: 600,
      release: () => {},
    })
    vi.spyOn(photoCapture, "drawCroppedToCanvas").mockImplementation(() => {})
    const fullBlob = new Blob(["full"], { type: "image/jpeg" })
    vi.spyOn(photoCapture, "compressImageBlob").mockResolvedValue(fullBlob)

    const onSave = vi.fn()
    render(
      <PhotoCropModal
        sourceBlob={new Blob(["raw"], { type: "image/jpeg" })}
        onSave={onSave}
        onCancel={() => {}}
        onError={() => {}}
      />,
    )

    const keepBtn = await screen.findByRole("button", { name: "पूरा फोटो रखें" })
    await waitFor(() => expect(keepBtn).toBeEnabled())
    fireEvent.click(keepBtn)

    await waitFor(() => expect(onSave).toHaveBeenCalledWith(fullBlob))
  })
})
