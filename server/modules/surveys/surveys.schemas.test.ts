import { describe, expect, it } from "vitest"

import {
  consentOtpBody,
  consentVerifyBody,
  incomeEntry,
  normalizeQuarters,
  surveyBody,
} from "./surveys.schemas.ts"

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

describe("survey photo validation", () => {
  it("accepts a valid base64 image data URL and omits empty values", () => {
    const sample = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ=="
    expect(surveyBody.parse({ photo: sample }).photo).toBe(sample)
    expect(surveyBody.parse({ photo: "" }).photo).toBeUndefined()
    expect(surveyBody.parse({ photo: null }).photo).toBeUndefined()
  })

  it("accepts valid sharded photoKey and rejects invalid keys", () => {
    const key = "ab/cd/12345678-1234-4123-8123-1234567890ab.jpg"
    expect(surveyBody.parse({ photoKey: key }).photoKey).toBe(key)
    expect(surveyBody.parse({ photoKey: "" }).photoKey).toBeUndefined()
    expect(() => surveyBody.parse({ photoKey: "../evil.jpg" })).toThrow()
  })

  it("rejects non-image photo payloads", () => {
    expect(() => surveyBody.parse({ photo: "not-an-image" })).toThrow()
    expect(() => surveyBody.parse({ photo: "data:text/plain;base64,SGVsbG8=" })).toThrow()
  })
})

describe("survey consent OTP schemas", () => {
  it("validates a 10-digit Indian mobile and 6-digit OTP", () => {
    expect(consentOtpBody.parse({ mobile: "9876543210" })).toEqual({ mobile: "9876543210" })
    expect(consentVerifyBody.parse({ mobile: "9876543210", otp: "123456" })).toEqual({
      mobile: "9876543210",
      otp: "123456",
    })
  })

  it("rejects invalid mobile or non-6-digit OTP", () => {
    expect(() => consentOtpBody.parse({ mobile: "12345" })).toThrow()
    expect(() => consentVerifyBody.parse({ mobile: "9876543210", otp: "123" })).toThrow()
  })
})
