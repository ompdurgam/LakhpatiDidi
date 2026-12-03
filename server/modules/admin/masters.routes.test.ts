import { describe, expect, it } from "vitest"

import { createSchemeSchema, schemeCodeSchema, schemeInputSchema } from "./masters.routes.ts"

describe("scheme master schemas", () => {
  it("normalizes scheme code and validates valid input", () => {
    expect(schemeCodeSchema.parse(" fish_new_1 ")).toBe("FISH_NEW_1")
    const parsed = createSchemeSchema.parse({
      code: "fish_new",
      nameHi: "नई मत्स्य योजना",
      nameEn: "New Fisheries Scheme",
      departmentCode: "FISH",
      category: "livelihood",
      maxProjectCost: "",
      subsidyPercent: 60,
      slaDays: 15,
      active: true,
    })
    expect(parsed.code).toBe("FISH_NEW")
    expect(parsed.maxProjectCost).toBeNull()
  })

  it("rejects invalid codes, subsidy > 100, or SLA out of range", () => {
    expect(() => schemeCodeSchema.parse("a")).toThrow()
    expect(() => schemeCodeSchema.parse("bad-code!")).toThrow()
    expect(() =>
      schemeInputSchema.parse({
        nameHi: "टेस्ट",
        departmentCode: "FISH",
        subsidyPercent: 120,
        slaDays: 15,
      }),
    ).toThrow()
    expect(() =>
      schemeInputSchema.parse({
        nameHi: "टेस्ट",
        departmentCode: "FISH",
        subsidyPercent: 50,
        slaDays: 0,
      }),
    ).toThrow()
  })
})
