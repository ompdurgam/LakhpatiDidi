import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { AdminSchemes, type Scheme } from "@/features/admin/AdminSchemes"

const mockApi = vi.fn()
const sampleScheme: Scheme = {
  code: "FISH_OWNPOND",
  name: "निजी भूमि तालाब",
  nameHi: "निजी भूमि तालाब",
  nameEn: "Own-land pond",
  department: "मत्स्य विभाग",
  departmentCode: "FISH",
  category: "livelihood",
  maxProjectCost: 200000,
  subsidyPercent: 60,
  slaDays: 15,
  active: true,
  applications: 0,
}
let schemesState: Scheme[] = [sampleScheme]
const setData = vi.fn((next: Scheme[]) => {
  schemesState = next
})

vi.mock("@/api/client", () => ({
  api: (...args: unknown[]) => mockApi(...args),
}))
vi.mock("@/api/hooks", () => ({
  useResource: (path: string) =>
    path === "/meta"
      ? { data: { departments: [{ code: "FISH", name: "मत्स्य विभाग" }] }, loading: false }
      : { data: schemesState, setData, loading: false, error: "" },
}))

describe("AdminSchemes", () => {
  beforeEach(() => {
    mockApi.mockReset()
    setData.mockClear()
    schemesState = [sampleScheme]
  })

  it("supports editing, adding, and removing schemes", async () => {
    const onNotify = vi.fn()
    mockApi
      .mockResolvedValueOnce({
        scheme: { ...sampleScheme, slaDays: 20 },
        message: "योजना मास्टर सुरक्षित हुआ",
      })
      .mockResolvedValueOnce({
        scheme: {
          ...sampleScheme,
          code: "FISH_CAGE",
          name: "केज कल्चर",
          nameHi: "केज कल्चर",
          nameEn: "Cage culture",
        },
        message: "नई योजना जोड़ी गई",
      })
      .mockResolvedValueOnce({ deleted: true, message: "योजना हटाई गई" })

    render(<AdminSchemes onNotify={onNotify} />)

    // Edit existing scheme
    const slaInput = screen.getByLabelText("SLA दिन")
    fireEvent.change(slaInput, { target: { value: "20" } })
    fireEvent.click(screen.getByRole("button", { name: "योजना सुरक्षित करें" }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith("योजना मास्टर सुरक्षित हुआ"))
    expect(mockApi).toHaveBeenCalledWith("/schemes/FISH_OWNPOND", {
      method: "PUT",
      body: expect.objectContaining({ slaDays: 20 }),
    })

    // Add a new scheme
    fireEvent.click(screen.getByRole("button", { name: /नई योजना/ }))
    fireEvent.change(screen.getByPlaceholderText("FISH_NEW_SCHEME"), {
      target: { value: "fish_cage" },
    })
    fireEvent.change(screen.getByLabelText("योजना नाम (हिंदी)"), {
      target: { value: "केज कल्चर" },
    })
    fireEvent.click(screen.getByRole("button", { name: "योजना जोड़ें" }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith("नई योजना जोड़ी गई"))
    expect(mockApi).toHaveBeenCalledWith("/schemes", {
      body: expect.objectContaining({ code: "FISH_CAGE", nameHi: "केज कल्चर" }),
    })

    // Remove scheme (two-step confirm)
    fireEvent.click(screen.getByRole("button", { name: "हटाएँ" }))
    fireEvent.click(screen.getByRole("button", { name: "पक्का हटाएँ?" }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith("योजना हटाई गई"))
    expect(mockApi).toHaveBeenLastCalledWith("/schemes/FISH_CAGE", { method: "DELETE" })
  })
})
