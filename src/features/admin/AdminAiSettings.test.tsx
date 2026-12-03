import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { AdminAiSettings } from "@/features/admin/AdminAiSettings"

const mockApi = vi.fn()
const initial = {
  provider: "local",
  model: "llama3.2:3b",
  localEndpoint: "http://127.0.0.1:11434",
  enabled: true,
  hasApiKey: false,
  apiKeySource: "none",
  maskedApiKey: null,
  defaults: {
    local: "llama3.2:3b",
    claude: "claude-sonnet-4-20250514",
    gemini: "gemini-2.5-flash",
  },
}

vi.mock("@/api/client", () => ({
  api: (...args: unknown[]) => mockApi(...args),
}))
vi.mock("@/api/hooks", () => ({
  useResource: () => ({ data: initial, setData: vi.fn() }),
}))

describe("AdminAiSettings", () => {
  beforeEach(() => {
    mockApi.mockReset()
  })

  it("lets admin switch between Local, Claude, and Gemini, save, and test connection", async () => {
    const onNotify = vi.fn()
    mockApi
      .mockResolvedValueOnce({ ok: true, message: "Connected successfully" })
      .mockResolvedValueOnce({
        settings: { ...initial, provider: "gemini", model: "gemini-2.5-flash" },
        message: "AI प्रदाता सेटिंग सहेजी गई",
      })

    render(<AdminAiSettings onNotify={onNotify} />)

    fireEvent.click(screen.getByRole("button", { name: /Gemini API/ }))
    fireEvent.change(screen.getByPlaceholderText("नई API कुंजी दर्ज करें"), {
      target: { value: "gem-test-key" },
    })

    fireEvent.click(screen.getByRole("button", { name: "कनेक्शन जाँचें" }))
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Connected successfully"),
    )
    expect(mockApi).toHaveBeenCalledWith("/ai-settings/test", {
      body: {
        provider: "gemini",
        model: "gemini-2.5-flash",
        localEndpoint: "http://127.0.0.1:11434",
        apiKey: "gem-test-key",
      },
    })

    fireEvent.click(screen.getByRole("button", { name: "AI सेटिंग सहेजें" }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith("AI प्रदाता सेटिंग सहेजी गई"))
    expect(mockApi).toHaveBeenLastCalledWith("/ai-settings", {
      method: "PUT",
      body: expect.objectContaining({
        provider: "gemini",
        model: "gemini-2.5-flash",
        apiKey: "gem-test-key",
        enabled: true,
      }),
    })
  })
})
