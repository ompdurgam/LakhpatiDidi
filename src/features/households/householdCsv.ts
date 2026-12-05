import type { HouseholdRow } from "@/api/types"
import { translate as tr } from "@/i18n/tr"
import { buildCsv, downloadCsv } from "@/lib/csv"

const columns: [string, (r: HouseholdRow) => string | number][] = [
  ["HH ID", (r) => r.id],
  ["दीदी", (r) => r.name],
  ["गाँव", (r) => r.village],
  ["SHG", (r) => r.shg],
  ["VO", (r) => r.vo],
  ["CLF", (r) => r.clf],
  ["वर्ग", (r) => r.category],
  ["आय", (r) => r.income],
  ["स्रोत", (r) => r.sources],
  ["खुले आवेदन", (r) => r.applications],
  ["गैप", (r) => r.gaps],
  ["स्थिति", (r) => r.status],
]

/** CSV text (quoted, comma-separated) for the household register; headers follow the UI language. */
export function householdsToCsv(rows: HouseholdRow[]) {
  return buildCsv(
    columns.map(([header]) => tr(header)),
    rows.map((r) => columns.map(([, get]) => get(r))),
    "\n",
  )
}

/** Downloads the CSV; the BOM makes Excel read the Hindi text as UTF-8. */
export function downloadHouseholdsCsv(rows: HouseholdRow[]) {
  downloadCsv(
    `households-${new Date().toISOString().slice(0, 10)}.csv`,
    columns.map(([header]) => tr(header)),
    rows.map((r) => columns.map(([, get]) => get(r))),
    "\n",
  )
}
