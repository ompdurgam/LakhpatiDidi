import { z } from "zod"

import { msg } from "../../shared/i18n.ts"
import { mobile, text } from "../../shared/validation.ts"
import { PHOTO_KEY_RE } from "./photoStorage.ts"

const QUARTERS = ["Q1", "Q2", "Q3", "Q4"] as const

const MONTH_TO_QUARTER: Record<string, string> = {
  Jan: "Q1",
  Feb: "Q1",
  Mar: "Q1",
  Apr: "Q2",
  May: "Q2",
  Jun: "Q2",
  Jul: "Q3",
  Aug: "Q3",
  Sep: "Q3",
  Oct: "Q4",
  Nov: "Q4",
  Dec: "Q4",
}

/** Normalizes active quarter codes (Q1–Q4), mapping any legacy Jan..Dec month names. */
export function normalizeQuarters(items: string[]): string[] {
  const mapped = new Set(
    items
      .map((item) => MONTH_TO_QUARTER[item] ?? item)
      .filter((item): item is (typeof QUARTERS)[number] =>
        (QUARTERS as readonly string[]).includes(item),
      ),
  )
  return QUARTERS.filter((q) => mapped.has(q))
}

export const incomeEntry = z.object({
  name: z.coerce.string().transform((s) => s.slice(0, 80)),
  months: z.array(z.string()).catch([]).transform(normalizeQuarters),
  gross: z.coerce.number().catch(0),
  cost: z.coerce.number().catch(0),
})
export type IncomeEntry = z.infer<typeof incomeEntry>

/** Labels of the survey fields that map onto household columns. */
export const FIELD = {
  name: "SHG सदस्य का नाम",
  mobile: "मोबाइल (10 अंक)",
  age: "आयु",
  guardian: "माता-पिता/पति का नाम",
  village: "गाँव",
  shg: "SHG नाम",
  category: "सामाजिक वर्ग",
} as const

export const householdCode = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9-]{1,30}$/)

export const didiPhoto = z
  .string()
  .trim()
  .max(2_000_000, { error: () => msg("फोटो का आकार बहुत बड़ा है") })
  .regex(/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i, {
    error: () => msg("अमान्य फोटो प्रारूप"),
  })

export const photoKeySchema = z
  .string()
  .trim()
  .regex(PHOTO_KEY_RE, { error: () => msg("अमान्य फोटो प्रारूप") })

export const surveyBody = z.object({
  // Set when completing the survey of a Didi already on record (e.g. the PLD list).
  householdCode: householdCode.optional().catch(undefined),
  responses: z.record(z.string(), z.coerce.string()).catch({}),
  incomeEntries: z.array(incomeEntry).catch([]),
  sections: z
    .array(z.string())
    .catch([])
    .transform((s) => (s.length ? s.join("").slice(0, 30) : "ABCDEFGHIJK")),
  consentMethod: z.enum(["OTP"]).catch("OTP"),
  photoKey: z.preprocess(
    (v) => (v === "" || v === null ? undefined : v),
    photoKeySchema.optional(),
  ),
  photo: z.preprocess((v) => (v === "" || v === null ? undefined : v), didiPhoto.optional()),
})

export const consentOtpBody = z.object({ mobile })

export const consentVerifyBody = z.object({
  mobile,
  otp: z
    .string()
    .trim()
    .regex(/^[0-9]{6}$/, { error: () => msg("6-अंकीय OTP दर्ज करें") }),
})

/** Household fields extracted from the free-form responses. */
export const householdFields = z.object({
  [FIELD.name]: text(FIELD.name, 120),
  // Empty means "not given"; anything else must be a valid mobile.
  [FIELD.mobile]: z.preprocess((v) => (v === "" ? undefined : v), mobile.optional()),
  [FIELD.age]: z.coerce.number().int().positive().max(120).optional().catch(undefined),
  [FIELD.guardian]: z.string().trim().optional().catch(undefined),
  // Required only for a new household (a Didi on record keeps her village).
  [FIELD.village]: z.string().trim().max(100).optional().catch(undefined),
  [FIELD.shg]: z.string().trim().optional().catch(undefined),
  [FIELD.category]: z.string().optional().catch(undefined),
})
