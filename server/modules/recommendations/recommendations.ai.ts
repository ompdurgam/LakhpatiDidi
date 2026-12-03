import { query } from "../../db/pool.ts"
import { type AiProvider, aiReplyLang, generateAiJson } from "../../shared/ai.ts"
import { notFound } from "../../shared/errors.ts"
import { msg, requestLang } from "../../shared/i18n.ts"
import type { Row } from "../../shared/types.ts"
import { recommendationsForDidi } from "./recommendations.service.ts"

export type AiSchemeAdvice = {
  provider: AiProvider | "fallback"
  model: string
  fallbackReason?: string
  stackingSummary: string
  crpPitch: string
  riskNotes: string[]
}

function deterministicFallback(
  data: Awaited<ReturnType<typeof recommendationsForDidi>>,
  reason?: string,
): AiSchemeAdvice {
  const top = data.recommendations.slice(0, 3)
  const en = requestLang() === "en"
  if (!top.length) {
    return {
      provider: "fallback",
      model: "rule-summary",
      fallbackReason: reason,
      stackingSummary: en
        ? "No new eligible livelihood schemes were found right now; focus on closing open entitlement gaps and growing existing sources."
        : "अभी कोई नई आजीविका योजना पात्र नहीं है; खुले अधिकार गैप बंद करने और वर्तमान आय स्रोत बढ़ाने पर ध्यान दें।",
      crpPitch: en
        ? "Let us strengthen your current activities and ensure all government entitlements are received."
        : "आइए आपकी वर्तमान आजीविका को मजबूत करें और सभी सरकारी योजनाओं का लाभ सुनिश्चित करें।",
      riskNotes: data.entitlements.length
        ? [
            en
              ? `${data.entitlements.length} entitlement gap(s) remain open.`
              : `${data.entitlements.length} सरकारी अधिकार गैप अभी खुले हैं।`,
          ]
        : [],
    }
  }
  const names = top.map((r) => r.name).join(en ? ", " : " व ")
  const projected = data.leverage.projected.toLocaleString("en-IN")
  const extra = data.leverage.extra.toLocaleString("en-IN")
  return {
    provider: "fallback",
    model: "rule-summary",
    fallbackReason: reason,
    stackingSummary: en
      ? `Combining ${names} can add ₹${extra}/year and lift household income to ₹${projected}.`
      : `${names} को जोड़ने से सालाना +₹${extra} अतिरिक्त आय जुड़ सकती है और कुल आय ₹${projected} तक पहुँच सकती है।`,
    crpPitch: en
      ? `Applying for ${top[0].name} (${top[0].subsidyPercent}% subsidy) can add ₹${top[0].gain.toLocaleString("en-IN")} per year with support from your SHG.`
      : `${top[0].name} (${top[0].subsidyPercent}% अनुदान) लेने से आपकी सालाना आय में ₹${top[0].gain.toLocaleString("en-IN")} बढ़ोतरी हो सकती है और SHG इसमें मदद करेगा।`,
    riskNotes: top
      .flatMap((r) => r.checks.filter(([ok]) => !ok).map(([, text]) => text))
      .slice(0, 3),
  }
}

/** Generates explainable multi-scheme stacking advice and a CRP pitch using the Admin-chosen LLM. */
export async function aiAdviceForDidi(code: string): Promise<AiSchemeAdvice> {
  const data = await recommendationsForDidi(code)
  if (!data) throw notFound(msg("परिवार नहीं मिला"))

  const quarters = await query<Row>(
    `SELECT s.source_name, s.months_active, s.net_income
     FROM tbl_household_income_sources s
     JOIN tbl_households h ON h.id = s.household_id
     WHERE h.hh_code = ? AND s.gross_income > 0`,
    [code],
  )

  const anonymized = {
    householdCode: data.household.code,
    blockOrVillage: data.household.village,
    category: data.household.category,
    specialStatus: data.household.special,
    annualNetIncomeInr: data.household.income,
    targetInr: data.leverage.target,
    projectedIncomeInr: data.leverage.projected,
    sourcesWithQuarters: quarters.map((q) => ({
      source: q.source_name,
      quarters: q.months_active,
      netInr: Number(q.net_income),
    })),
    topRecommendedSchemes: data.recommendations.slice(0, 3).map((r) => ({
      code: r.code,
      name: r.name,
      department: r.department,
      estimatedGainInr: r.gain,
      subsidyPercent: r.subsidyPercent,
      score: r.score,
      pendingChecks: r.checks.filter(([ok]) => !ok).map(([, t]) => t),
    })),
    openEntitlementGapsCount: data.entitlements.length,
  }

  try {
    const res = await generateAiJson<{
      stackingSummary?: string
      crpPitch?: string
      riskNotes?: string[]
    }>({
      system:
        `You are a rural livelihoods advisor for Chhattisgarh SRLM (Lakhpati Didi). ` +
        `Reply ONLY with valid JSON: {"stackingSummary":"...","crpPitch":"...","riskNotes":["..."]}. ` +
        `Write in ${aiReplyLang()}. Never change or invent rupee figures; only reference figures given in input.`,
      prompt: `Analyse this anonymized household and suggest how the top schemes stack across Q1-Q4 quarters:\n${JSON.stringify(anonymized)}`,
      maxTokens: 600,
    })
    const fallback = deterministicFallback(data)
    return {
      provider: res.provider,
      model: res.model,
      stackingSummary: res.data.stackingSummary?.trim() || fallback.stackingSummary,
      crpPitch: res.data.crpPitch?.trim() || fallback.crpPitch,
      riskNotes: Array.isArray(res.data.riskNotes)
        ? res.data.riskNotes.filter((n) => typeof n === "string" && n.trim()).slice(0, 4)
        : fallback.riskNotes,
    }
  } catch (e) {
    return deterministicFallback(data, e instanceof Error ? e.message : "AI unavailable")
  }
}
