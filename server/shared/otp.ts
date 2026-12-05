import type { PoolConnection } from "mysql2/promise"
import crypto from "node:crypto"

import { config } from "../config.ts"
import { exec, one, transaction } from "../db/pool.ts"
import { HttpError } from "./errors.ts"
import { maskMobile, sha256 } from "./format.ts"
import { msg } from "./i18n.ts"
import type { Row } from "./types.ts"

export type OtpPurpose = "login" | "consent"

const otpHash = (mobile: string, otp: string) => sha256(`${mobile}:${otp}`)

/** Issues and stores a 6-digit OTP in `tbl_otp_requests` scoped by purpose. */
export async function issueOtp(mobile: string, purpose: OtpPurpose = "login") {
  const recent = await one<Row>(
    `SELECT COUNT(*) AS n FROM tbl_otp_requests
     WHERE mobile = ? AND purpose = ? AND created_at > NOW() - INTERVAL 15 MINUTE`,
    [mobile, purpose],
  )
  if ((recent?.n ?? 0) >= config.otpRequestsPer15Min)
    throw new HttpError(429, msg("बहुत अधिक प्रयास। 15 मिनट बाद पुनः प्रयास करें।"))

  const otp = String(crypto.randomInt(100000, 1000000))
  await exec(
    `INSERT INTO tbl_otp_requests (mobile, purpose, otp_hash, expires_at)
     VALUES (?, ?, ?, NOW() + INTERVAL ? MINUTE)`,
    [mobile, purpose, otpHash(mobile, otp), config.otpTtlMinutes],
  )
  // Production: send `otp` through the SMS gateway here.
  return {
    maskedMobile: maskMobile(mobile),
    expiresIn: config.otpTtlMinutes * 60,
    devOtp: config.otpDevMode ? otp : undefined,
  }
}

/** Verifies the latest OTP inside a row lock so concurrent attempts cannot race past otpMaxAttempts. */
export async function checkOtp(
  mobile: string,
  otp: string,
  purpose: OtpPurpose = "login",
  db?: PoolConnection,
): Promise<number> {
  const run = async (conn: PoolConnection) => {
    const request = await one<Row>(
      `SELECT id, otp_hash, attempts FROM tbl_otp_requests
       WHERE mobile = ? AND purpose = ? AND consumed_at IS NULL AND expires_at > NOW()
       ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      [mobile, purpose],
      conn,
    )
    if (!request) throw new HttpError(400, msg("OTP की समय-सीमा समाप्त। नया OTP भेजें।"))
    if (request.attempts >= config.otpMaxAttempts)
      throw new HttpError(429, msg("बहुत अधिक गलत प्रयास। नया OTP भेजें।"))

    const matches = crypto.timingSafeEqual(
      Buffer.from(request.otp_hash, "hex"),
      Buffer.from(otpHash(mobile, otp), "hex"),
    )
    if (!matches) {
      await exec(
        "UPDATE tbl_otp_requests SET attempts = attempts + 1 WHERE id = ?",
        [request.id],
        conn,
      )
      // Commit failed attempt count before throwing so transaction() rollback won't erase it.
      await conn.commit()
      const left = config.otpMaxAttempts - request.attempts - 1
      throw new HttpError(401, msg("गलत OTP। {{left}} प्रयास शेष।", { left }))
    }
    return Number(request.id)
  }
  return db ? run(db) : transaction(run)
}

export const consumeOtp = (id: number, db?: PoolConnection) =>
  exec("UPDATE tbl_otp_requests SET consumed_at = NOW() WHERE id = ?", [id], db)

/** Atomically checks and consumes an OTP in a single locked transaction (for consent verification). */
export function verifyAndConsumeOtp(mobile: string, otp: string, purpose: OtpPurpose = "consent") {
  return transaction(async (db) => {
    const id = await checkOtp(mobile, otp, purpose, db)
    await consumeOtp(id, db)
    return id
  })
}
