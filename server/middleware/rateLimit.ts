import type { NextFunction, Request, Response } from "express"

import { HttpError } from "../shared/errors.ts"
import { msg } from "../shared/i18n.ts"

type Bucket = { count: number; resetAt: number }

/** Lightweight sliding-window rate limiter keyed by prefix + client IP (or user id). */
export function rateLimit(opts: {
  windowMs: number
  max: number
  prefix: string
  keyFn?: (req: Request, res: Response) => string
}) {
  const buckets = new Map<string, Bucket>()
  const cleanup = setInterval(
    () => {
      const now = Date.now()
      for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k)
    },
    Math.max(opts.windowMs, 60_000),
  )
  cleanup.unref?.()

  return (req: Request, res: Response, next: NextFunction) => {
    if (process.env.DISABLE_RATE_LIMIT === "true") return next()
    const now = Date.now()
    const rawKey = opts.keyFn ? opts.keyFn(req, res) : (req.ip ?? "unknown")
    const key = `${opts.prefix}:${rawKey}`
    const existing = buckets.get(key)
    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + opts.windowMs })
      return next()
    }
    existing.count += 1
    if (existing.count > opts.max) {
      return next(new HttpError(429, msg("बहुत अधिक प्रयास। 15 मिनट बाद पुनः प्रयास करें।")))
    }
    next()
  }
}
