import { Router } from "express"

import { query } from "./db/pool.ts"
import { requireAuth, requireRole } from "./middleware/auth.ts"
import { aiSettingsRouter } from "./modules/admin/aiSettings.routes.ts"
import { auditLogsRouter } from "./modules/admin/auditLogs.routes.ts"
import {
  officerMappingsRouter,
  schemesRouter,
  villageProfilesRouter,
} from "./modules/admin/masters.routes.ts"
import { surveySectionsRouter } from "./modules/admin/surveySections.routes.ts"
import { applicationsRouter } from "./modules/applications/applications.routes.ts"
import { authRouter, publicAuthRouter } from "./modules/auth/auth.routes.ts"
import { didiRouter } from "./modules/didi/didi.routes.ts"
import { dprRouter } from "./modules/dpr/dpr.routes.ts"
import { geoRouter } from "./modules/geo/geo.routes.ts"
import { householdsRouter } from "./modules/households/households.routes.ts"
import { metaRouter } from "./modules/meta/meta.routes.ts"
import { monitoringRouter } from "./modules/monitoring/monitoring.routes.ts"
import { broadcastsRouter } from "./modules/notifications/broadcasts.routes.ts"
import {
  notificationsRouter,
  publicNotificationsRouter,
} from "./modules/notifications/notifications.routes.ts"
import { recommendationsRouter } from "./modules/recommendations/recommendations.routes.ts"
import { resolvePhotoPath } from "./modules/surveys/photoStorage.ts"
import { surveysRouter } from "./modules/surveys/surveys.routes.ts"
import { usersRouter } from "./modules/users/users.routes.ts"
import { HttpError } from "./shared/errors.ts"
import { msg } from "./shared/i18n.ts"

/** All /api routes. Each feature module owns its router. */
export function apiRouter() {
  const api = Router()

  // Public
  api.get("/health", async (_req, res) => {
    await query("SELECT 1")
    res.json({ ok: true })
  })
  api.use("/auth", publicAuthRouter)
  api.use("/notifications", publicNotificationsRouter)
  // Unguessable 128-bit UUID sharded photos so <img> tags cache cleanly without Bearer headers.
  api.get("/media/:a/:b/:file", (req, res) => {
    const resolved = resolvePhotoPath(`${req.params.a}/${req.params.b}/${req.params.file}`)
    if (!resolved) return res.status(404).end()
    res.setHeader("Content-Type", resolved.mime)
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable")
    res.sendFile(resolved.filePath, (err) => {
      if (err && !res.headersSent) res.status(404).end()
    })
  })

  // Signed-in
  api.use(requireAuth)
  api.use("/auth", authRouter)
  api.use("/didi", didiRouter)
  api.use("/notifications", notificationsRouter)

  // A Didi account reaches only her own profile (above), never staff data below.
  api.use((_req, res, next) =>
    res.locals.user?.role === "didi"
      ? next(new HttpError(403, msg("यह जानकारी आपकी भूमिका के लिए उपलब्ध नहीं है")))
      : next(),
  )
  api.use("/meta", metaRouter)
  api.use("/geo", geoRouter)
  api.use("/monitoring", monitoringRouter)
  api.use("/recommendations", recommendationsRouter)
  api.use("/dpr", dprRouter)
  api.use("/applications", applicationsRouter)
  api.use("/households", householdsRouter)
  api.use("/surveys", surveysRouter)
  // Full contact details of every account: admins only.
  api.use("/users", requireRole("admin"), usersRouter)
  api.use("/ai-settings", requireRole("admin"), aiSettingsRouter)
  api.use("/survey-sections", surveySectionsRouter)
  api.use("/audit-logs", requireRole("admin", "state", "district", "block"), auditLogsRouter)
  api.use("/schemes", schemesRouter)
  api.use(
    "/officer-mappings",
    requireRole("admin", "state", "district", "block"),
    officerMappingsRouter,
  )
  api.use("/village-profiles", villageProfilesRouter)
  api.use("/broadcasts", broadcastsRouter)

  api.use((_req, _res, next) => next(new HttpError(404, msg("API endpoint नहीं मिला"))))
  return api
}
