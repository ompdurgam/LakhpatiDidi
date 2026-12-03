import { useEffect, useState } from "react"

import { api } from "@/api/client"
import { useResource } from "@/api/hooks"
import { Icon } from "@/components/ui/Icon"
import { useTr } from "@/i18n/tr"

type AiProvider = "local" | "claude" | "gemini"

type AiSettingsPayload = {
  provider: AiProvider
  model: string
  localEndpoint: string
  enabled: boolean
  hasApiKey: boolean
  apiKeySource: "db" | "env" | "none"
  maskedApiKey: string | null
  defaults?: Record<AiProvider, string>
}

const PROVIDER_META: {
  id: AiProvider
  title: string
  sub: string
  models: string[]
}[] = [
  {
    id: "local",
    title: "Local LLM (ऑन-प्रेम / Ollama)",
    sub: "डेटा आपके सर्वर से बाहर नहीं जाता",
    models: ["llama3.2:3b", "qwen2.5:7b", "llava:7b"],
  },
  {
    id: "claude",
    title: "Claude API (Anthropic)",
    sub: "टेक्स्ट व दस्तावेज़ फोटो विश्लेषण",
    models: ["claude-sonnet-4-20250514", "claude-3-5-haiku-latest"],
  },
  {
    id: "gemini",
    title: "Gemini API (Google)",
    sub: "तेज़ बहुभाषी व फोटो सत्यापन",
    models: ["gemini-2.5-flash", "gemini-2.5-pro"],
  },
]

export function AdminAiSettings({ onNotify }: { onNotify: (message: string) => void }) {
  const tr = useTr()
  const { data, setData } = useResource<AiSettingsPayload>("/ai-settings")
  const [provider, setProvider] = useState<AiProvider>("local")
  const [model, setModel] = useState("llama3.2:3b")
  const [localEndpoint, setLocalEndpoint] = useState("http://127.0.0.1:11434")
  const [apiKey, setApiKey] = useState("")
  const [clearApiKey, setClearApiKey] = useState(false)
  const [enabled, setEnabled] = useState(true)
  const [busy, setBusy] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    if (!data) return
    setProvider(data.provider)
    setModel(data.model)
    setLocalEndpoint(data.localEndpoint)
    setEnabled(data.enabled)
  }, [data])

  const selectProvider = (next: AiProvider) => {
    setProvider(next)
    const fallback = data?.defaults?.[next] ?? PROVIDER_META.find((p) => p.id === next)!.models[0]
    setModel(fallback)
    setTestResult(null)
  }

  const save = async () => {
    setBusy(true)
    setTestResult(null)
    try {
      const res = await api<{ settings: AiSettingsPayload; message: string }>("/ai-settings", {
        method: "PUT",
        body: {
          provider,
          model,
          localEndpoint,
          apiKey: apiKey.trim() || undefined,
          clearApiKey,
          enabled,
        },
      })
      setData({ ...res.settings, defaults: data?.defaults })
      setApiKey("")
      setClearApiKey(false)
      onNotify(res.message)
    } catch (e) {
      onNotify((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const test = async () => {
    setBusy(true)
    setTestResult(null)
    try {
      const res = await api<{ ok: boolean; message: string }>("/ai-settings/test", {
        body: {
          provider,
          model,
          localEndpoint,
          apiKey: apiKey.trim() || undefined,
        },
      })
      setTestResult({ ok: true, text: res.message })
    } catch (e) {
      setTestResult({ ok: false, text: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const currentMeta = PROVIDER_META.find((p) => p.id === provider)!
  return (
    <div className="ai-settings-admin">
      <section className="card">
        <div className="card-head">
          <div>
            <h3>{tr("AI / LLM प्रदाता चयन")}</h3>
            <p>{tr("योजना सलाह, DPR ड्राफ्ट और फोटो सत्यापन के लिए मॉडल तय करें")}</p>
          </div>
          <label className="ai-enable-toggle">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
            />
            <span>{enabled ? tr("AI चालू") : tr("AI बंद")}</span>
          </label>
        </div>

        <div className="ai-provider-grid">
          {PROVIDER_META.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`ai-provider-card ${provider === item.id ? "active" : ""}`}
              onClick={() => selectProvider(item.id)}
            >
              <strong>{tr(item.title)}</strong>
              <small>{tr(item.sub)}</small>
            </button>
          ))}
        </div>

        <div className="ai-config-fields">
          <label className="text-control">
            <span>{tr("मॉडल नाम")}</span>
            <input
              value={model}
              onChange={(event) => setModel(event.target.value)}
              placeholder={currentMeta.models[0]}
            />
            <div className="ai-model-presets">
              {currentMeta.models.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={model === preset ? "selected" : ""}
                  onClick={() => setModel(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
          </label>

          {provider === "local" ? (
            <label className="text-control">
              <span>{tr("Local LLM एंडपॉइंट URL")}</span>
              <input
                value={localEndpoint}
                onChange={(event) => setLocalEndpoint(event.target.value)}
                placeholder="http://127.0.0.1:11434"
              />
            </label>
          ) : (
            <div className="text-control">
              <span>{tr("API कुंजी (वैकल्पिक — .env कुंजी भी मान्य)")}</span>
              <input
                type="password"
                value={apiKey}
                onChange={(event) => {
                  setApiKey(event.target.value)
                  setClearApiKey(false)
                }}
                placeholder={
                  data?.hasApiKey
                    ? `${tr("सहेजी गई:")} ${data.maskedApiKey ?? "••••"}`
                    : tr("नई API कुंजी दर्ज करें")
                }
              />
              {data?.hasApiKey && (
                <small className="ai-key-status">
                  {data.apiKeySource === "env"
                    ? tr(".env से सक्रिय कुंजी उपयोग हो रही है")
                    : tr("एडमिन द्वारा सहेजी कुंजी सक्रिय है")}
                  {data.apiKeySource === "db" && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setClearApiKey(true)}
                    >
                      {tr("कुंजी हटाएँ")}
                    </button>
                  )}
                </small>
              )}
            </div>
          )}
        </div>

        {testResult && (
          <p className={`ai-test-status ${testResult.ok ? "ok" : "err"}`} role="status">
            <Icon name={testResult.ok ? "check" : "alert"} size={15} /> {testResult.text}
          </p>
        )}

        <div className="ai-settings-actions">
          <button type="button" className="secondary" disabled={busy} onClick={() => void test()}>
            {tr("कनेक्शन जाँचें")}
          </button>
          <button type="button" className="primary" disabled={busy} onClick={() => void save()}>
            {tr("AI सेटिंग सहेजें")}
          </button>
        </div>
      </section>
    </div>
  )
}
