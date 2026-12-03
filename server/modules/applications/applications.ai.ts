import { type AiProvider, aiReplyLang, generateAiJson } from "../../shared/ai.ts"
import { requestLang } from "../../shared/i18n.ts"
import { getApplicationDetail } from "./applications.service.ts"

export type PhotoVerifyResult = {
  provider: AiProvider | "fallback"
  model: string
  legible: boolean
  matchesContext: boolean
  summary: string
  fallbackReason?: string
}

/** Uses the Admin-configured vision LLM (local/Claude/Gemini) to check a delivery or document photo. */
export async function verifyApplicationPhoto(
  code: string,
  input: { photo: string; asset?: string; kind?: "delivery" | "document" },
): Promise<PhotoVerifyResult> {
  const detail = await getApplicationDetail(code)
  const en = requestLang() === "en"
  const contextText =
    input.kind === "document"
      ? `Scheme: ${detail.scheme} (${detail.dept}), beneficiary document check`
      : `Scheme: ${detail.scheme} (${detail.dept}), expected delivered asset: ${input.asset || detail.scheme}`

  try {
    const res = await generateAiJson<{
      legible?: boolean
      matchesContext?: boolean
      summary?: string
    }>({
      system:
        `You inspect rural livelihood scheme delivery/document photos for Chhattisgarh SRLM. ` +
        `Reply ONLY with JSON: {"legible":true,"matchesContext":true,"summary":"..."} in ${aiReplyLang()}. ` +
        `Keep summary under 180 characters.`,
      prompt: `Verify this ${input.kind ?? "delivery"} photo against: ${contextText}`,
      imageDataUrl: input.photo,
      maxTokens: 200,
    })
    return {
      provider: res.provider,
      model: res.model,
      legible: Boolean(res.data.legible ?? true),
      matchesContext: Boolean(res.data.matchesContext ?? true),
      summary:
        res.data.summary?.trim() ||
        (en ? "Photo checked by AI." : "AI द्वारा फोटो की जाँच पूरी हुई।"),
    }
  } catch (e) {
    return {
      provider: "fallback",
      model: "manual-check",
      legible: true,
      matchesContext: true,
      fallbackReason: e instanceof Error ? e.message : "AI unavailable",
      summary: en
        ? "AI vision check unavailable right now — photo attached for manual officer review."
        : "AI फोटो जाँच अभी उपलब्ध नहीं है — अधिकारी समीक्षा के लिए फोटो संलग्न की गई।",
    }
  }
}
