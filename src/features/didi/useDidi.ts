import { useQuery } from "@tanstack/react-query"

import { api } from "@/api/client"
import type { ApplicationDetail, ApplicationRow } from "@/api/types"
import { useSession } from "@/stores/session"

export type DidiProfileData = {
  profile: {
    code: string
    name: string
    initials: string
    guardian: string | null
    age: number | null
    mobile: string
    photo?: string | null
    category: string
    special: string | null
    pld: boolean
    village: string
    panchayat: string
    block: string
    district: string
    shg: string | null
    vo: string | null
    clf: string | null
  }
  meter: {
    income: number
    target: number
    threshold: number
    remaining: number
    percent: number
    status: "in_progress" | "threshold" | "lakhpati" | "single_source" | "gap"
    statusLabel: string
    activeSources: number
  }
  incomeSources: { name: string; months: string[]; gross: number; cost: number; net: number }[]
  gaps: { code: string; name: string; department: string; open: boolean; identifiedOn: string }[]
  /** Monthly income recorded by her CRP, last 12 months (YYYY-MM), oldest first. */
  monthlyIncome: { month: string; amount: number }[]
  /** Every entitlement from her latest survey, missing first. */
  entitlements: { name: string; department: string; status: "received" | "pending" | "missing" }[]
  applications: ApplicationRow[]
  tasks: { items: DidiTask[]; done: number; total: number; percent: number }
}

export type DidiTask = {
  id: string
  kind: "second_source" | "scheme_gap" | "info_requested" | "delivery" | "lakhpati"
  done: boolean
  application?: string
  scheme?: string
}

/** The signed-in Didi's own profile (the API finds it from her verified mobile). */
export function useDidi() {
  // Only a Didi session has a profile; staff pages (e.g. the shell's tab bar) must not ask.
  const isDidi = useSession((s) => Boolean(s.token) && s.role === "didi")
  return useQuery({
    queryKey: ["didi", "me"],
    queryFn: () => api<DidiProfileData>("/didi/me"),
    enabled: isDidi,
    staleTime: 60_000,
    retry: false,
  })
}

/** Full detail of one of her own applications. */
export function useDidiApplication(code: string) {
  return useQuery({
    queryKey: ["didi", "me", "applications", code],
    queryFn: () => api<ApplicationDetail>(`/didi/me/applications/${encodeURIComponent(code)}`),
    staleTime: 60_000,
    retry: false,
  })
}
