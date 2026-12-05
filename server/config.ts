// Runtime configuration, read once from the environment (.env via --env-file).
import path from "node:path"

export const config = {
  port: Number(process.env.API_PORT ?? 4000),
  /** When true the OTP is returned by the API (no SMS gateway). */
  otpDevMode:
    process.env.OTP_DEV_MODE !== undefined
      ? process.env.OTP_DEV_MODE === "true"
      : process.env.NODE_ENV !== "production",
  otpTtlMinutes: 5,
  otpMaxAttempts: 5,
  otpRequestsPer15Min: 5,
  sessionHours: 12,
  jsonLimit: "5mb",
  maxPhotoBytes: 512 * 1024,
  dbPoolLimit: Number(process.env.DB_POOL_LIMIT ?? 30),
  photoDir: path.resolve(
    process.env.PHOTO_STORAGE_DIR ?? path.resolve(import.meta.dirname, "..", "storage", "photos"),
  ),
  db: {
    host: process.env.DB_HOST ?? "127.0.0.1",
    port: Number(process.env.DB_PORT ?? 3306),
    user: process.env.DB_USER ?? "root",
    password: process.env.DB_PASSWORD ?? "",
    database: process.env.DB_NAME ?? "lakhpati_didi",
  },
} as const
