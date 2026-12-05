import { query, transaction } from "../../db/pool.ts"
import { badRequest, HttpError, notFound } from "../../shared/errors.ts"
import { today } from "../../shared/format.ts"
import { msg } from "../../shared/i18n.ts"
import type { Row, SessionUser } from "../../shared/types.ts"
import { parse } from "../../shared/validation.ts"
import { sessionCondition } from "../auth/assignments.ts"
import { notifyApplication } from "../notifications/notifications.applications.ts"
import { type ApplicationStatus, OPEN_STATUSES } from "./applications.labels.ts"
import { toApplicationDetail, toApplicationRow } from "./applications.mapper.ts"
import * as repo from "./applications.repository.ts"
import { actions, assertAllowed, isActionName } from "./applications.workflow.ts"

async function userScope(user: SessionUser) {
  const area = await sessionCondition(user)
  const own =
    user.role === "department"
      ? (
          await query<Row>(
            `SELECT DISTINCT department_id FROM master_user_assignments
             WHERE user_id = ? AND role = 'department' AND department_id IS NOT NULL`,
            [user.id],
          )
        ).map((r) => r.department_id as number)
      : []
  return { area, departments: own.length ? own : undefined }
}

export async function assertApplicationAccess(code: string, user: SessionUser) {
  const { area, departments } = await userScope(user)
  if (!(await repo.applicationInScope(code, area, departments))) {
    throw notFound(msg("आवेदन नहीं मिला"))
  }
}

/** Applications of households inside the areas of the session's role (all for statewide roles). */
export async function listApplications(user: SessionUser, limit = 1000) {
  const { area, departments } = await userScope(user)
  return (await repo.listApplications(area, departments, limit)).map(toApplicationRow)
}

export async function getApplicationDetail(code: string, user?: SessionUser) {
  if (user) await assertApplicationAccess(code, user)
  const listRow = await repo.findListRow(code)
  if (!listRow) throw notFound(msg("आवेदन नहीं मिला"))
  const application = await repo.findApplication(code)
  const [officer, events, documents, comments] = await Promise.all([
    repo.findOfficer(application.assigned_officer_id),
    repo.listEvents(application.id),
    repo.listDocuments(application.id),
    repo.listComments(application.id),
  ])
  return toApplicationDetail({ listRow, application, officer, events, documents, comments })
}

const FIELD_ALLOWED_ACTIONS = new Set(["deliver", "follow_up"])

/** Runs one workflow action inside a transaction; returns the success message. */
export async function performAction(
  code: string,
  body: Record<string, unknown>,
  user: SessionUser,
) {
  const name = body.action
  if (!isActionName(name)) throw badRequest(msg("अज्ञात कार्यवाही"))
  if (user.role === "field" && !FIELD_ALLOWED_ACTIONS.has(name)) {
    throw new HttpError(403, msg("यह जानकारी आपकी भूमिका के लिए उपलब्ध नहीं है"))
  }
  await assertApplicationAccess(code, user)
  return transaction(async (db) => {
    const application = await repo.findApplication(code, db, true)
    assertAllowed(name, application.status as ApplicationStatus)
    const action = actions[name]
    // Each entry validates its own input before touching the database.
    const input = parse(action.schema, body)
    return (action.run as (i: unknown, c: unknown) => Promise<string>)(input, {
      application,
      actorId: user.id,
      db,
    })
  })
}

/** Sanctions every still-open application in `codes` within the caller's scope at its subsidy amount. */
export async function bulkSanction(codes: string[], user: SessionUser) {
  if (!codes.length) throw badRequest(msg("कोई आवेदन नहीं चुना गया"))
  const { area, departments } = await userScope(user)
  const sanctionDate = today()
  const dateStamp = sanctionDate.replace(/-/g, "")
  const sanctioned = await transaction(async (db) => {
    const rows = await repo.lockOpenApplications(codes, OPEN_STATUSES, db, area, departments)
    if (!rows.length) return []
    const events: repo.NewEvent[] = []
    for (const a of rows) {
      const orderNo = `BULK/${dateStamp}/${a.id}`
      await repo.updateApplication(
        a.id,
        {
          status: "sanctioned",
          sanction_order_no: orderNo,
          sanction_date: sanctionDate,
          sanctioned_amount: a.subsidy_amount,
        },
        db,
      )
      events.push({
        applicationId: a.id,
        type: "sanctioned",
        fromStatus: a.status as string,
        toStatus: "sanctioned",
        note: `सामूहिक स्वीकृति • आदेश सं. ${orderNo}`,
        actorId: user.id,
      })
    }
    await repo.insertEventsBatch(events, db)
    for (const a of rows) {
      await notifyApplication(a.id, "sanctioned", { actorId: user.id }, db)
    }
    return rows.map((r) => r.app_code as string)
  })
  return { sanctioned, skipped: codes.filter((c) => !sanctioned.includes(c)) }
}

export async function addComment(code: string, user: SessionUser, body: string) {
  await assertApplicationAccess(code, user)
  const application = await repo.findApplication(code)
  await repo.insertComment(application.id, user.id, body)
}
