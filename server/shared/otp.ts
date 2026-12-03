import type { PoolConnection } from "mysql2/promise"
import crypto from "node:crypto"

import { config } from "../config.ts"
import { exec, one } from "../db/pool.ts"
import { HttpError } from "./errors.ts"
import { maskMobile, sha256 } from "./format.ts"
import { msg } from "./i18n.ts"
import type { Row } from "./types.ts"

const otpHash = (mobile: string, otp: string) => sha256(`${mobile}:${otp}`)

/** Issues and stores a 6-digit OTP in `tbl_otp_requests` with 15-minute rate limiting. */
export async function issueOtp(mobile: string) {
  const recent = await one<Row>(
    "SELECT COUNT(*) AS n FROM tbl_otp_requests WHERE mobile = ? AND created_at > NOW() - INTERVAL 15 MINUTE",
    [mobile],
  )
  if ((recent?.n ?? 0) >= config.otpRequestsPer15Min)
    throw new HttpError(429, msg("बहुत अधिक प्रयास। 15 मिनट बाद पुनः प्रयास करें।"))

  const otp = String(crypto.randomInt(100000, 1000000))
  await exec(
    "INSERT INTO tbl_otp_requests (mobile, otp_hash, expires_at) VALUES (?, ?, NOW() + INTERVAL ? MINUTE)",
    [mobile, otpHash(mobile, otp), config.otpTtlMinutes],
  )
  // Production: send `otp` through the SMS gateway here.
  return {
    maskedMobile: maskMobile(mobile),
    expiresIn: config.otpTtlMinutes * 60,
    devOtp: config.otpDevMode ? otp : undefined,
  }
}

/** Verifies the latest unconsumed, unexpired OTP in `tbl_otp_requests` and returns its row id. */
export async function checkOtp(mobile: string, otp: string): Promise<number> {
  const request = await one<Row>(
    `SELECT id, otp_hash, attempts FROM tbl_otp_requests
     WHERE mobile = ? AND consumed_at IS NULL AND expires_at > NOW()
     ORDER BY id DESC LIMIT 1`,
    [mobile],
  )
  if (!request) throw new HttpError(400, msg("OTP की समय-सीमा समाप्त। नया OTP भेजें।"))
  if (request.attempts >= config.otpMaxAttempts)
    throw new HttpError(429, msg("बहुत अधिक गलत प्रयास। नया OTP भेजें।"))

  const matches = crypto.timingSafeEqual(
    Buffer.from(request.otp_hash, "hex"),
    Buffer.from(otpHash(mobile, otp), "hex"),
  )
  if (!matches) {
    await exec("UPDATE tbl_otp_requests SET attempts = attempts + 1 WHERE id = ?", [request.id])
    const left = config.otpMaxAttempts - request.attempts - 1
    throw new HttpError(401, msg("गलत OTP। {{left}} प्रयास शेष।", { left }))
  }
  return Number(request.id)
}

export const consumeOtp = (id: number, db?: PoolConnection) =>
  exec("UPDATE tbl_otp_requests SET consumed_at = NOW() WHERE id = ?", [id], db)
