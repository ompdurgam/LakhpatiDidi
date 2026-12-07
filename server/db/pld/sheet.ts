// Reads the state's Potential Lakhpati Didi workbook (first sheet, one Didi per
// row) as a stream, so the 6 lakh+ row file never sits in memory as XML.
import ExcelJS from "exceljs"

import { socialCategory } from "./places.ts"

export type PldRow = {
  district: string
  block: string
  panchayat: string
  village: string
  name: string
  memberCode: string
  shgName: string
  shgCode: string
  guardian: string
  category: ReturnType<typeof socialCategory>
  mobile: string | null
  activities: string[]
  activeQuarters: string[]
  totalIncome: number
}

export type RawPldFields = {
  district?: unknown
  block?: unknown
  panchayat?: unknown
  village?: unknown
  name?: unknown
  memberCode?: unknown
  shgName?: unknown
  shgCode?: unknown
  guardian?: unknown
  category?: unknown
  mobile?: unknown
  farmActivities?: unknown
  nonFarmActivities?: unknown
  otherActivities?: unknown
  q1Income?: unknown
  q2Income?: unknown
  q3Income?: unknown
  q4Income?: unknown
  totalIncome?: unknown
}

/** Required header text in the workbook → field. */
const REQUIRED_HEADERS: Record<string, keyof RawPldFields> = {
  District: "district",
  Block: "block",
  "Panchayat Name": "panchayat",
  "Village Name": "village",
  "Potential Lakhpati Didi Name": "name",
  "Potential Lakhpati Didi Code": "memberCode",
  "SHG Name": "shgName",
  "SHG Code": "shgCode",
  "Father / Spouse Name": "guardian",
  "Social Category": "category",
}

/** Optional DAR / contact header text → field. */
const OPTIONAL_HEADERS: Record<string, keyof RawPldFields> = {
  "Mobile Number": "mobile",
  "Farm Activities": "farmActivities",
  "Non-Farm Activities": "nonFarmActivities",
  "Other Activities": "otherActivities",
  "Q1 Income": "q1Income",
  "Q2 Income": "q2Income",
  "Q3 Income": "q3Income",
  "Q4 Income": "q4Income",
  "Total Income": "totalIncome",
}

const HEADERS: Record<string, keyof RawPldFields> = {
  ...REQUIRED_HEADERS,
  ...OPTIONAL_HEADERS,
}

const text = (value: unknown) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()

const code = (value: unknown) => {
  const s = text(value)
  return /^\d{6,20}$/.test(s) ? s : ""
}

const cleanMobile = (value: unknown): string | null => {
  const digits = text(value).replace(/\D/g, "")
  const ten =
    digits.length === 12 && digits.startsWith("91")
      ? digits.slice(2)
      : digits.length === 11 && digits.startsWith("0")
        ? digits.slice(1)
        : digits
  return /^[6-9]\d{9}$/.test(ten) ? ten : null
}

const money = (value: unknown) => {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0
}

const parseActivities = (...cols: unknown[]) => {
  const seen = new Set<string>()
  const out: string[] = []
  for (const col of cols) {
    for (const part of text(col).split(",")) {
      const clean = part.trim().slice(0, 80)
      if (!clean || clean === "-") continue
      const key = clean.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push(clean)
    }
  }
  return out
}

const QUARTERS = ["Q1", "Q2", "Q3", "Q4"] as const

/** Distributes a household's combined DAR income evenly across its reported activities. */
export function splitIncomeSources(totalIncome: number, activities: string[]) {
  if (totalIncome <= 0 && !activities.length) return []
  const names = activities.length ? activities : ["Other Income"]
  if (totalIncome <= 0) return names.map((name) => ({ name, amount: 0 }))
  const base = Math.floor((totalIncome * 100) / names.length) / 100
  const first = Math.round((totalIncome - base * (names.length - 1)) * 100) / 100
  return names.map((name, i) => ({ name, amount: i === 0 ? first : base }))
}

/** Builds one row; returns the reason when it cannot be imported. */
export function toPldRow(raw: RawPldFields): PldRow | string {
  const q = [money(raw.q1Income), money(raw.q2Income), money(raw.q3Income), money(raw.q4Income)]
  const quarterSum = Math.round(q.reduce((a, b) => a + b, 0) * 100) / 100
  const declared = money(raw.totalIncome)
  const totalIncome = declared > 0 ? declared : quarterSum
  const row: PldRow = {
    district: text(raw.district),
    block: text(raw.block),
    panchayat: text(raw.panchayat),
    village: text(raw.village),
    name: text(raw.name).slice(0, 120),
    memberCode: code(raw.memberCode),
    shgName: text(raw.shgName).slice(0, 150),
    shgCode: code(raw.shgCode),
    guardian: text(raw.guardian).slice(0, 120),
    category: socialCategory(text(raw.category)),
    mobile: cleanMobile(raw.mobile),
    activities: parseActivities(raw.farmActivities, raw.nonFarmActivities, raw.otherActivities),
    activeQuarters: QUARTERS.filter((_, i) => q[i] > 0),
    totalIncome,
  }
  if (!row.memberCode) return `invalid PLD code "${text(raw.memberCode)}"`
  if (!row.name) return "missing name"
  if (!row.district || !row.block || !row.panchayat || !row.village) return "missing place"
  return row
}

export async function readPldSheet(file: string) {
  const rows: PldRow[] = []
  const skipped: { line: number; reason: string }[] = []
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(file, {
    sharedStrings: "cache",
    worksheets: "emit",
    hyperlinks: "ignore",
    styles: "ignore",
  })
  for await (const sheet of reader) {
    let columns: Map<number, keyof RawPldFields> | undefined
    for await (const row of sheet) {
      const values = row.values as unknown[]
      if (!columns) {
        const found = new Map<number, keyof RawPldFields>()
        values.forEach((v, i) => HEADERS[text(v)] && found.set(i, HEADERS[text(v)]))
        columns = found
        const missing = Object.keys(REQUIRED_HEADERS).filter(
          (h) => ![...found.values()].includes(REQUIRED_HEADERS[h]),
        )
        if (missing.length) throw new Error(`missing columns: ${missing.join(", ")}`)
        continue
      }
      if (!values.some((v) => text(v))) continue
      const raw: RawPldFields = {}
      for (const [i, field] of columns) raw[field] = values[i]
      const parsed = toPldRow(raw)
      if (typeof parsed === "string") skipped.push({ line: row.number, reason: parsed })
      else rows.push(parsed)
    }
    break // first sheet only
  }
  return { rows, skipped }
}
