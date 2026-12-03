import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { DidiHelp } from "@/features/didi/DidiHelp"

const mockApi = vi.fn()
const mockProfile = {
  profile: { name: "सुनीता कश्यप" },
  meter: { income: 78500, target: 100000, remaining: 21500, percent: 79, activeSources: 3 },
}

vi.mock("@/api/client", () => ({
  api: (...args: unknown[]) => mockApi(...args),
}))
vi.mock("@/features/didi/useDidi", () => ({
  useDidi: () => ({ data: mockProfile, isLoading: false, error: null }),
}))

describe("DidiHelp", () => {
  beforeEach(() => {
    mockApi.mockReset()
  })

  it("answers quick-tap questions and custom questions from /didi/me/help", async () => {
    mockApi
      .mockResolvedValueOnce({
        provider: "gemini",
        model: "gemini-2.5-flash",
        answer: "आपके लिए PMMSY – तालाब (+₹48,000/वर्ष) सबसे उपयुक्त है।",
        suggestions: ["आवेदन कैसे करें?"],
      })
      .mockResolvedValueOnce({
        provider: "fallback",
        model: "profile-summary",
        answer: "आपकी आय ₹78,500 है।",
        suggestions: [],
      })

    render(<DidiHelp />)

    fireEvent.click(screen.getByRole("button", { name: "मुझे कौन सी योजना मिल सकती है?" }))
    await waitFor(() =>
      expect(
        screen.getByText("आपके लिए PMMSY – तालाब (+₹48,000/वर्ष) सबसे उपयुक्त है।"),
      ).toBeInTheDocument(),
    )
    expect(screen.getByText(/GEMINI • gemini-2\.5-flash/)).toBeInTheDocument()
    expect(mockApi).toHaveBeenCalledWith("/didi/me/help", {
      body: { question: "मुझे कौन सी योजना मिल सकती है?", history: [] },
    })

    fireEvent.change(screen.getByPlaceholderText("यहाँ अपना प्रश्न लिखें…"), {
      target: { value: "मेरी आय कितनी है?" },
    })
    fireEvent.click(screen.getByRole("button", { name: "पूछें" }))

    await waitFor(() => expect(screen.getByText("आपकी आय ₹78,500 है।")).toBeInTheDocument())
    expect(screen.getByText(/सहायक सारांश • profile-summary/)).toBeInTheDocument()
  })
})
