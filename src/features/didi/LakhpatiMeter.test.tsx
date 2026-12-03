import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { LakhpatiMeter } from "@/features/didi/LakhpatiMeter"
import type { DidiProfileData } from "@/features/didi/useDidi"

const baseMeter: DidiProfileData["meter"] = {
  income: 78500,
  target: 100000,
  threshold: 100000,
  remaining: 21500,
  percent: 79,
  status: "in_progress",
  statusLabel: "प्रगति पर",
  activeSources: 3,
}

describe("LakhpatiMeter", () => {
  it("stays without lakhpati class below 1 lakh and turns green at 1 lakh+", () => {
    const { container, rerender } = render(<LakhpatiMeter meter={baseMeter} />)
    expect(container.querySelector(".didi-meter")).not.toHaveClass("lakhpati")

    rerender(
      <LakhpatiMeter
        meter={{
          ...baseMeter,
          income: 140000,
          remaining: 0,
          percent: 100,
          status: "lakhpati",
        }}
      />,
    )
    expect(container.querySelector(".didi-meter")).toHaveClass("lakhpati")
    expect(container.textContent).toContain("+₹40,000")
  })
})
