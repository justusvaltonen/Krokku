/**
 * Auth routes: register, login, logout, session, forgot/reset password and the
 * Google OAuth start/callback.
 *
 * Enumeration posture:
 *  - login answers one generic "invalid credentials" for unknown user, wrong
 *    password and unverified states alike (with equal-work hashing behind it);
 *  - forgot always answers the same 202 regardless of whether the address
 *    exists, so the endpoint can't be used to probe for accounts.
 */
import { timingSafeEqual } from 'node:crypto'
import type { FastifyInstance, FastifyReply } from 'fastify'

import {
  type AppContext,
  HttpError,
  currentUser,
  rateLimit,
  readBody,
  readString,
} from '../context'
import type { PublicUser } from '../types'
import {
  consumePasswordReset,
  createPasswordReset,
  createSession,
  deleteSessionByToken,
  getUserByEmail,
  getUserById,
  getUserByUsername,
  getUserByIdentifier,
  getUserByGoogleSub,
  createUser,
  linkGoogleAccount,
  revokeAllSessions,
  setUserPassword,
  ids,
} from '../repos'
import {
  OAUTH_STATE_COOKIE,
  RESET_TTL_MS,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  clearSessionCookie,
  setSessionCookie,
} from '../auth/session'
import { hashPassword, validateEmail, validatePassword, validateUsername, verifyPassword } from '../auth/passwords'
import { passwordResetMail } from '../auth/mailer'
import { buildGoogleAuthUrl, exchangeCode, fetchGoogleProfile } from '../auth/google'

function pub(user: { id: string; username: string; email: string; provider: 'password' | 'google'; role: 'player' | 'admin'; createdAt: string }): PublicUser {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    provider: user.provider,
    role: user.role,
    createdAt: user.createdAt,
  }
}

/** Fixed-path redirects only — a query can never steer where auth sends you. */
function appRedirect(ctx: AppContext, suffix: string): string {
  return `${ctx.config.appOrigin.replace(/\/$/, '')}/${suffix}`
}

function stateMatches(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false
  return timingSafeEqual(Buffer.from(a), Buffer.from(b))
}

export async function authRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  // --- register ------------------------------------------------------------
  app.post('/api/auth/register', async (request, reply) => {
    rateLimit(ctx, request, 'register', ctx.config.rateLimits.register, 60_000)
    const body = readBody(request)
    const username = readString(body, 'username', 64)
    const email = readString(body, 'email', 320).trim()
    const password = readString(body, 'password', 400)

    const problem =
      validateUsername(username) ??
      validateEmail(email) ??
      validatePassword(password, { username, email })
    if (problem) throw new HttpError(400, `invalid_${problem.field}`, problem.message)

    if (getUserByUsername(ctx.db, username) || getUserByEmail(ctx.db, email)) {
      throw new HttpError(409, 'username_or_email_taken', 'That username or email is already registered.')
    }

    const user = createUser(ctx.db, {
      username,
      email,
      passwordHash: await hashPassword(password),
      provider: 'password',
    })
    const session = createSession(ctx.db, user.id, SESSION_TTL_MS)
    setSessionCookie(reply, session.token, session.expiresAt, ctx.config.secureCookies)
    return reply.code(201).send({ user: pub(user) })
  })

  // --- login ---------------------------------------------------------------
  app.post('/api/auth/login', async (request, reply) => {
    const body = readBody(request)
    const identifier = readString(body, 'identifier', 320).trim()
    // Per-identifier AND per-IP budget: brute force is capped for the target
    // without letting one attacker lock out unrelated players.
    rateLimit(ctx, request, `login:${identifier.toLowerCase()}`, ctx.config.rateLimits.login, 60_000)
    rateLimit(ctx, request, 'login-ip', ctx.config.rateLimits.loginIp, 60_000)
    const password = readString(body, 'password', 400)

    const user = getUserByIdentifier(ctx.db, identifier)
    // verifyPassword does equal work when no hash exists (user unknown), so
    // response timing never distinguishes "wrong user" from "wrong password".
    const valid = await verifyPassword(password, user?.passwordHash ?? null)
    if (!user || !valid) throw new HttpError(401, 'invalid_credentials', 'Wrong username/email or password.')
    if (user.banned) throw new HttpError(403, 'account_banned', 'This account has been suspended.')

    const session = createSession(ctx.db, user.id, SESSION_TTL_MS)
    setSessionCookie(reply, session.token, session.expiresAt, ctx.config.secureCookies)
    return reply.code(200).send({ user: pub(user) })
  })

  // --- logout --------------------------------------------------------------
  app.post('/api/auth/logout', async (request, reply) => {
    const token = request.cookies?.[SESSION_COOKIE]
    if (token) deleteSessionByToken(ctx.db, token)
    clearSessionCookie(reply, ctx.config.secureCookies)
    return reply.code(200).send({ ok: true })
  })

  // --- current session -----------------------------------------------------
  app.get('/api/session', async (request, reply) => {
    const user = currentUser(ctx, request)
    // Personalized response: never cache a session answer.
    reply.header('cache-control', 'no-store')
    return reply.send({ user: user ? pub(user) : null })
  })

  // --- forgotten password ---------------------------------------------------
  app.post('/api/auth/forgot', async (request, reply) => {
    if (ctx.config.production && ctx.config.mailMode !== 'smtp') {
      throw new HttpError(503, 'password_reset_not_configured', 'Password reset is not configured on this server.')
    }
    const body = readBody(request)
    const email = readString(body, 'email', 320).trim().toLowerCase()
    rateLimit(ctx, request, 'forgot-ip', ctx.config.rateLimits.forgotIp, 10 * 60_000)
    rateLimit(ctx, request, `forgot:${email}`, ctx.config.rateLimits.forgotEmail, 10 * 60_000)

    const generic = {
      ok: true,
      message: 'If that address has an account, a password reset link is on its way.',
    }
    const user = getUserByEmail(ctx.db, email)
    if (user && !user.banned) {
      const { token, expiresAt } = createPasswordReset(ctx.db, user.id, RESET_TTL_MS)
      try {
        await ctx.mailer.send(passwordResetMail(user.email, ctx.config.appOrigin, token, expiresAt))
      } catch (error) {
        // Delivery failures must never surface as a difference an attacker can
        // probe; log server-side and still report the generic answer.
        request.log.error({ err: error }, 'password reset mail failed')
      }
    }
    return reply.code(202).send(generic)
  })

  app.post('/api/auth/reset', async (request, reply) => {
    const body = readBody(request)
    const token = readString(body, 'token', 200)
    const password = readString(body, 'password', 400)
    rateLimit(ctx, request, 'reset', ctx.config.rateLimits.reset, 60_000)

    const userId = consumePasswordReset(ctx.db, token)
    if (!userId) throw new HttpError(400, 'invalid_or_expired_token', 'This reset link is invalid or has expired.')

    const user = getUserById(ctx.db, userId)
    if (!user) throw new HttpError(400, 'invalid_or_expired_token', 'This reset link is invalid or has expired.')
    const problem = validatePassword(password, { username: user.username, email: user.email })
    if (problem) throw new HttpError(400, `invalid_${problem.field}`, problem.message)

    // Token consumed first: even a failed validation can't retry it.
    setUserPassword(ctx.db, user.id, await hashPassword(password))
    // Password change signs out every device — a stolen session dies with the
    // old password.
    revokeAllSessions(ctx.db, user.id)
    return reply.code(200).send({ ok: true, message: 'Password updated — sign in with your new password.' })
  })

  // --- Google OAuth ---------------------------------------------------------
  app.get('/api/auth/google/enabled', async (_request, reply) => {
    return reply.send({ enabled: ctx.config.google !== null })
  })

  app.get('/auth/google', async (request, reply) => {
    if (!ctx.config.google) throw new HttpError(503, 'google_sign_in_not_configured', 'Google sign-in is not configured on this server.')
    rateLimit(ctx, request, 'google-start', 10, 10 * 60_000)

    const state = ids.token(16)
    reply.setCookie(OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: ctx.config.secureCookies,
      maxAge: 600, // single short-lived nonce per attempt
    })
    const redirectUri = `${ctx.config.appOrigin.replace(/\/$/, '')}/auth/google/callback`
    return reply.redirect(buildGoogleAuthUrl(ctx.config.google, redirectUri, state), 302)
  })

  app.get('/auth/google/callback', async (request, reply) => {
    const query = (request.query ?? {}) as { code?: string; state?: string; error?: string }
    const expectedState = request.cookies?.[OAUTH_STATE_COOKIE]
    // Burn the nonce first: one attempt may only ever consume one nonce, pass
    // or fail (the single-use requirement in the accounts TODO).
    reply.clearCookie(OAUTH_STATE_COOKIE, { httpOnly: true, sameSite: 'lax', path: '/', secure: ctx.config.secureCookies })

    const fail = (code: string): FastifyReply => reply.redirect(appRedirect(ctx, `?auth_error=${code}`), 302)

    rateLimit(ctx, request, 'google-callback', 20, 10 * 60_000)
    if (query.error) return fail('provider_denied')
    if (!ctx.config.google) return fail('not_configured')
    if (!query.code || !stateMatches(query.state, expectedState)) return fail('state_mismatch')

    try {
      const redirectUri = `${ctx.config.appOrigin.replace(/\/$/, '')}/auth/google/callback`
      const accessToken = await exchangeCode(ctx.config.google, redirectUri, query.code, ctx.fetchImpl)
      const profile = await fetchGoogleProfile(accessToken, ctx.fetchImpl)

      // Find-or-create: by Google subject first; else link by a *verified*
      // email so an unverified mailbox can never claim someone else's account.
      let user = getUserByGoogleSub(ctx.db, profile.sub)
      if (!user && profile.emailVerified) {
        const existing = getUserByEmail(ctx.db, profile.email)
        if (existing) {
          linkGoogleAccount(ctx.db, existing.id, profile.sub)
          user = getUserById(ctx.db, existing.id)
        }
      }
      // The address already belongs to a password account we may NOT claim
      // (email not verified by the provider): refuse instead of tripping the
      // unique-email constraint with a 500.
      if (!user && getUserByEmail(ctx.db, profile.email)) return fail('email_unverified')
      if (!user) {
        user = createUser(ctx.db, {
          username: deriveUsername(profile.email, ctx),
          email: profile.email,
          passwordHash: null,
          provider: 'google',
          googleSub: profile.sub,
        })
      }
      if (user.banned) return fail('banned')

      const session = createSession(ctx.db, user.id, SESSION_TTL_MS)
      setSessionCookie(reply, session.token, session.expiresAt, ctx.config.secureCookies)
      // Success also lands on a fixed path; ?auth= is a fact about *this* hop.
      return reply.redirect(appRedirect(ctx, '?auth=google'), 302)
    } catch (error) {
      request.log.error({ err: error }, 'google oauth callback failed')
      return fail('exchange_failed')
    }
  })
}

/**
 * Pick a unique username for a fresh Google account: local part of the email
 * (sanitised), falling back to `player`, then numbered until free.
 */
function deriveUsername(email: string, ctx: AppContext): string {
  const local = email.split('@')[0] ?? ''
  const clean = local.replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 24) || 'player'
  let candidate = clean.length >= 3 ? clean : `${clean}player`.slice(0, 32)
  let n = 2
  while (getUserByUsername(ctx.db, candidate)) {
    const suffix = String(n)
    candidate = `${clean.slice(0, 32 - suffix.length)}${suffix}`
    n += 1
    if (n > 9999) throw new HttpError(500, 'username_exhausted', 'Could not allocate a username.')
  }
  return candidate
}