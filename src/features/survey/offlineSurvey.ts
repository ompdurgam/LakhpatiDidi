// Field work without a reliable network: drafts and queued submissions (with
// binary photo Blobs) are stored in IndexedDB via Dexie instead of 5 MB localStorage.
import Dexie, { type Table } from "dexie"
import { useCallback, useEffect, useState } from "react"

import { api, ApiError, uploadBinary } from "@/api/client"
import type { IncomeEntry } from "@/features/survey/types"
import { useSession } from "@/stores/session"

export type LocalDraft = {
  responses: Record<string, string>
  incomeEntries: IncomeEntry[]
  step: number
  livelihoods: string[]
  /** Legacy inline photo or server URL; new captures store binary photoBlob instead. */
  photo?: string
  photoBlob?: Blob
  photoAt?: string
  savedAt: string
}

export type OutboxItem = {
  id: string
  userId?: number
  name: string
  body: unknown
  photoBlob?: Blob
  photoKey?: string
  queuedAt: string
  /** Set when the server refused it (e.g. a missing field), so it is not retried blindly. */
  error?: string
}

type StoredDraft = LocalDraft & { key: string; userId: number }

class OfflineSurveyDb extends Dexie {
  drafts!: Table<StoredDraft, string>
  outbox!: Table<OutboxItem, string>

  constructor() {
    super("lakhpati_didi_offline")
    this.version(1).stores({
      drafts: "key, userId, savedAt",
      outbox: "id, userId, queuedAt",
    })
  }
}

const hasIndexedDb = typeof indexedDB !== "undefined"
const db = hasIndexedDb ? new OfflineSurveyDb() : null
const memDrafts = new Map<string, StoredDraft>()
const memOutbox = new Map<string, OutboxItem>()

const userId = () => useSession.getState().user?.id ?? 0
const draftKey = (household?: string) => `${userId()}:${household ?? "new"}`
const legacyDraftKey = (household?: string) => `ld.survey-draft:${userId()}:${household ?? "new"}`
const legacyOutboxKey = () => `ld.survey-outbox:${userId()}`

const listeners = new Set<() => void>()
const changed = () => listeners.forEach((fn) => fn())
let outboxSnapshot: OutboxItem[] = []

function refreshSnapshotFromMemory() {
  const uid = userId()
  outboxSnapshot = [...memOutbox.values()]
    .filter((i) => (i.userId ?? 0) === uid)
    .sort((a, b) => a.queuedAt.localeCompare(b.queuedAt))
  changed()
}

async function syncOutboxSnapshot(): Promise<OutboxItem[]> {
  if (!db) {
    refreshSnapshotFromMemory()
    return outboxSnapshot
  }
  const uid = userId()
  await migrateLegacyOutbox(uid)
  const items = await db.outbox.where("userId").equals(uid).sortBy("queuedAt")
  outboxSnapshot = items
  changed()
  return items
}

async function migrateLegacyOutbox(uid: number) {
  if (!db) return
  try {
    const raw = localStorage.getItem(legacyOutboxKey())
    if (!raw) return
    const legacy = JSON.parse(raw) as OutboxItem[]
    if (Array.isArray(legacy) && legacy.length) {
      await db.outbox.bulkPut(legacy.map((i) => ({ ...i, userId: uid })))
    }
    localStorage.removeItem(legacyOutboxKey())
  } catch {
    /* ignore damaged legacy localStorage */
  }
}

export async function loadDraft(household?: string): Promise<LocalDraft | null> {
  const key = draftKey(household)
  if (!db) return memDrafts.get(key) ?? null
  const existing = await db.drafts.get(key)
  if (existing) return existing
  // One-time migration of any legacy localStorage draft.
  try {
    const raw = localStorage.getItem(legacyDraftKey(household))
    if (!raw) return null
    const parsed = JSON.parse(raw) as LocalDraft
    await db.drafts.put({ ...parsed, key, userId: userId() })
    localStorage.removeItem(legacyDraftKey(household))
    return parsed
  } catch {
    return null
  }
}

export async function saveDraft(household: string | undefined, draft: LocalDraft): Promise<void> {
  const key = draftKey(household)
  // Session-scoped blob: URLs cannot survive reloads; store photoBlob instead.
  const photo = draft.photo?.startsWith("blob:") ? undefined : draft.photo
  const record: StoredDraft = { ...draft, photo, key, userId: userId() }
  if (!db) {
    memDrafts.set(key, record)
    return
  }
  await db.drafts.put(record)
}

export async function clearDraft(household?: string): Promise<void> {
  const key = draftKey(household)
  if (!db) {
    memDrafts.delete(key)
    return
  }
  await db.drafts.delete(key)
  try {
    localStorage.removeItem(legacyDraftKey(household))
  } catch {
    /* ignore */
  }
}

/** Clears test-only in-memory storage (IndexedDB uses Dexie in browsers). */
export function resetOfflineStoreForTest() {
  memDrafts.clear()
  memOutbox.clear()
  outboxSnapshot = []
  changed()
}

export const readOutbox = (): OutboxItem[] => outboxSnapshot

/** Keeps a survey (and its binary photo Blob) in IndexedDB when offline. */
export async function queueSurvey(name: string, body: unknown, photoBlob?: Blob): Promise<void> {
  const uid = userId()
  const item: OutboxItem = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    userId: uid,
    name,
    body,
    ...(photoBlob ? { photoBlob } : {}),
    queuedAt: new Date().toISOString(),
  }
  if (!db) {
    memOutbox.set(item.id, item)
    refreshSnapshotFromMemory()
    return
  }
  await db.outbox.put(item)
  await syncOutboxSnapshot()
}

async function patchOutboxItem(id: string, patch: Partial<OutboxItem>): Promise<void> {
  if (!db) {
    const cur = memOutbox.get(id)
    if (cur) {
      memOutbox.set(id, { ...cur, ...patch })
      refreshSnapshotFromMemory()
    }
    return
  }
  await db.outbox.update(id, patch)
  await syncOutboxSnapshot()
}

export async function removeFromOutbox(id: string): Promise<void> {
  if (!db) {
    memOutbox.delete(id)
    refreshSnapshotFromMemory()
    return
  }
  await db.outbox.delete(id)
  await syncOutboxSnapshot()
}

const SYNC_CONCURRENCY = 2
let flushing = false

async function sendQueuedItem(item: OutboxItem): Promise<"sent" | "offline" | "error"> {
  try {
    let photoKey = item.photoKey
    if (!photoKey && item.photoBlob) {
      const uploaded = await uploadBinary<{ photoKey: string }>("/surveys/photos", item.photoBlob)
      photoKey = uploaded.photoKey
      // Persist photoKey right away so a survey retry never re-uploads the binary photo.
      await patchOutboxItem(item.id, { photoKey, photoBlob: undefined })
    }
    const payload =
      photoKey && item.body && typeof item.body === "object"
        ? { ...(item.body as Record<string, unknown>), photoKey }
        : item.body
    await api("/surveys", { body: payload })
    await removeFromOutbox(item.id)
    return "sent"
  } catch (e) {
    if (e instanceof ApiError && e.status === 0) return "offline"
    await patchOutboxItem(item.id, { error: (e as Error).message })
    return "error"
  }
}

/** Sends waiting surveys with bounded concurrency (photo uploaded once, then JSON). */
export async function flushOutbox(): Promise<number> {
  if (flushing) return 0
  flushing = true
  let sent = 0
  try {
    const queue = (await syncOutboxSnapshot()).filter((i) => !i.error)
    for (let i = 0; i < queue.length; i += SYNC_CONCURRENCY) {
      const batch = queue.slice(i, i + SYNC_CONCURRENCY)
      const results = await Promise.all(batch.map(sendQueuedItem))
      sent += results.filter((r) => r === "sent").length
      if (results.includes("offline")) break
    }
  } finally {
    flushing = false
  }
  return sent
}

/** Outbox items, network state, and sync action; syncs by itself when back online. */
export function useOutbox(onSent?: (n: number) => void) {
  const [items, setItems] = useState(readOutbox)
  const [online, setOnline] = useState(() => navigator.onLine)
  const sync = useCallback(async () => {
    const n = await flushOutbox()
    if (n) onSent?.(n)
  }, [onSent])
  useEffect(() => {
    const refresh = () => setItems(readOutbox())
    const goOnline = () => {
      setOnline(true)
      void sync()
    }
    const goOffline = () => setOnline(false)
    listeners.add(refresh)
    window.addEventListener("online", goOnline)
    window.addEventListener("offline", goOffline)
    const timer = window.setInterval(() => void sync(), 60_000)
    void syncOutboxSnapshot().then(() => sync())
    return () => {
      listeners.delete(refresh)
      window.removeEventListener("online", goOnline)
      window.removeEventListener("offline", goOffline)
      window.clearInterval(timer)
    }
  }, [sync])
  return { items, online, sync }
}
