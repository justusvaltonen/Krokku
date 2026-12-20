/**
 * Server configuration, parsed once from the environment.
 *
 * Every value has a development-safe default so `pnpm server` boots with zero
 * setup; production deployments are expected to override PORT/DB_PATH/
 * APP_ORIGIN/NODE_ENV and the admin + OAuth credentials (see server/.env.example).
 */

export type MailMode = 'log' | 'smtp'

export interface RateLimits {
  /** Registration attempts per IP per minute. */
  register: number
  /** Login attempts per identifier per minute (and a wider per-IP budget). */
  login: number
  loginIp: number
  /** Forgot-password attempts per IP / per email address per 10 minutes. */
  forgotIp: number
  forgotEmail: number
  /** Reset attempts per IP per minute. */
  reset: number
}

export interface ServerConfig {
  port: number
  /** SQLite file path ('memory: ':memory: for tests). */
  dbPath: string
  /** Public origin of the client app — reset links + OAuth redirect base. */
  appOrigin: string
  production: boolean
  /** Secure cookie flag: always true in production, false on plain-http dev. */
  secureCookies: boolean
  admin: { email: string; username: string; password: string } | null
  google: { clientId: string; clientSecret: string } | null
  mailMode: MailMode
  rateLimits: RateLimits
}

function str(value: string | undefined): string {
  return (value ?? '').trim()
}

/** Positive-integer env override with a fallback default. */
function int(value: string | undefined, fallback: number): number {
  const parsed = Number(str(value))
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

/** Parse configuration from an env-like record (defaults target local dev). */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const production = str(env.NODE_ENV) === 'production'
  const adminEmail = (str(env.ADMIN_EMAIL) || '').toLowerCase()
  const adminPassword = str(env.ADMIN_PASSWORD)
  const clientId = str(env.GOOGLE_CLIENT_ID)
  const clientSecret = str(env.GOOGLE_CLIENT_SECRET)

  return {
    port: Number(str(env.PORT)) || 8787,
    dbPath: str(env.DB_PATH) || 'server/data/wembly.db',
    appOrigin: str(env.APP_ORIGIN) || 'http://localhost:5173',
    production,
    secureCookies: production,
    admin: adminEmail && adminPassword ? { email: adminEmail, username: str(env.ADMIN_USERNAME) || 'admin', password: adminPassword } : null,
    google: clientId && clientSecret ? { clientId, clientSecret } : null,
    mailMode: str(env.MAIL_MODE) === 'smtp' ? 'smtp' : 'log',
    rateLimits: {
      register: int(env.RATE_REGISTER, 5),
      login: int(env.RATE_LOGIN, 10),
      loginIp: int(env.RATE_LOGIN_IP, 30),
      forgotIp: int(env.RATE_FORGOT_IP, 5),
      forgotEmail: int(env.RATE_FORGOT_EMAIL, 3),
      reset: int(env.RATE_RESET, 10),
    },
  }
}