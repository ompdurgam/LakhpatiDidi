// SQL for applications and their events, documents and comments.
import { type Db, exec, one, query } from "../../db/pool.ts"
import { notFound } from "../../shared/errors.ts"
import { msg } from "../../shared/i18n.ts"
import type { Row } from "../../shared/types.ts"

// List columns directly over tbl_applications + masters (avoids triple-table subqueries on v_application_list).
const LIST = `SELECT
    a.id, a.app_code, a.status, a.sanctioned_amount, a.department_id,
    (a.status IN ('submitted','under_review','info_requested') AND CURDATE() > a.sla_due_on) AS is_overdue,
    DATEDIFF(CURDATE(), a.received_on) AS days_pending,
    GREATEST(DATEDIFF(CURDATE(), a.sla_due_on), 0) AS days_overdue,
    a.project_cost, a.subsidy_amount, a.received_on, a.sla_due_on,
    a.escalation_level, a.expected_income_gain, a.assigned_officer_id,
    h.hh_code, h.didi_name, h.didi_name_en, h.current_annual_income,
    v.name_hi AS village_name, v.name_en AS village_name_en,
    s.code AS scheme_code, s.name_hi AS scheme_name, s.name_en AS scheme_name_en,
    d.code AS department_code, d.name_hi AS department_name, d.name_en AS department_name_en,
    b.code AS block_code, b.name_hi AS block_name, b.name_en AS block_name_en,
    EXISTS (SELECT 1 FROM tbl_application_events e
            WHERE e.application_id = a.id AND e.event_type = 'income_active') AS income_active
  FROM tbl_applications a
  JOIN tbl_households h          ON h.id  = a.household_id
  JOIN master_villages v         ON v.id  = h.village_id
  JOIN master_gram_panchayats gp ON gp.id = v.gram_panchayat_id
  JOIN master_blocks b           ON b.id  = a.block_id
  JOIN master_schemes s          ON s.id  = a.scheme_id
  JOIN master_departments d      ON d.id  = a.department_id`

/**
 * Applications, optionally only those inside `area` (district / block areas by the
 * routing block b; GP / village areas by the Didi's village gp / v) and `departmentIds`.
 */
export const listApplications = (
  area?: { sql: string; params: unknown[] } | null,
  departmentIds?: number[],
  limit = 1000,
) =>
  query<Row>(
    `${LIST}
     WHERE ${departmentIds ? "a.department_id IN (?)" : "TRUE"}
     ${area ? `AND ${area.sql}` : ""}
     ORDER BY a.received_on DESC, a.app_code DESC
     LIMIT ?`,
    [
      ...(departmentIds ? [departmentIds.length ? departmentIds : [0]] : []),
      ...(area?.params ?? []),
      limit,
    ],
  )

export const findListRow = (code: string) => one<Row>(`${LIST} WHERE a.app_code = ?`, [code])

/** Checks whether `code` exists inside the given area & department scope. */
export async function applicationInScope(
  code: string,
  area?: { sql: string; params: unknown[] } | null,
  departmentIds?: number[],
): Promise<boolean> {
  const row = await one<Row>(
    `SELECT a.id FROM tbl_applications a
     JOIN tbl_households h          ON h.id  = a.household_id
     JOIN master_villages v         ON v.id  = h.village_id
     JOIN master_gram_panchayats gp ON gp.id = v.gram_panchayat_id
     JOIN master_blocks b           ON b.id  = a.block_id
     WHERE a.app_code = ?
       ${departmentIds ? "AND a.department_id IN (?)" : ""}
       ${area ? `AND ${area.sql}` : ""}`,
    [
      code,
      ...(departmentIds ? [departmentIds.length ? departmentIds : [0]] : []),
      ...(area?.params ?? []),
    ],
  )
  return Boolean(row)
}

/** Loads an application; with `forUpdate` the row is locked for the transaction. */
export async function findApplication(code: string, db?: Db, forUpdate = false) {
  const row = await one<Row>(
    `SELECT * FROM tbl_applications WHERE app_code = ?${forUpdate ? " FOR UPDATE" : ""}`,
    [code],
    db,
  )
  if (!row) throw notFound(msg("आवेदन नहीं मिला"))
  return row
}

export const findOfficer = (id: number | null) =>
  id ? one<Row>("SELECT name, designation FROM master_users WHERE id = ?", [id]) : undefined

export const listEvents = (applicationId: number) =>
  query<Row>(
    `SELECT e.event_type, e.note, e.created_at, u.name AS actor
     FROM tbl_application_events e LEFT JOIN master_users u ON u.id = e.actor_user_id
     WHERE e.application_id = ? ORDER BY e.created_at, e.id`,
    [applicationId],
  )

export const listDocuments = (applicationId: number) =>
  query<Row>(
    "SELECT doc_type, is_verified FROM tbl_application_documents WHERE application_id = ? ORDER BY id",
    [applicationId],
  )

export const listComments = (applicationId: number) =>
  query<Row>(
    `SELECT c.id, c.body, c.created_at, u.name, u.role
     FROM tbl_application_comments c JOIN master_users u ON u.id = c.user_id
     WHERE c.application_id = ? ORDER BY c.created_at, c.id`,
    [applicationId],
  )

export const updateApplication = (id: number, fields: Record<string, unknown>, db: Db) =>
  exec(
    `UPDATE tbl_applications SET ${Object.keys(fields)
      .map((column) => `${column} = ?`)
      .join(", ")} WHERE id = ?`,
    [...Object.values(fields), id],
    db,
  )

export type NewEvent = {
  applicationId: number
  type: string
  fromStatus: string | null
  toStatus: string | null
  note: string | null
  actorId: number
}

export const insertEvent = (event: NewEvent, db?: Db) =>
  exec(
    `INSERT INTO tbl_application_events
       (application_id, event_type, from_status, to_status, note, actor_user_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [event.applicationId, event.type, event.fromStatus, event.toStatus, event.note, event.actorId],
    db,
  )

export const insertEventsBatch = (events: NewEvent[], db?: Db) =>
  events.length
    ? exec(
        `INSERT INTO tbl_application_events
           (application_id, event_type, from_status, to_status, note, actor_user_id)
         VALUES ?`,
        [
          events.map((e) => [
            e.applicationId,
            e.type,
            e.fromStatus,
            e.toStatus,
            e.note,
            e.actorId,
          ]),
        ],
        db,
      )
    : Promise.resolve()

export const insertComment = (applicationId: number, userId: number, body: string, db?: Db) =>
  exec(
    "INSERT INTO tbl_application_comments (application_id, user_id, body) VALUES (?, ?, ?)",
    [applicationId, userId, body],
    db,
  )

export const lockOpenApplications = (
  codes: string[],
  statuses: string[],
  db: Db,
  area?: { sql: string; params: unknown[] } | null,
  departmentIds?: number[],
) =>
  query<Row>(
    `SELECT a.id, a.app_code, a.status, a.subsidy_amount
     FROM tbl_applications a
     JOIN tbl_households h          ON h.id  = a.household_id
     JOIN master_villages v         ON v.id  = h.village_id
     JOIN master_gram_panchayats gp ON gp.id = v.gram_panchayat_id
     JOIN master_blocks b           ON b.id  = a.block_id
     WHERE a.app_code IN (?) AND a.status IN (?)
       ${departmentIds ? "AND a.department_id IN (?)" : ""}
       ${area ? `AND ${area.sql}` : ""}
     FOR UPDATE`,
    [
      codes,
      statuses,
      ...(departmentIds ? [departmentIds.length ? departmentIds : [0]] : []),
      ...(area?.params ?? []),
    ],
    db,
  )
