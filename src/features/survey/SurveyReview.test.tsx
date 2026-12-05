import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SurveyDraftContext } from "@/components/ui/draft"
import { SurveyReview } from "@/features/survey/SurveyReview"

const mockApi = vi.fn()
vi.mock("@/api/client", () => ({
  api: (...args: unknown[]) => mockApi(...args),
}))

function ReviewHarness({
  onSubmit,
  initialMobile = "9876543210",
}: {
  onSubmit: (method: string) => void
  initialMobile?: string
}) {
  const [photo, setPhoto] = useState("")
  const [photoAt, setPhotoAt] = useState("")
  const [draft] = useState<Record<string, string>>({ "मोबाइल (10 अंक)": initialMobile })
  return (
    <SurveyDraftContext.Provider value={draft}>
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
    </SurveyDraftContext.Provider>
  )
}

describe("SurveyReview photo and OTP consent", () => {
  beforeEach(() => {
    mockApi.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("removes thumbprint, sends/verifies OTP via backend, and unlocks submit with photo", async () => {
    mockApi
      .mockResolvedValueOnce({ maskedMobile: "98••• ••210", devOtp: "654321" })
      .mockResolvedValueOnce({ verified: true, maskedMobile: "98••• ••210" })

    const onSubmit = vi.fn()
    const { container } = render(<ReviewHarness onSubmit={onSubmit} />)

    expect(screen.queryByText(/अंगूठा/)).not.toBeInTheDocument()

    const input = screen.getByTestId("didi-photo-input") as HTMLInputElement
    const clickSpy = vi.spyOn(input, "click")
    fireEvent.click(screen.getByRole("button", { name: /दीदी फोटो कैप्चर करें/ }))
    expect(clickSpy).toHaveBeenCalledTimes(1)

    const file = new File(["fake-image"], "didi.jpg", { type: "image/jpeg" })
    fireEvent.change(input, { target: { files: [file] } })

    await waitFor(() =>
      expect(container.querySelector("img.didi-photo-thumb")).toHaveAttribute(
        "src",
        expect.stringMatching(/^(data:image\/jpeg;base64,|blob:)/),
      ),
    )

    fireEvent.click(screen.getByRole("button", { name: "OTP भेजें" }))
    await waitFor(() => expect(screen.getByText("654321")).toBeInTheDocument())
    expect(mockApi).toHaveBeenCalledWith("/surveys/consent/otp", { body: { mobile: "9876543210" } })

    const boxes = container.querySelectorAll<HTMLInputElement>(".otp-boxes input")
    "654321".split("").forEach((digit, i) => {
      fireEvent.change(boxes[i], { target: { value: digit } })
    })

    await waitFor(() => expect(screen.getByText("OTP सत्यापित")).toBeInTheDocument())
    expect(mockApi).toHaveBeenCalledWith("/surveys/consent/verify", {
      body: { mobile: "9876543210", otp: "654321" },
    })

    fireEvent.click(container.querySelector<HTMLInputElement>(".surveyor-declaration input")!)
    const submit = screen.getByRole("button", { name: /सर्वे जमा करें/ })
    expect(submit).toBeEnabled()
    fireEvent.click(submit)
    expect(onSubmit).toHaveBeenCalledWith("OTP")
  })

  it("shows an error if a non-image file is chosen or OTP verification fails", async () => {
    mockApi
      .mockResolvedValueOnce({ maskedMobile: "98••• ••210" })
      .mockRejectedValueOnce(new Error("गलत OTP। 4 प्रयास शेष।"))

    const { container } = render(<ReviewHarness onSubmit={() => {}} />)
    const input = screen.getByTestId("didi-photo-input")
    const bad = new File(["not-image"], "doc.txt", { type: "text/plain" })
    fireEvent.change(input, { target: { files: [bad] } })

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("कृपया मान्य फोटो चुनें"),
    )

    fireEvent.click(screen.getByRole("button", { name: "OTP भेजें" }))
    await waitFor(() => expect(container.querySelectorAll(".otp-boxes input")).toHaveLength(6))

    const boxes = container.querySelectorAll<HTMLInputElement>(".otp-boxes input")
    "111111".split("").forEach((digit, i) => {
      fireEvent.change(boxes[i], { target: { value: digit } })
    })

    await waitFor(() =>
      expect(screen.getByText("गलत OTP। 4 प्रयास शेष।")).toHaveAttribute("role", "alert"),
    )
    expect(screen.getByRole("button", { name: /सर्वे जमा करें/ })).toBeDisabled()
  })
})
