import express, { Router } from "express"
import { z } from "zod"

import { config } from "../../config.ts"
import { currentUser } from "../../middleware/auth.ts"
import { rateLimit } from "../../middleware/rateLimit.ts"
import { notFound } from "../../shared/errors.ts"
import { formatDate, maskMobile, nowIst } from "../../shared/format.ts"
import { msg } from "../../shared/i18n.ts"
import { issueOtp, verifyAndConsumeOtp } from "../../shared/otp.ts"
import { parse } from "../../shared/validation.ts"
import { audit } from "../audit/audit.service.ts"
import { askAboutBestScheme } from "../recommendations/suggestions.ts"
import { savePhotoBuffer } from "./photoStorage.ts"
import { householdForSurvey, listForSurvey } from "./surveyList.ts"
import { consentOtpBody, consentVerifyBody, householdCode } from "./surveys.schemas.ts"
import { submitSurvey } from "./surveys.service.ts"
import { getVillageProfile, listVillages, saveVillageProfile } from "./villageProfile.ts"

export const surveysRouter = Router()

/** Didis on record in the surveyor's area, paged; pending (not yet surveyed) by default. */
surveysRouter.get("/households", async (req, res) => {
  const opts = parse(
    z.object({
      q: z.string().trim().max(60).catch(""),
      status: z.enum(["pending", "done", "all"]).catch("pending"),
      page: z.coerce.number().int().min(0).max(100_000).catch(0),
    }),
    req.query,
  )
  res.json(await listForSurvey(currentUser(res), opts))
})

/** One Didi's record, used to prefill her survey. */
surveysRouter.get("/households/:code", async (req, res) => {
  const { code } = parse(z.object({ code: householdCode }), req.params)
  const household = await householdForSurvey(currentUser(res), code)
  if (!household) throw notFound(msg("परिवार नहीं मिला"))
  res.json(household)
})

const consentOtpLimit = rateLimit({ windowMs: 15 * 60_000, max: 60, prefix: "consent-otp" })

/** Sends a 6-digit consent OTP to the Didi's mobile number. */
surveysRouter.post("/consent/otp", consentOtpLimit, async (req, res) => {
  const { mobile: phone } = parse(consentOtpBody, req.body)
  res.json(await issueOtp(phone, "consent"))
})

/** Verifies the Didi's consent OTP before survey submission. */
surveysRouter.post("/consent/verify", consentOtpLimit, async (req, res) => {
  const { mobile: phone, otp } = parse(consentVerifyBody, req.body)
  await verifyAndConsumeOtp(phone, otp, "consent")
  res.json({ verified: true, maskedMobile: maskMobile(phone) })
})

/** Uploads one compressed binary survey photo to sharded storage and returns its photoKey. */
surveysRouter.post(
  "/photos",
  express.raw({
    type: ["image/jpeg", "image/jpg", "image/png", "image/webp"],
    limit: config.maxPhotoBytes,
  }),
  async (req, res) => {
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)
    const saved = await savePhotoBuffer(buf)
    res.status(201).json(saved)
  },
)

surveysRouter.post("/", async (req, res) => {
  const user = currentUser(res)
  const result = await submitSurvey(req.body, user)
  await audit(req, {
    action: "सर्वे जमा",
    details: `${result.hhCode} • ${result.name} (${result.created ? "नया परिवार" : "अपडेट"})`,
    entityType: "household",
    entityId: result.hhCode,
  })
  res.status(201).json({ ...result, submittedAt: formatDate(nowIst(), true) })
  // After the response is sent: ask the Didi on her phone about the best-fit scheme
  // without holding the surveyor's HTTP connection open.
  setImmediate(() => {
    void askAboutBestScheme(result.hhCode, { askedBy: user.id }).catch((error) =>
      console.error("scheme suggestion:", error),
    )
  })
})

const villageCode = z
  .string()
  .trim()
  .regex(/^[0-9]{1,10}$/, { error: () => msg("अमान्य क्षेत्र कोड") })

/** Villages in the surveyor's area, for picking one to profile. */
surveysRouter.get("/villages", async (req, res) => {
  const { q } = parse(z.object({ q: z.string().trim().max(60).catch("") }), req.query)
  res.json(await listVillages(currentUser(res), q))
})

surveysRouter.get("/villages/:code/profile", async (req, res) => {
  const { code } = parse(z.object({ code: villageCode }), req.params)
  res.json(await getVillageProfile(currentUser(res), code))
})

surveysRouter.put("/villages/:code/profile", async (req, res) => {
  const { code } = parse(z.object({ code: villageCode }), req.params)
  await saveVillageProfile(currentUser(res), code, req.body)
  await audit(req, {
    action: "ग्राम प्रोफ़ाइल",
    details: `LGD ${code} सहेजा गया`,
    entityType: "village",
    entityId: code,
  })
  res.json({ message: msg("ग्राम प्रोफ़ाइल सहेजी गई") })
})
