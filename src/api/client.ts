// Typed fetch wrapper for the REST API (proxied at /api by Vite).
import i18n from "@/i18n"
import { translate } from "@/i18n/tr"
import { useSession } from "@/stores/session"

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const DEFAULT_TIMEOUT_MS = 30_000

export async function requestRaw(
  path: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  const token = useSession.getState().token
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        // The API answers (names, labels, messages) in the UI language.
        "Accept-Language": i18n.language === "en" ? "en" : "hi",
        ...init.headers,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    })
  } catch {
    throw new ApiError(0, translate("सर्वर से संपर्क नहीं हो सका। इंटरनेट/सर्वर जाँचें।"))
  } finally {
    window.clearTimeout(timer)
  }
  if (!response.ok && response.status === 401 && token && !path.startsWith("/auth/")) {
    useSession.getState().signOut()
  }
  return response
}

async function requestApi<T>(
  path: string,
  init: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  const response = await requestRaw(path, init, timeoutMs)
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new ApiError(
      response.status,
      (data as { error?: string }).error ?? translate("अनुरोध विफल रहा"),
    )
  }
  return data as T
}

export function api<T = unknown>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  return requestApi<T>(path, {
    method: options.method ?? (options.body ? "POST" : "GET"),
    headers: options.body ? { "Content-Type": "application/json" } : {},
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
}

/** Uploads a binary image Blob directly (no Base64 JSON overhead). */
export function uploadBinary<T = unknown>(path: string, blob: Blob): Promise<T> {
  return requestApi<T>(
    path,
    {
      method: "POST",
      headers: { "Content-Type": blob.type || "image/jpeg" },
      body: blob,
    },
    60_000,
  )
}

/** Fetches a binary file (e.g. Excel export) with session auth and error handling. */
export async function downloadBlob(path: string, fallbackName: string): Promise<void> {
  const response = await requestRaw(path, {}, 120_000)
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new ApiError(
      response.status,
      (data as { error?: string }).error ?? translate("डाउनलोड नहीं हो सका"),
    )
  }
  const blob = await response.blob()
  const match = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "")
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = match?.[1] ?? fallbackName
  a.click()
  URL.revokeObjectURL(url)
}
