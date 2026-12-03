import { afterEach, describe, expect, it, vi } from "vitest"

import { type AiSettings, generateAiJson, parseJsonBlock } from "./ai.ts"

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
  vi.restoreAllMocks()
})

describe("AI gateway", () => {
  it("parses JSON blocks with or without markdown fences", () => {
    expect(parseJsonBlock<{ ok: boolean }>('{"ok":true}')).toEqual({ ok: true })
    expect(parseJsonBlock<{ a: number }>('Here:\n```json\n{"a": 42}\n```')).toEqual({ a: 42 })
  })

  it("routes requests to Local Ollama when provider is local", async () => {
    const spy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: { content: '{"summary":"local ok"}' } }), {
        status: 200,
      }),
    )
    globalThis.fetch = spy as unknown as typeof fetch

    const settings: AiSettings = {
      provider: "local",
      model: "llama3.2:3b",
      localEndpoint: "http://127.0.0.1:11434",
      apiKey: null,
      enabled: true,
      updatedAt: null,
    }
    const res = await generateAiJson<{ summary: string }>({ system: "sys", prompt: "hi" }, settings)
    expect(res).toEqual({ provider: "local", model: "llama3.2:3b", data: { summary: "local ok" } })
    expect(spy.mock.calls[0][0]).toBe("http://127.0.0.1:11434/api/chat")
  })

  it("routes requests with image to Claude when provider is claude", async () => {
    const spy = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ content: [{ type: "text", text: '{"legible":true}' }] }), {
          status: 200,
        }),
      )
    globalThis.fetch = spy as unknown as typeof fetch

    const settings: AiSettings = {
      provider: "claude",
      model: "claude-sonnet-4-20250514",
      localEndpoint: "http://127.0.0.1:11434",
      apiKey: "sk-ant-test",
      enabled: true,
      updatedAt: null,
    }
    const res = await generateAiJson<{ legible: boolean }>(
      {
        system: "sys",
        prompt: "check",
        imageDataUrl: "data:image/jpeg;base64,/9j/4AAQ",
      },
      settings,
    )
    expect(res).toEqual({
      provider: "claude",
      model: "claude-sonnet-4-20250514",
      data: { legible: true },
    })
    expect(spy.mock.calls[0][0]).toBe("https://api.anthropic.com/v1/messages")
    const init = spy.mock.calls[0][1] as RequestInit
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe("sk-ant-test")
  })

  it("routes requests to Gemini when provider is gemini", async () => {
    const spy = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{"narrative":"ok"}' }] } }],
        }),
        { status: 200 },
      ),
    )
    globalThis.fetch = spy as unknown as typeof fetch

    const settings: AiSettings = {
      provider: "gemini",
      model: "gemini-2.5-flash",
      localEndpoint: "http://127.0.0.1:11434",
      apiKey: "gem-test-key",
      enabled: true,
      updatedAt: null,
    }
    const res = await generateAiJson<{ narrative: string }>(
      { system: "sys", prompt: "draft" },
      settings,
    )
    expect(res).toEqual({
      provider: "gemini",
      model: "gemini-2.5-flash",
      data: { narrative: "ok" },
    })
    expect(String(spy.mock.calls[0][0])).toContain(
      "generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=gem-test-key",
    )
  })

  it("rejects calls when AI is disabled by admin", async () => {
    await expect(
      generateAiJson(
        { system: "s", prompt: "p" },
        {
          provider: "local",
          model: "llama3.2:3b",
          localEndpoint: "http://127.0.0.1:11434",
          apiKey: null,
          enabled: false,
          updatedAt: null,
        },
      ),
    ).rejects.toThrow("AI disabled by admin")
  })
})
