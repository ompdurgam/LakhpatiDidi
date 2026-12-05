import { Router } from "express"
import { z } from "zod"

import { currentUser } from "../../middleware/auth.ts"
import { rateLimit } from "../../middleware/rateLimit.ts"
import { notFound } from "../../shared/errors.ts"
import { msg } from "../../shared/i18n.ts"
import { parse } from "../../shared/validation.ts"
import { getDidiApplication } from "./didi.applications.ts"
import { answerDidiHelp } from "./didi.help.ts"
import { answerScheme, getDidiSchemes } from "./didi.schemes.ts"
import { getDidiProfile } from "./didi.service.ts"

/** A Didi's own profile. Scoped by the session's verified mobile — never by a client-supplied id. */
export const didiRouter = Router()

didiRouter.get("/me", async (_req, res) => {
  const profile = await getDidiProfile(currentUser(res).mobile)
  if (!profile) throw notFound(msg("इस मोबाइल नंबर से कोई दीदी प्रोफ़ाइल नहीं जुड़ी है"))
  res.json(profile)
})

/** Schemes recommended to her, with her own answer per scheme. */
didiRouter.get("/me/schemes", async (_req, res) => {
  res.json(await getDidiSchemes(currentUser(res).mobile))
})

/** "Yes, I want to apply" / "Not now" for one recommended scheme. */
didiRouter.post("/me/schemes/:code/interest", async (req, res) => {
  const { code } = parse(
    z.object({
      code: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9_-]{1,30}$/),
    }),
    req.params,
  )
  const { answer } = parse(
    z.object({ answer: z.enum(["yes", "no"], { error: () => msg("अमान्य उत्तर") }) }),
    req.body,
  )
  const user = currentUser(res)
  res.json({ message: await answerScheme(user.mobile, user.id, code, answer) })
})

/** Full detail of one of her own applications (for the detail view and the printable copy). */
didiRouter.get("/me/applications/:code", async (req, res) => {
  res.json(await getDidiApplication(currentUser(res).mobile, String(req.params.code).slice(0, 40)))
})

const helpBody = z.object({
  question: z
    .string()
    .trim()
    .min(2, { error: () => msg("कृपया अपना प्रश्न लिखें") })
    .max(400),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(600) }))
    .max(6)
    .catch([]),
})

const aiHelpLimit = rateLimit({
  windowMs: 15 * 60_000,
  max: 30,
  prefix: "didi-ai",
  keyFn: (_req, res) => String(res.locals.user?.id ?? "anon"),
})

/** Grounded AI assistant ("Didi Sahayak") using her own profile, schemes, and applications. */
didiRouter.post("/me/help", aiHelpLimit, async (req, res) => {
  const { question, history } = parse(helpBody, req.body)
  res.json(await answerDidiHelp(currentUser(res).mobile, question, history))
})
