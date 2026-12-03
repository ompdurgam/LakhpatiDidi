import { type AiProvider, aiReplyLang, generateAiText } from "../../shared/ai.ts"
import { notFound } from "../../shared/errors.ts"
import { msg, requestLang } from "../../shared/i18n.ts"
import { getDidiSchemes } from "./didi.schemes.ts"
import { getDidiProfile } from "./didi.service.ts"

export type DidiHelpTurn = { role: "user" | "assistant"; text: string }

export type DidiHelpReply = {
  provider: AiProvider | "fallback"
  model: string
  answer: string
  suggestions: string[]
  fallbackReason?: string
}

const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`

function quickSuggestions(en: boolean) {
  return en
    ? [
        "Which schemes can I get?",
        "Where is my application?",
        "What should I do to become Lakhpati?",
      ]
    : [
        "मुझे कौन सी योजना मिल सकती है?",
        "मेरे आवेदन की स्थिति क्या है?",
        "लखपति बनने के लिए क्या करूँ?",
      ]
}

function deterministicAnswer(
  question: string,
  profile: NonNullable<Awaited<ReturnType<typeof getDidiProfile>>>,
  schemes: Awaited<ReturnType<typeof getDidiSchemes>>,
  reason?: string,
): DidiHelpReply {
  const en = requestLang() === "en"
  const q = question.toLowerCase()
  const suggestions = quickSuggestions(en)

  if (/आवेदन|application|status|कहाँ|संकेत|अटका/.test(q)) {
    const apps = profile.applications
    const answer = !apps.length
      ? en
        ? "No scheme application has been sent for you yet. Talk to your CRP about applying for eligible schemes."
        : "अभी तक आपके नाम से कोई योजना आवेदन नहीं भेजा गया है। पात्र योजनाओं के लिए अपनी CRP से बात करें।"
      : en
        ? `You have ${apps.length} application(s): ${apps
            .slice(0, 3)
            .map((a) => `${a.scheme} (${a.id}) is ${a.status}`)
            .join("; ")}.`
        : `आपके ${apps.length} आवेदन हैं: ${apps
            .slice(0, 3)
            .map((a) => `${a.scheme} (${a.id}) — ${a.status}`)
            .join("; ")}।`
    return {
      provider: "fallback",
      model: "profile-summary",
      answer,
      suggestions,
      fallbackReason: reason,
    }
  }

  if (/योजना|scheme|लाभ|subsidy|पात्र|दस्तावेज़|document/.test(q)) {
    const recs = schemes.recommendations.slice(0, 3)
    const openGaps = profile.gaps.filter((g) => g.open)
    const parts: string[] = []
    if (recs.length) {
      parts.push(
        en
          ? `Recommended schemes for you: ${recs
              .map((r) => `${r.name} (+${rupees(r.gain)}/yr, ${r.subsidyPercent}% subsidy)`)
              .join(", ")}.`
          : `आपके लिए उपयुक्त योजनाएँ: ${recs
              .map((r) => `${r.name} (+${rupees(r.gain)}/वर्ष, ${r.subsidyPercent}% अनुदान)`)
              .join(", ")}।`,
      )
    }
    if (openGaps.length) {
      parts.push(
        en
          ? `Pending entitlements to claim: ${openGaps.map((g) => g.name).join(", ")}.`
          : `जिन सरकारी हक़ के लिए आवेदन बाकी है: ${openGaps.map((g) => g.name).join(", ")}।`,
      )
    }
    if (!parts.length) {
      parts.push(
        en
          ? "No new pending schemes are listed right now. Check with your CRP after your next survey update."
          : "अभी कोई नई लंबित योजना दर्ज नहीं है। अगले सर्वे अपडेट पर अपनी CRP से पूछें।",
      )
    }
    return {
      provider: "fallback",
      model: "profile-summary",
      answer: parts.join(" "),
      suggestions,
      fallbackReason: reason,
    }
  }

  const todo = profile.tasks.items.filter((t) => !t.done)
  const answer = en
    ? `Your current annual income is ${rupees(profile.meter.income)} (${profile.meter.percent}% of the ₹1,00,000 Lakhpati goal, ${rupees(profile.meter.remaining)} remaining) across ${profile.meter.activeSources} income source(s). You have ${todo.length} open task(s).`
    : `आपकी वर्तमान वार्षिक आय ${rupees(profile.meter.income)} है (${profile.meter.activeSources} आय स्रोत, ₹1,00,000 लक्ष्य का ${profile.meter.percent}% पूरा, ${rupees(profile.meter.remaining)} बाकी)। आपके ${todo.length} कार्य अभी पूरे करने बाकी हैं।`

  return {
    provider: "fallback",
    model: "profile-summary",
    answer,
    suggestions,
    fallbackReason: reason,
  }
}

/** Answers a Didi's question grounded strictly in her own verified profile, schemes, and applications. */
export async function answerDidiHelp(
  mobile: string,
  question: string,
  history: DidiHelpTurn[] = [],
): Promise<DidiHelpReply> {
  const [profile, schemes] = await Promise.all([getDidiProfile(mobile), getDidiSchemes(mobile)])
  if (!profile) throw notFound(msg("इस मोबाइल नंबर से कोई दीदी प्रोफ़ाइल नहीं जुड़ी है"))

  const en = requestLang() === "en"
  const anonymizedContext = {
    location: `${profile.profile.village}, ${profile.profile.block}, ${profile.profile.district}`,
    shg: profile.profile.shg,
    income: {
      currentAnnualInr: profile.meter.income,
      targetInr: profile.meter.target,
      remainingInr: profile.meter.remaining,
      status: profile.meter.statusLabel,
      activeSources: profile.meter.activeSources,
      sources: profile.incomeSources.map((s) => ({
        name: s.name,
        quarters: s.months,
        netInr: s.net,
      })),
    },
    recommendedSchemes: schemes.recommendations.slice(0, 4).map((r) => ({
      name: r.name,
      department: r.department,
      gainInr: r.gain,
      subsidyPercent: r.subsidyPercent,
      docs: r.docs,
      office: r.office,
      interest: r.interest,
    })),
    openEntitlements: profile.gaps.filter((g) => g.open).map((g) => g.name),
    applications: profile.applications.map((a) => ({
      code: a.id,
      scheme: a.scheme,
      department: a.dept,
      status: a.status,
      amount: a.amount,
      subsidy: a.subsidy,
    })),
    tasks: {
      done: profile.tasks.done,
      total: profile.tasks.total,
    },
  }

  const recent = history
    .slice(-4)
    .map((h) => `${h.role === "user" ? "Didi" : "Sahayak"}: ${h.text}`)
    .join("\n")

  try {
    const res = await generateAiText({
      system:
        `You are "Didi Sahayak", a warm, supportive assistant for an SHG woman (Didi) under Chhattisgarh SRLM (Lakhpati Didi). ` +
        `Answer in simple, respectful ${aiReplyLang()} in 2-4 short sentences. ` +
        `Use ONLY the verified profile data below; never invent scheme amounts, dates, or statuses. ` +
        `If information is missing, gently advise her to talk to her CRP.`,
      prompt: `Verified Didi context:\n${JSON.stringify(anonymizedContext)}\n${recent ? `\nRecent chat:\n${recent}\n` : ""}\nDidi's question: ${question}`,
      maxTokens: 320,
    })
    return {
      provider: res.provider,
      model: res.model,
      answer: res.text,
      suggestions: quickSuggestions(en),
    }
  } catch (e) {
    return deterministicAnswer(
      question,
      profile,
      schemes,
      e instanceof Error ? e.message : "AI unavailable",
    )
  }
}
