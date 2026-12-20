/**
 * Session cookie handling.
 *
 * A session is an opaque random token handed to the browser in an HttpOnly
 * cookie; only its SHA-256 hash is stored server-side. That sidesteps the JWT
 * pitfalls the accounts TODO warns about: no expiry math in the client, no
 * "valid signature but revoked" window — deleting the row logs the browser out
 * immediately, and banning/role changes take effect on the very next request.
 *
 * SameSite=Lax keeps the cookie off cross-site POSTs (the CSRF backstop, on top
 * of the explicit Origin check in app.ts). Secure turns on in production.
 */
import type { FastifyReply } from 'fastify'

export const SESSION_COOKIE = 'wembly_session'
export const OAUTH_STATE_COOKIE = 'wembly_oauth_state'

/** 30-day sessions: long enough to remember a player, short enough to rot. */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
/** Reset links live 30 minutes. */
export const RESET_TTL_MS = 30 * 60 * 1000

interface CookieBase {
  httpOnly: true
  sameSite: 'lax'
  path: string
  secure: boolean
}

function baseOptions(secure: boolean): CookieBase {
  return { httpOnly: true, sameSite: 'lax', path: '/', secure }
}

export function setSessionCookie(reply: FastifyReply, token: string, expiresAt: string, secure: boolean): void {
  const maxAge = Math.max(1, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000))
  reply.setCookie(SESSION_COOKIE, token, { ...baseOptions(secure), maxAge })
}

export function clearSessionCookie(reply: FastifyReply, secure: boolean): void {
  reply.clearCookie(SESSION_COOKIE, baseOptions(secure))
}