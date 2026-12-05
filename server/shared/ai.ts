import { exec, one } from "../db/pool.ts"
import { badRequest } from "./errors.ts"
import { msg, requestLang } from "./i18n.ts"
import type { Row } from "./types.ts"

export type AiProvider = "local" | "claude" | "gemini"

export type AiSettings = {
  provider: AiProvider
  model: string
  localEndpoint: string
  apiKey: string | null
  enabled: boolean
  updatedAt: string | null
}

export type PublicAiSettings = {
  provider: AiProvider
  model: string
  localEndpoint: string
  enabled: boolean
  hasApiKey: boolean
  apiKeySource: "db" | "env" | "none"
  maskedApiKey: string | null
  updatedAt: string | null
}

export const DEFAULT_MODELS: Record<AiProvider, string> = {
  local: "llama3.2:3b",
  claude: "claude-sonnet-4-20250514",
  gemini: "gemini-2.5-flash",
}

const DEFAULT_LOCAL_ENDPOINT = process.env.LOCAL_LLM_URL ?? "http://127.0.0.1:11434"
const AI_TIMEOUT_MS = 25_000

const maskSecret = (key: string | null | undefined) => {
  if (!key) return null
  if (key.length <= 8) return "••••"
  return `${key.slice(0, 6)}••••${key.slice(-4)}`
}

const envKeyFor = (provider: AiProvider) => {
  if (provider === "claude") return process.env.ANTHROPIC_API_KEY?.trim() || null
  if (provider === "gemini") return process.env.GEMINI_API_KEY?.trim() || null
  return null
}

export async function getAiSettings(): Promise<AiSettings> {
  try {
    const row = await one<Row>(
      "SELECT provider, model, local_endpoint, api_key, enabled, updated_at FROM master_ai_settings WHERE id = 1",
    )
    if (row) {
      const provider = (row.provider as AiProvider) || "local"
      return {
        provider,
        model: String(row.model || DEFAULT_MODELS[provider]),
        localEndpoint: String(row.local_endpoint || DEFAULT_LOCAL_ENDPOINT),
        apiKey: (row.api_key as string | null) ?? null,
        enabled: Boolean(row.enabled),
        updatedAt: row.updated_at ? String(row.updated_at) : null,
      }
    }
  } catch {
    // Allow tests or unmigrated DBs to fall back cleanly.
  }
  return {
    provider: "local",
    model: DEFAULT_MODELS.local,
    localEndpoint: DEFAULT_LOCAL_ENDPOINT,
    apiKey: null,
    enabled: true,
    updatedAt: null,
  }
}

export async function getPublicAiSettings(): Promise<PublicAiSettings> {
  const s = await getAiSettings()
  const envKey = envKeyFor(s.provider)
  const effectiveKey = s.apiKey || envKey
  return {
    provider: s.provider,
    model: s.model,
    localEndpoint: s.localEndpoint,
    enabled: s.enabled,
    hasApiKey: Boolean(effectiveKey),
    apiKeySource: s.apiKey ? "db" : envKey ? "env" : "none",
    maskedApiKey: maskSecret(effectiveKey),
    updatedAt: s.updatedAt,
  }
}

function validateLocalEndpoint(raw: string): string {
  try {
    const parsed = new URL(raw)
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("protocol")
    const host = parsed.hostname.toLowerCase()
    const allowPrivate = process.env.LOCAL_LLM_ALLOW_PRIVATE === "true"
    const isBlockedMeta =
      host === "169.254.169.254" ||
      host.startsWith("169.254.") ||
      host === "metadata.google.internal" ||
      host === "0.0.0.0"
    const isPrivateNonLoopback =
      !allowPrivate &&
      (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || host.endsWith(".internal"))
    if (isBlockedMeta || isPrivateNonLoopback) throw new Error("host")
    return raw
  } catch {
    throw badRequest(msg("मान्य Local LLM URL दर्ज करें"))
  }
}

export async function saveAiSettings(
  input: {
    provider: AiProvider
    model?: string
    localEndpoint?: string
    apiKey?: string
    clearApiKey?: boolean
    enabled: boolean
  },
  userId: number,
) {
  const current = await getAiSettings()
  const model = input.model?.trim() || DEFAULT_MODELS[input.provider]
  const localEndpoint =
    input.localEndpoint?.trim() || current.localEndpoint || DEFAULT_LOCAL_ENDPOINT
  if (input.provider === "local") validateLocalEndpoint(localEndpoint)
  const nextKey = input.clearApiKey
    ? null
    : input.apiKey?.trim()
      ? input.apiKey.trim()
      : current.apiKey

  await exec(
    `INSERT INTO master_ai_settings (id, provider, model, local_endpoint, api_key, enabled, updated_by)
     VALUES (1, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       provider = VALUES(provider),
       model = VALUES(model),
       local_endpoint = VALUES(local_endpoint),
       api_key = VALUES(api_key),
       enabled = VALUES(enabled),
       updated_by = VALUES(updated_by)`,
    [input.provider, model, localEndpoint, nextKey, input.enabled ? 1 : 0, userId],
  )
  return getPublicAiSettings()
}

export type AiRequest = {
  system: string
  prompt: string
  imageDataUrl?: string
  maxTokens?: number
}

export type AiResult = {
  text: string
  provider: AiProvider
  model: string
}

function splitDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl.trim())
  return m ? { mimeType: m[1].toLowerCase(), base64: m[2] } : null
}

async function callLocal(settings: AiSettings, req: AiRequest): Promise<AiResult> {
  const base = settings.localEndpoint.replace(/\/+$/, "")
  const image = req.imageDataUrl ? splitDataUrl(req.imageDataUrl) : null
  const body = {
    model: settings.model || DEFAULT_MODELS.local,
    stream: false,
    messages: [
      { role: "system", content: req.system },
      {
        role: "user",
        content: req.prompt,
        ...(image ? { images: [image.base64] } : {}),
      },
    ],
    options: { num_predict: req.maxTokens ?? 700 },
  }
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(AI_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`Local LLM HTTP ${res.status}`)
  const data = (await res.json()) as {
    message?: { content?: string }
    choices?: { message?: { content?: string } }[]
  }
  const text = data.message?.content ?? data.choices?.[0]?.message?.content ?? ""
  if (!text.trim()) throw new Error("Empty Local LLM response")
  return { text: text.trim(), provider: "local", model: body.model }
}

async function callClaude(settings: AiSettings, req: AiRequest): Promise<AiResult> {
  const apiKey = settings.apiKey || envKeyFor("claude")
  if (!apiKey) throw new Error("Missing Claude API key")
  const model = settings.model || DEFAULT_MODELS.claude
  const image = req.imageDataUrl ? splitDataUrl(req.imageDataUrl) : null
  const content: Record<string, unknown>[] = []
  if (image) {
    content.push({
      type: "image",
      source: { type: "base64", media_type: image.mimeType, data: image.base64 },
    })
  }
  content.push({ type: "text", text: req.prompt })

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: req.maxTokens ?? 700,
      system: req.system,
      messages: [{ role: "user", content }],
    }),
    signal: AbortSignal.timeout(AI_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`Claude API HTTP ${res.status}`)
  const data = (await res.json()) as { content?: { type: string; text?: string }[] }
  const text = (data.content ?? [])
    .filter((b) => b.type === "text" && b.text)
    .map((b) => b.text)
    .join("\n")
    .trim()
  if (!text) throw new Error("Empty Claude response")
  return { text, provider: "claude", model }
}

async function callGemini(settings: AiSettings, req: AiRequest): Promise<AiResult> {
  const apiKey = settings.apiKey || envKeyFor("gemini")
  if (!apiKey) throw new Error("Missing Gemini API key")
  const model = settings.model || DEFAULT_MODELS.gemini
  const image = req.imageDataUrl ? splitDataUrl(req.imageDataUrl) : null
  const parts: Record<string, unknown>[] = [{ text: req.prompt }]
  if (image) {
    parts.push({ inline_data: { mime_type: image.mimeType, data: image.base64 } })
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: req.system }] },
      contents: [{ role: "user", parts }],
      generationConfig: { maxOutputTokens: req.maxTokens ?? 700, temperature: 0.3 },
    }),
    signal: AbortSignal.timeout(AI_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`Gemini API HTTP ${res.status}`)
  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[]
  }
  const text = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? "")
    .join("\n")
    .trim()
  if (!text) throw new Error("Empty Gemini response")
  return { text, provider: "gemini", model }
}

/** Runs text/vision generation through the Admin-configured AI provider (local, Claude, or Gemini). */
export async function generateAiText(req: AiRequest, override?: AiSettings): Promise<AiResult> {
  const settings = override ?? (await getAiSettings())
  if (!settings.enabled) throw new Error("AI disabled by admin")
  if (settings.provider === "claude") return callClaude(settings, req)
  if (settings.provider === "gemini") return callGemini(settings, req)
  return callLocal(settings, req)
}

/** Extracts a JSON object from an LLM response (handling markdown code fences). */
export function parseJsonBlock<T>(raw: string): T {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw)
  const candidate = (fenced ? fenced[1] : raw).trim()
  const start = candidate.indexOf("{")
  const end = candidate.lastIndexOf("}")
  if (start === -1 || end === -1 || end <= start) throw new Error("No JSON object in AI output")
  return JSON.parse(candidate.slice(start, end + 1)) as T
}

export async function generateAiJson<T>(
  req: AiRequest,
  override?: AiSettings,
): Promise<{
  data: T
  provider: AiProvider
  model: string
}> {
  const res = await generateAiText(req, override)
  return { data: parseJsonBlock<T>(res.text), provider: res.provider, model: res.model }
}

/** Tests live connectivity to the configured provider without persisting anything. */
export async function testAiConnection(override?: Partial<AiSettings>) {
  const current = await getAiSettings()
  const effective: AiSettings = {
    ...current,
    ...override,
    apiKey: override?.apiKey?.trim() || current.apiKey,
    enabled: true,
  }
  if (effective.provider === "local") validateLocalEndpoint(effective.localEndpoint)
  const res = await generateAiText(
    {
      system: "Reply with a short OK confirmation.",
      prompt: 'Respond with JSON: {"ok":true}',
      maxTokens: 40,
    },
    effective,
  )
  return { ok: true, provider: res.provider, model: res.model }
}

export const aiReplyLang = () => (requestLang() === "en" ? "English" : "Hindi (Devanagari)")
