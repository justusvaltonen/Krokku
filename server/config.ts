/**
 * Server configuration, parsed once from the environment.
 *
 * Every value has a development-safe default so `pnpm server` boots with zero
 * setup; production deployments are expected to override PORT/DB_PATH/
 * APP_ORIGIN/NODE_ENV and the admin + OAuth credentials (see server/.env.example).
 */

export type MailMode = 'log' | 'smtp'

export interface SmtpConfig {
  host: string
  port: number
  /** Implicit TLS (port 465). Plain connections still upgrade with STARTTLS when offered. */
  secure: boolean
  /** Empty when the relay needs no login (local test servers). */
  user: string
  pass: string
  /** Sender address, for example `Wembly <no-reset@example.com>`. */
  from: string
}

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
  /** Listen address: 127.0.0.1 keeps it local; 0.0.0.0 accepts other machines. */
  host: string
  port: number
  /** SQLite file path ('memory: ':memory: for tests). */
  dbPath: string
  /** Public origin of the client app — reset links + OAuth redirect base. */
  appOrigin: string
  trustLoopbackProxy: boolean
  production: boolean
  /** Secure cookie flag: always true in production, false on plain-http dev. */
  secureCookies: boolean
  admin: { email: string; username: string; password: string } | null
  google: { clientId: string; clientSecret: string } | null
  mailMode: MailMode
  /** SMTP relay settings; null unless MAIL_MODE=smtp. */
  smtp: SmtpConfig | null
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

  const mailMode: MailMode = str(env.MAIL_MODE) === 'smtp' ? 'smtp' : 'log'
  const mailHost = str(env.MAIL_HOST)
  const mailPort = int(env.MAIL_PORT, 587)
  const secureRaw = str(env.MAIL_SECURE).toLowerCase()
  const mailSecure = secureRaw ? ['1', 'true', 'yes', 'on'].includes(secureRaw) : mailPort === 465
  const mailUser = str(env.MAIL_USER)
  const mailPass = str(env.MAIL_PASS)
  const mailFrom = str(env.MAIL_FROM)
  let smtp: SmtpConfig | null = null
  if (mailMode === 'smtp') {
    if (!mailHost) throw new Error('MAIL_MODE=smtp needs MAIL_HOST (the SMTP relay address).')
    if (!mailFrom) throw new Error('MAIL_MODE=smtp needs MAIL_FROM (the sender address).')
    if (Boolean(mailUser) !== Boolean(mailPass)) {
      throw new Error('MAIL_USER and MAIL_PASS must be set together, or both left empty.')
    }
    smtp = { host: mailHost, port: mailPort, secure: mailSecure, user: mailUser, pass: mailPass, from: mailFrom }
  }

  return {
    host: str(env.HOST) || '127.0.0.1',
    port: Number(str(env.PORT)) || 8787,
    dbPath: str(env.DB_PATH) || 'server/data/wembly.db',
    appOrigin: str(env.APP_ORIGIN) || 'http://localhost:5173',
    trustLoopbackProxy: str(env.TRUST_LOOPBACK_PROXY) === '1',
    production,
    secureCookies: production,
    admin: adminEmail && adminPassword ? { email: adminEmail, username: str(env.ADMIN_USERNAME) || 'admin', password: adminPassword } : null,
    google: clientId && clientSecret ? { clientId, clientSecret } : null,
    mailMode,
    smtp,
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