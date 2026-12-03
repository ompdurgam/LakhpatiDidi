import { describe, expect, it } from "vitest"

import { incomeEntry, normalizeQuarters } from "./surveys.schemas.ts"

describe("survey income quarters", () => {
  it("keeps valid Q1–Q4 codes in calendar order without duplicates", () => {
    expect(normalizeQuarters(["Q4", "Q1", "Q4", "bad"])).toEqual(["Q1", "Q4"])
  })

  it("maps legacy month names onto Q1–Q4", () => {
    expect(normalizeQuarters(["Jun", "Jul", "Aug"])).toEqual(["Q2", "Q3"])
    expect(normalizeQuarters(["Oct", "Nov", "Dec", "Jan", "Feb"])).toEqual(["Q1", "Q4"])
  })

  it("normalizes incomeEntry.months when parsing survey payloads", () => {
    const parsed = incomeEntry.parse({
      name: "फसल/खेती",
      months: ["Mar", "Q3"],
      gross: 42000,
      cost: 10000,
    })
    expect(parsed.months).toEqual(["Q1", "Q3"])
  })
})
