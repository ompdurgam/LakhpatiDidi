import { Router } from "express"
import { z } from "zod"

import { query } from "../../db/pool.ts"
import { currentUser, requireRole } from "../../middleware/auth.ts"
import { badRequest } from "../../shared/errors.ts"
import { formatDate, initials } from "../../shared/format.ts"
import { localized, msg } from "../../shared/i18n.ts"
import type { Row } from "../../shared/types.ts"
import { codeList, parse } from "../../shared/validation.ts"
import { audit } from "../audit/audit.service.ts"
import { HOUSEHOLD_AREA_JOIN, sessionCondition } from "../auth/assignments.ts"
import { invalidateVillageStats } from "../monitoring/monitoring.area.ts"
import { householdCode } from "../surveys/surveys.schemas.ts"
import { exportHouseholds } from "./households.export.ts"
import { categoryHi, lifecycleHi, type LifecycleStatus } from "./households.labels.ts"
import { addMonthlyIncome, getTracker } from "./households.tracker.ts"

const toHouseholdRow = (
  r: Row,
  openApps: Map<number, number>,
  openGaps: Map<number, number>,
) => ({
  id: r.hh_code,
  name: localized(r, "didi_name"),
  initials: initials(r.didi_name_en, r.didi_name),
  village: localized(r, "village_name"),
  shg: r.shg_name ?? "—",
  vo: r.vo_name ?? "—",
  clf: r.clf_name ?? "—",
  income: Number(r.current_annual_income),
  sources: Number(r.active_income_sources),
  applications: openApps.get(r.id) ?? 0,
  gaps: openGaps.get(r.id) ?? 0,
  updated: formatDate(r.updated_at),
  status: msg(lifecycleHi[r.lifecycle_status as LifecycleStatus]),
  category: msg(categoryHi[r.social_category]),
  special: r.special_status === "NONE" ? "—" : r.special_status,
  pld: Boolean(r.is_pld),
})

const bulkActions = {
  assign_crp: "CRP को सौंपा गया",
  export: "निर्यात किया गया",
  reminder: "रिमाइंडर भेजा गया",
} as const

const bulkBody = z.object({
  codes: codeList(1000),
  action: z.enum(Object.keys(bulkActions) as [keyof typeof bulkActions], {
    error: () => msg("अज्ञात कार्यवाही"),
  }),
})

export const householdsRouter = Router()

/** At most this many register rows per request (default 500 to keep payloads fast). */
const REGISTER_MAX = 5000

/** The register for the session's areas, most recent first, aggregating counts only for the picked page. */
householdsRouter.get("/", async (req, res) => {
  const area = await sessionCondition(currentUser(res))
  const limit = z.coerce.number().int().min(1).max(REGISTER_MAX).catch(500).parse(req.query.limit)
  const rows = await query<Row>(
    `SELECT h.id, h.hh_code, h.didi_name, h.didi_name_en, h.social_category, h.special_status,
            h.is_pld, h.current_annual_income, h.active_income_sources, h.lifecycle_status, h.updated_at,
            v.name_hi AS village_name, v.name_en AS village_name_en,
            shg.name AS shg_name, vo.name AS vo_name, c.name AS clf_name
     FROM (SELECT h.id FROM tbl_households h ${area ? `${HOUSEHOLD_AREA_JOIN} WHERE ${area.sql}` : ""}
           ORDER BY h.hh_code DESC LIMIT ?) pick
     JOIN tbl_households h ON h.id = pick.id
     JOIN master_villages v ON v.id = h.village_id
     LEFT JOIN master_shgs shg ON shg.id = h.shg_id
     LEFT JOIN master_village_organisations vo ON vo.id = shg.vo_id
     LEFT JOIN master_clfs c ON c.id = vo.clf_id
     ORDER BY h.hh_code DESC`,
    [...(area?.params ?? []), limit],
  )
  const ids = rows.map((r) => r.id as number)
  const [appCounts, gapCounts] = ids.length
    ? await Promise.all([
        query<Row>(
          `SELECT household_id, COUNT(*) AS n FROM tbl_applications
           WHERE household_id IN (?) AND status NOT IN ('rejected','delivered')
           GROUP BY household_id`,
          [ids],
        ),
        query<Row>(
          `SELECT household_id, COUNT(*) AS n FROM tbl_entitlement_gaps
           WHERE household_id IN (?) AND status = 'open'
           GROUP BY household_id`,
          [ids],
        ),
      ])
    : [[], []]
  const openApps = new Map(appCounts.map((r) => [r.household_id as number, Number(r.n)]))
  const openGaps = new Map(gapCounts.map((r) => [r.household_id as number, Number(r.n)]))
  res.json(rows.map((r) => toHouseholdRow(r, openApps, openGaps)))
})

householdsRouter.post(
  "/bulk",
  requireRole("block", "district", "state", "admin"),
  async (req, res) => {
    const { codes, action } = parse(bulkBody, req.body)
    if (!codes.length) throw badRequest(msg("कोई परिवार नहीं चुना गया"))
    const label = bulkActions[action]
    const sample = `${codes.slice(0, 5).join(", ")}${codes.length > 5 ? "…" : ""}`
    await audit(req, {
      action: "परिवार कार्यवाही",
      details: `${codes.length} परिवार: ${label} (${sample})`,
      entityType: "household",
    })
    res.json({ message: msg("{{n}} परिवार: {{action}}", { n: codes.length, action: msg(label) }) })
  },
)

/** Excel of every Didi on record in the session's areas (block, district, state, admin). */
householdsRouter.get(
  "/export",
  requireRole("block", "district", "state", "admin"),
  async (req, res) => {
    await audit(req, { action: "PLD सूची डाउनलोड", details: "Excel", entityType: "household" })
    await exportHouseholds(currentUser(res), res)
  },
)

/** One Didi's journey, applications, gaps and monthly income. */
householdsRouter.get("/:code/tracker", async (req, res) => {
  const { code } = parse(z.object({ code: householdCode }), req.params)
  res.json(await getTracker(code, currentUser(res)))
})

/** Records this month's income from one source. */
householdsRouter.post("/:code/income", async (req, res) => {
  const { code } = parse(z.object({ code: householdCode }), req.params)
  await addMonthlyIncome(code, req.body, currentUser(res))
  invalidateVillageStats()
  await audit(req, {
    action: "मासिक आय दर्ज",
    details: `${code}: ${String(req.body?.source)} ₹${Number(req.body?.amount)}`,
    entityType: "household",
    entityId: code,
  })
  res.status(201).json({ message: msg("आय दर्ज हुई") })
})
