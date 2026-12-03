import { Router } from "express"
import { z } from "zod"

import { currentUser } from "../../middleware/auth.ts"
import {
  DEFAULT_MODELS,
  getPublicAiSettings,
  saveAiSettings,
  testAiConnection,
} from "../../shared/ai.ts"
import { HttpError } from "../../shared/errors.ts"
import { msg } from "../../shared/i18n.ts"
import { parse } from "../../shared/validation.ts"
import { audit } from "../audit/audit.service.ts"

export const aiSettingsRouter = Router()

const providerSchema = z.enum(["local", "claude", "gemini"])

const updateSchema = z.object({
  provider: providerSchema,
  model: z.string().trim().max(100).optional(),
  localEndpoint: z.string().trim().max(255).optional(),
  apiKey: z.string().trim().max(255).optional(),
  clearApiKey: z.boolean().optional(),
  enabled: z.boolean(),
})

const testSchema = z.object({
  provider: providerSchema.optional(),
  model: z.string().trim().max(100).optional(),
  localEndpoint: z.string().trim().max(255).optional(),
  apiKey: z.string().trim().max(255).optional(),
})

aiSettingsRouter.get("/", async (_req, res) => {
  res.json({
    ...(await getPublicAiSettings()),
    defaults: DEFAULT_MODELS,
  })
})

aiSettingsRouter.put("/", async (req, res) => {
  const input = parse(updateSchema, req.body)
  const settings = await saveAiSettings(input, currentUser(res).id)
  await audit(req, {
    action: "AI सेटिंग",
    details: `${settings.provider} (${settings.model}) • ${settings.enabled ? "चालू" : "बंद"}`,
    entityType: "ai_settings",
    entityId: "1",
  })
  res.json({
    settings,
    message: msg("AI प्रदाता सेटिंग सहेजी गई"),
  })
})

aiSettingsRouter.post("/test", async (req, res) => {
  const input = parse(testSchema, req.body ?? {})
  try {
    const result = await testAiConnection(input)
    res.json({
      ...result,
      message: msg("{{provider}} ({{model}}) से कनेक्शन सफल रहा", {
        provider: result.provider,
        model: result.model,
      }),
    })
  } catch (e) {
    throw new HttpError(
      502,
      msg("AI प्रदाता से कनेक्शन नहीं हो सका: {{reason}}", {
        reason: e instanceof Error ? e.message : "unknown error",
      }),
    )
  }
})
