import { fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { describe, expect, it } from "vitest"

import { IncomeBaselineForm } from "@/features/survey/sections/IncomeBaselineForm"
import type { IncomeEntry } from "@/features/survey/types"

function Harness({ initial }: { initial: IncomeEntry[] }) {
  const [entries, setEntries] = useState(initial)
  return (
    <>
      <IncomeBaselineForm entries={entries} setEntries={setEntries} />
      <pre data-testid="state">{JSON.stringify(entries)}</pre>
    </>
  )
}

describe("IncomeBaselineForm", () => {
  it("shows four calendar quarters and toggles Q1–Q4 codes", () => {
    render(
      <Harness
        initial={[
          { name: "फसल/खेती", months: [], gross: 20000, cost: 5000 },
          { name: "वन उपज", months: ["Q4"], gross: 10000, cost: 1000 },
        ]}
      />,
    )

    expect(screen.getByRole("button", { name: "Q1 (Jan–Mar)" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Q2 (Apr–Jun)" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Q3 (Jul–Sep)" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Q4 (Oct–Dec)" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Jan" })).not.toBeInTheDocument()

    expect(screen.getByText("1/4")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Q2 (Apr–Jun)" }))
    fireEvent.click(screen.getByRole("button", { name: "Q1 (Jan–Mar)" }))

    const state = JSON.parse(screen.getByTestId("state").textContent ?? "[]") as IncomeEntry[]
    expect(state[0].months).toEqual(["Q1", "Q2"])
    expect(screen.getByText("3/4")).toBeInTheDocument()
    expect(screen.getByText("₹1L")).toBeInTheDocument()
    expect(screen.queryByText("₹80K")).not.toBeInTheDocument()
  })

  it("maps legacy month names in drafts onto calendar quarters", () => {
    render(
      <Harness
        initial={[{ name: "फसल/खेती", months: ["Jun", "Jul", "Aug"], gross: 42000, cost: 10000 }]}
      />,
    )

    expect(screen.getByRole("button", { name: "Q2 (Apr–Jun)" })).toHaveClass("selected")
    expect(screen.getByRole("button", { name: "Q3 (Jul–Sep)" })).toHaveClass("selected")
    expect(screen.getByText("2/4")).toBeInTheDocument()
    expect(document.querySelector(".meter-scale")).not.toHaveClass("lakhpati")
  })

  it("marks the Lakhpati meter green once annual net income reaches 1 lakh and shows extra above 1L", () => {
    render(<Harness initial={[{ name: "फसल/खेती", months: ["Q2"], gross: 200000, cost: 50000 }]} />)

    expect(document.querySelector(".income-meter.detailed")).toHaveClass("lakhpati")
    expect(document.querySelector(".meter-scale")).toHaveClass("lakhpati")
    expect(screen.getByText(/₹1,50,000 \(\+₹50,000\)/)).toBeInTheDocument()
    const mark = document.querySelector(".lakhpati-mark") as HTMLElement
    expect(parseFloat(mark.style.left)).toBeCloseTo(66.67, 1)
  })
})
