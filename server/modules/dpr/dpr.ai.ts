import { type AiProvider, aiReplyLang, generateAiJson } from "../../shared/ai.ts"
import { requestLang } from "../../shared/i18n.ts"
import { type CostItem, financing, totalOf } from "./costs.ts"
import { getDpr } from "./dpr.service.ts"

export type DprNarrativeResult = {
  provider: AiProvider | "fallback"
  model: string
  narrative: string
  fallbackReason?: string
}

/** Generates a concise DPR justification & market-linkage remark (<= 500 chars) via Admin's LLM. */
export async function generateDprNarrative(
  code: string,
  schemeCode: string,
  items?: CostItem[],
): Promise<DprNarrativeResult> {
  const dpr = await getDpr(code, schemeCode)
  const costItems = items?.length ? items : dpr.draft.items
  const money = financing(totalOf(costItems), dpr.scheme.subsidyPercent, dpr.scheme.maxCost)
  const en = requestLang() === "en"

  const fallbackText = (reason?: string): DprNarrativeResult => ({
    provider: "fallback",
    model: "rule-summary",
    fallbackReason: reason,
    narrative: (en
      ? `${dpr.scheme.name} (${dpr.scheme.department}) fits household ${dpr.household.code} (${dpr.household.village}, ${dpr.household.block}). Project cost ₹${money.total.toLocaleString("en-IN")} (subsidy ₹${money.subsidy.toLocaleString("en-IN")}) adds +₹${dpr.economics.gain.toLocaleString("en-IN")}/yr toward the ₹1L target.`
      : `${dpr.scheme.name} (${dpr.scheme.department}) परिवार ${dpr.household.code} (${dpr.household.village}, ${dpr.household.block}) के लिए उपयुक्त है। कुल लागत ₹${money.total.toLocaleString("en-IN")} (अनुदान ₹${money.subsidy.toLocaleString("en-IN")}) से सालाना +₹${dpr.economics.gain.toLocaleString("en-IN")} आय वृद्धि अनुमानित है।`
    ).slice(0, 500),
  })

  const anonymized = {
    householdCode: dpr.household.code,
    village: dpr.household.village,
    block: dpr.household.block,
    category: dpr.household.category,
    specialStatus: dpr.household.special,
    currentIncomeInr: dpr.household.income,
    scheme: dpr.scheme.name,
    department: dpr.scheme.department,
    fitWhy: dpr.fit.why,
    projectCostInr: money.total,
    subsidyInr: money.subsidy,
    bankLoanInr: money.bank,
    expectedGainInr: dpr.economics.gain,
    paybackMonths: dpr.economics.paybackMonths,
  }

  try {
    const res = await generateAiJson<{ narrative?: string }>({
      system:
        `You draft concise formal DPR verification & market-linkage remarks for Chhattisgarh SRLM. ` +
        `Reply ONLY with JSON: {"narrative":"..."} under 450 characters in ${aiReplyLang()}. ` +
        `Mention project rationale, local market linkage, and income impact using only the provided figures.`,
      prompt: `Draft DPR remarks for:\n${JSON.stringify(anonymized)}`,
      maxTokens: 320,
    })
    const text = res.data.narrative?.trim().slice(0, 500)
    if (!text) return fallbackText("Empty AI narrative")
    return { provider: res.provider, model: res.model, narrative: text }
  } catch (e) {
    return fallbackText(e instanceof Error ? e.message : "AI unavailable")
  }
}
