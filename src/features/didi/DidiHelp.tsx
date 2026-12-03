import { type FormEvent, useState } from "react"
import { useTranslation } from "react-i18next"

import { api } from "@/api/client"
import { Card } from "@/components/ui/Card"
import { EmptyState } from "@/components/ui/EmptyState"
import { Icon } from "@/components/ui/Icon"
import { PageSkeleton } from "@/components/ui/PageSkeleton"
import { useTr } from "@/i18n/tr"

import { useDidi } from "./useDidi"

type ChatMessage = {
  id: string
  role: "user" | "assistant"
  text: string
  provider?: string
  model?: string
}

type HelpResponse = {
  provider: string
  model: string
  answer: string
  suggestions: string[]
}

const DEFAULT_PROMPTS = [
  "मुझे कौन सी योजना मिल सकती है?",
  "मेरे आवेदन की स्थिति क्या है?",
  "लखपति बनने के लिए क्या करूँ?",
  "मेरी आय और स्रोत बताओ",
]

type SpeechWindow = Window & {
  SpeechRecognition?: new () => {
    lang: string
    interimResults: boolean
    onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
    onerror: (() => void) | null
    onend: (() => void) | null
    start: () => void
  }
  webkitSpeechRecognition?: SpeechWindow["SpeechRecognition"]
}

/** Didi's self-service AI assistant ("Didi Sahayak"): voice/text Q&A grounded on her own record. */
export function DidiHelp() {
  const tr = useTr()
  const { i18n } = useTranslation()
  const { data, isLoading, error } = useDidi()
  const [question, setQuestion] = useState("")
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [listening, setListening] = useState(false)
  const [askError, setAskError] = useState("")

  if (error) return <EmptyState>{(error as Error).message}</EmptyState>
  if (isLoading || !data) return <PageSkeleton />

  const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window
  const speechRecCtor =
    typeof window !== "undefined"
      ? ((window as SpeechWindow).SpeechRecognition ??
        (window as SpeechWindow).webkitSpeechRecognition)
      : undefined

  const speak = (text: string) => {
    if (!canSpeak) return
    window.speechSynthesis.cancel()
    const utter = new SpeechSynthesisUtterance(text)
    utter.lang = i18n.language === "en" ? "en-IN" : "hi-IN"
    window.speechSynthesis.speak(utter)
  }

  const ask = async (raw: string) => {
    const clean = raw.trim()
    if (clean.length < 2 || busy) return
    setAskError("")
    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: "user", text: clean }
    const history = messages.slice(-6).map((m) => ({ role: m.role, text: m.text }))
    setMessages((prev) => [...prev, userMsg])
    setQuestion("")
    setBusy(true)
    try {
      const res = await api<HelpResponse>("/didi/me/help", {
        body: { question: clean, history },
      })
      const reply: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        text: res.answer,
        provider: res.provider,
        model: res.model,
      }
      setMessages((prev) => [...prev, reply])
      if (res.suggestions?.length) setSuggestions(res.suggestions)
    } catch (e) {
      setAskError(e instanceof Error ? e.message : tr("अनुरोध विफल रहा"))
    } finally {
      setBusy(false)
    }
  }

  const startVoice = () => {
    if (!speechRecCtor || listening || busy) return
    const rec = new speechRecCtor()
    rec.lang = i18n.language === "en" ? "en-IN" : "hi-IN"
    rec.interimResults = false
    setListening(true)
    rec.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? ""
      if (transcript.trim()) {
        setQuestion(transcript.trim())
        void ask(transcript)
      }
    }
    rec.onerror = () => setListening(false)
    rec.onend = () => setListening(false)
    rec.start()
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    void ask(question)
  }

  const chips = suggestions.length ? suggestions : DEFAULT_PROMPTS.map((p) => tr(p))

  return (
    <div className="page didi-page">
      <div className="didi-page-head">
        <span className="eyebrow">{tr("आपके लिए")}</span>
        <h2>{tr("दीदी सहायक")}</h2>
        <p>
          {tr("अपनी आय, योजनाओं, दस्तावेज़ों और आवेदन की स्थिति के बारे में सरल भाषा में पूछें।")}
        </p>
      </div>

      <Card className="didi-help-card">
        <div className="didi-help-chips">
          {chips.map((prompt) => (
            <button key={prompt} type="button" disabled={busy} onClick={() => void ask(prompt)}>
              {prompt}
            </button>
          ))}
        </div>

        <div className="didi-help-thread" aria-live="polite">
          {messages.length === 0 ? (
            <div className="didi-help-welcome">
              <Icon name="help" size={22} />
              <p>
                {tr(
                  "नमस्ते {{name}} जी! ऊपर दिए गए किसी सवाल पर टैप करें या नीचे अपना प्रश्न लिखें।",
                  { name: data.profile.name },
                )}
              </p>
            </div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className={`didi-help-msg ${m.role}`}>
                <p>{m.text}</p>
                {m.role === "assistant" && (
                  <div className="didi-help-meta">
                    {m.provider && (
                      <span className="ai-provider-badge">
                        {m.provider === "fallback" ? tr("सहायक सारांश") : m.provider.toUpperCase()}{" "}
                        • {m.model}
                      </span>
                    )}
                    {canSpeak && (
                      <button type="button" className="text-button" onClick={() => speak(m.text)}>
                        {tr("सुनें")}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
          {busy && <p className="didi-help-thinking">{tr("जवाब तैयार हो रहा है…")}</p>}
        </div>

        {askError && (
          <p className="form-error" role="alert">
            {askError}
          </p>
        )}

        <form className="didi-help-form" onSubmit={onSubmit}>
          <input
            value={question}
            maxLength={400}
            disabled={busy}
            placeholder={tr("यहाँ अपना प्रश्न लिखें…")}
            aria-label={tr("यहाँ अपना प्रश्न लिखें…")}
            onChange={(event) => setQuestion(event.target.value)}
          />
          {speechRecCtor && (
            <button
              type="button"
              className={`secondary ${listening ? "listening" : ""}`}
              disabled={busy}
              onClick={startVoice}
            >
              {listening ? tr("सुन रहा है…") : tr("बोलें")}
            </button>
          )}
          <button type="submit" className="primary" disabled={busy || question.trim().length < 2}>
            {tr("पूछें")}
          </button>
        </form>
      </Card>
    </div>
  )
}
