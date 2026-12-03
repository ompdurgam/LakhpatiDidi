// Master data for the admin screens: schemes (CRUD for admins) and officer mappings.
import { Router } from "express"
import { z } from "zod"

import { exec, one, query } from "../../db/pool.ts"
import { requireRole } from "../../middleware/auth.ts"
import { badRequest, conflict, notFound } from "../../shared/errors.ts"
import { formatDate } from "../../shared/format.ts"
import { localizedName, msg } from "../../shared/i18n.ts"
import type { Row } from "../../shared/types.ts"
import { parse, text } from "../../shared/validation.ts"
import { audit } from "../audit/audit.service.ts"

export const schemesRouter = Router()

const schemeSelect = `
  SELECT s.*, d.code AS dept_code, d.name_hi AS dept_hi, d.name_en AS dept_en,
         (SELECT COUNT(*) FROM tbl_applications a WHERE a.scheme_id = s.id) AS applications
  FROM master_schemes s JOIN master_departments d ON d.id = s.department_id`

const toScheme = (r: Row) => ({
  code: r.code as string,
  name: localizedName(r),
  nameHi: r.name_hi as string,
  nameEn: (r.name_en as string | null) ?? "",
  department: localizedName(r, "dept"),
  departmentCode: r.dept_code as string,
  category: (r.category as string | null) ?? null,
  maxProjectCost: r.max_project_cost === null ? null : Number(r.max_project_cost),
  subsidyPercent: r.subsidy_percent === null ? null : Number(r.subsidy_percent),
  slaDays: Number(r.sla_days),
  active: Boolean(r.is_active),
  applications: Number(r.applications),
})

export const schemeCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9_]{2,30}$/, {
    error: () => msg("योजना कोड में केवल A–Z, 0–9 और _ (2–30 अक्षर) हों"),
  })

export const schemeInputSchema = z.object({
  nameHi: text("योजना नाम (हिंदी)", 150),
  nameEn: z.string().trim().max(150).catch(""),
  departmentCode: text("विभाग", 20),
  category: z.enum(["livelihood", "entitlement", "credit", "skill"]).default("livelihood"),
  maxProjectCost: z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? null : v),
    z.coerce
      .number({ error: () => msg("मान्य परियोजना लागत दर्ज करें") })
      .min(0)
      .max(100_000_000)
      .nullable(),
  ),
  subsidyPercent: z.coerce
    .number({ error: () => msg("अनुदान % 0 से 100 के बीच रखें") })
    .min(0)
    .max(100),
  slaDays: z.coerce
    .number({ error: () => msg("SLA दिन 1 से 365 के बीच रखें") })
    .int()
    .min(1)
    .max(365),
  active: z.boolean().default(true),
})

export const createSchemeSchema = schemeInputSchema.extend({
  code: schemeCodeSchema,
})

/** Every scheme (active or not) with its department and terms. */
schemesRouter.get("/", async (_req, res) => {
  const rows = await query<Row>(`${schemeSelect} ORDER BY s.is_active DESC, d.id, s.id`)
  res.json(rows.map(toScheme))
})

/** Adds a new scheme to master_schemes (Admin only). */
schemesRouter.post("/", requireRole("admin"), async (req, res) => {
  const input = parse(createSchemeSchema, req.body)
  const existing = await one<Row>("SELECT id FROM master_schemes WHERE code = ?", [input.code])
  if (existing) throw conflict(msg("यह योजना कोड पहले से मौजूद है"))
  const dept = await one<Row>("SELECT id FROM master_departments WHERE code = ?", [
    input.departmentCode,
  ])
  if (!dept) throw badRequest(msg("विभाग नहीं मिला"))

  await exec(
    `INSERT INTO master_schemes
       (code, department_id, name_hi, name_en, category, max_project_cost, subsidy_percent, sla_days, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.code,
      dept.id,
      input.nameHi,
      input.nameEn || input.nameHi,
      input.category,
      input.maxProjectCost,
      input.subsidyPercent,
      input.slaDays,
      input.active ? 1 : 0,
    ],
  )
  const created = await one<Row>(`${schemeSelect} WHERE s.code = ?`, [input.code])
  await audit(req, {
    action: "योजना मास्टर",
    details: `${input.code} • ${input.nameHi} जोड़ी गई`,
    entityType: "scheme",
    entityId: input.code,
  })
  res.status(201).json({
    scheme: toScheme(created!),
    message: msg("नई योजना जोड़ी गई"),
  })
})

/** Updates an existing scheme's terms or active status (Admin only). */
schemesRouter.put("/:code", requireRole("admin"), async (req, res) => {
  const code = parse(schemeCodeSchema, req.params.code)
  const input = parse(schemeInputSchema, req.body)
  const existing = await one<Row>("SELECT id FROM master_schemes WHERE code = ?", [code])
  if (!existing) throw notFound(msg("योजना नहीं मिली"))
  const dept = await one<Row>("SELECT id FROM master_departments WHERE code = ?", [
    input.departmentCode,
  ])
  if (!dept) throw badRequest(msg("विभाग नहीं मिला"))

  await exec(
    `UPDATE master_schemes
     SET department_id = ?, name_hi = ?, name_en = ?, category = ?,
         max_project_cost = ?, subsidy_percent = ?, sla_days = ?, is_active = ?
     WHERE code = ?`,
    [
      dept.id,
      input.nameHi,
      input.nameEn || input.nameHi,
      input.category,
      input.maxProjectCost,
      input.subsidyPercent,
      input.slaDays,
      input.active ? 1 : 0,
      code,
    ],
  )
  const updated = await one<Row>(`${schemeSelect} WHERE s.code = ?`, [code])
  await audit(req, {
    action: "योजना मास्टर",
    details: `${code} • ${input.nameHi} अपडेट हुई`,
    entityType: "scheme",
    entityId: code,
  })
  res.json({
    scheme: toScheme(updated!),
    message: msg("योजना मास्टर सुरक्षित हुआ"),
  })
})

/** Deletes an unreferenced scheme; schemes with linked records must be deactivated instead. */
schemesRouter.delete("/:code", requireRole("admin"), async (req, res) => {
  const code = parse(schemeCodeSchema, req.params.code)
  const existing = await one<Row>("SELECT id, name_hi FROM master_schemes WHERE code = ?", [code])
  if (!existing) throw notFound(msg("योजना नहीं मिली"))

  const refs = await one<Row>(
    `SELECT
       (SELECT COUNT(*) FROM tbl_applications WHERE scheme_id = ?) +
       (SELECT COUNT(*) FROM tbl_entitlement_gaps WHERE scheme_id = ?) +
       (SELECT COUNT(*) FROM tbl_dpr_drafts WHERE scheme_id = ?) +
       (SELECT COUNT(*) FROM tbl_scheme_interests WHERE scheme_id = ?) +
       (SELECT COUNT(*) FROM master_officer_mappings WHERE scheme_id = ?) AS total`,
    [existing.id, existing.id, existing.id, existing.id, existing.id],
  )
  if (Number(refs?.total ?? 0) > 0) {
    throw conflict(msg("इस योजना से जुड़े रिकॉर्ड मौजूद हैं — इसे निष्क्रिय करें"))
  }

  await exec("DELETE FROM master_schemes WHERE id = ?", [existing.id])
  await audit(req, {
    action: "योजना मास्टर",
    details: `${code} • ${existing.name_hi} हटाई गई`,
    entityType: "scheme",
    entityId: code,
  })
  res.json({ deleted: true, message: msg("योजना हटाई गई") })
})

export const officerMappingsRouter = Router()

/** Which officer (and backup) receives each block × department × scheme's applications. */
officerMappingsRouter.get("/", async (_req, res) => {
  const rows = await query<Row>(
    `SELECT m.id, m.is_active, b.name_hi AS block_hi, b.name_en AS block_en,
            d.name_hi AS dept_hi, d.name_en AS dept_en,
            s.name_hi AS scheme_hi, s.name_en AS scheme_en,
            o.name AS officer, k.name AS backup
     FROM master_officer_mappings m
     JOIN master_blocks b      ON b.id = m.block_id
     JOIN master_departments d ON d.id = m.department_id
     LEFT JOIN master_schemes s ON s.id = m.scheme_id
     JOIN master_users o       ON o.id = m.officer_user_id
     LEFT JOIN master_users k  ON k.id = m.backup_user_id
     ORDER BY b.name_en, d.id, s.id`,
  )
  res.json(
    rows.map((r) => ({
      id: r.id as number,
      block: localizedName(r, "block"),
      department: localizedName(r, "dept"),
      scheme: r.scheme_hi ? localizedName(r, "scheme") : null,
      officer: r.officer as string,
      backup: (r.backup as string | null) ?? null,
      active: Boolean(r.is_active),
    })),
  )
})

export const villageProfilesRouter = Router()

/** How many villages have a saved profile, and the most recently updated ones. */
villageProfilesRouter.get("/", async (_req, res) => {
  const rows = await query<Row>(
    `SELECT v.lgd_code, v.name_hi, v.name_en, b.name_hi AS block_hi, b.name_en AS block_en,
            p.updated_at, u.name AS updated_by, COUNT(*) OVER () AS total
     FROM tbl_village_profiles p
     JOIN master_villages v         ON v.id  = p.village_id
     JOIN master_gram_panchayats gp ON gp.id = v.gram_panchayat_id
     JOIN master_blocks b           ON b.id  = gp.block_id
     LEFT JOIN master_users u       ON u.id  = p.updated_by
     ORDER BY p.updated_at DESC LIMIT 20`,
  )
  res.json({
    total: Number(rows[0]?.total ?? 0),
    recent: rows.map((r) => ({
      code: r.lgd_code as string,
      village: localizedName(r),
      block: localizedName(r, "block"),
      updatedAt: formatDate(r.updated_at, true),
      updatedBy: (r.updated_by as string | null) ?? null,
    })),
  })
})
