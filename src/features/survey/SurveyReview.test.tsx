import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"

import { SurveyReview } from "@/features/survey/SurveyReview"

function ReviewHarness({ onSubmit }: { onSubmit: (method: string) => void }) {
  const [photo, setPhoto] = useState("")
  const [photoAt, setPhotoAt] = useState("")
  return (
    <SurveyReview
      sections={["A पहचान", "B आय"]}
      isApplicable={() => true}
      setStep={() => {}}
      incomeEntries={[{ name: "फसल/खेती", months: ["Q2"], gross: 50000, cost: 10000 }]}
      photo={photo}
      photoAt={photoAt}
      onPhotoChange={(nextPhoto, nextAt) => {
        setPhoto(nextPhoto)
        setPhotoAt(nextAt)
      }}
      onSubmit={onSubmit}
    />
  )
}

describe("SurveyReview photo capture", () => {
  it("opens file capture on tap, previews captured image, and unlocks submit", async () => {
    const onSubmit = vi.fn()
    const { container } = render(<ReviewHarness onSubmit={onSubmit} />)

    const input = screen.getByTestId("didi-photo-input") as HTMLInputElement
    const clickSpy = vi.spyOn(input, "click")
    fireEvent.click(screen.getByRole("button", { name: /दीदी फोटो कैप्चर करें/ }))
    expect(clickSpy).toHaveBeenCalledTimes(1)

    const file = new File(["fake-image"], "didi.jpg", { type: "image/jpeg" })
    fireEvent.change(input, { target: { files: [file] } })

    await waitFor(() =>
      expect(container.querySelector("img.didi-photo-thumb")).toHaveAttribute(
        "src",
        expect.stringMatching(/^data:image\/jpeg;base64,/),
      ),
    )

    for (const box of container.querySelectorAll<HTMLInputElement>(".otp-boxes input")) {
      fireEvent.change(box, { target: { value: "1" } })
    }
    fireEvent.click(container.querySelector<HTMLInputElement>(".surveyor-declaration input")!)
    const submit = screen.getByRole("button", { name: /सर्वे जमा करें/ })
    expect(submit).toBeEnabled()
    fireEvent.click(submit)
    expect(onSubmit).toHaveBeenCalledWith("OTP")
  })

  it("shows an error if a non-image file is chosen", async () => {
    render(<ReviewHarness onSubmit={() => {}} />)
    const input = screen.getByTestId("didi-photo-input")
    const bad = new File(["not-image"], "doc.txt", { type: "text/plain" })
    fireEvent.change(input, { target: { files: [bad] } })

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("कृपया मान्य फोटो चुनें"),
    )
  })
})
