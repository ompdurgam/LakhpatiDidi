import { Router } from "express"
import { z } from "zod"

import { currentUser, requireRole } from "../../middleware/auth.ts"
import { rateLimit } from "../../middleware/rateLimit.ts"
import { codeList, parse, text } from "../../shared/validation.ts"
import { audit } from "../audit/audit.service.ts"
import { didiPhoto } from "../surveys/surveys.schemas.ts"
import { verifyApplicationPhoto } from "./applications.ai.ts"
import {
  addComment,
  assertApplicationAccess,
  bulkSanction,
  getApplicationDetail,
  listApplications,
  performAction,
} from "./applications.service.ts"

const aiPhotoLimit = rateLimit({
  windowMs: 15 * 60_000,
  max: 30,
  prefix: "app-ai",
  keyFn: (_req, res) => String(res.locals.user?.id ?? "anon"),
})

export const applicationsRouter = Router()

applicationsRouter.get("/", async (req, res) => {
  const limit = z.coerce.number().int().min(1).max(2000).catch(1000).parse(req.query.limit)
  res.json(await listApplications(currentUser(res), limit))
})

// Registered before "/:code" so "bulk-sanction" isn't read as a code.
applicationsRouter.post(
  "/bulk-sanction",
  requireRole("admin", "state", "district", "department", "block"),
  async (req, res) => {
    const { codes } = parse(z.object({ codes: codeList() }), req.body)
    const result = await bulkSanction(codes, currentUser(res))
    await audit(req, {
      action: "सामूहिक स्वीकृति",
      details: `${result.sanctioned.length} आवेदन स्वीकृत: ${result.sanctioned.join(", ")}`,
      entityType: "application",
    })
    res.json(result)
  },
)

applicationsRouter.get("/:code", async (req, res) => {
  res.json(await getApplicationDetail(req.params.code, currentUser(res)))
})

applicationsRouter.post("/:code/actions", async (req, res) => {
  const code = req.params.code
  const body = req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {}
  const message = await performAction(code, body, currentUser(res))
  await audit(req, {
    action: "आवेदन कार्यवाही",
    details: `${code}: ${message}`,
    entityType: "application",
    entityId: code,
  })
  res.json({ message })
})

applicationsRouter.post("/:code/comments", async (req, res) => {
  const { body } = parse(z.object({ body: text("टिप्पणी", 1000) }), req.body)
  await addComment(String(req.params.code), currentUser(res), body)
  res.status(201).json({ ok: true })
})

applicationsRouter.post("/:code/verify-photo", aiPhotoLimit, async (req, res) => {
  const code = String(req.params.code)
  await assertApplicationAccess(code, currentUser(res))
  const input = parse(
    z.object({
      photo: didiPhoto,
      asset: z.string().trim().max(200).optional(),
      kind: z.enum(["delivery", "document"]).optional(),
    }),
    req.body,
  )
  res.json(await verifyApplicationPhoto(code, input))
})
