/**
 * Shared request context: HTTP errors with codes, body validators, and the
 * guards every route family uses. Kept separate from app.ts so route modules
 * can import it without an import cycle.
 */
import type { FastifyRequest } from 'fastify'
import type { ServerConfig } from './config'
import type { Mailer } from './auth/mailer'
import type { RateLimiter } from './auth/ratelimit'
import type { Db } from './db/index'
import type { RateResult, User } from './types'

import { findSessionUser } from './repos'
import { SESSION_COOKIE } from './auth/session'

/** Error carrying an HTTP status, a stable machine code and optional headers. */
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message?: string,
    readonly headers?: Record<string, string>,
  ) {
    super(message ?? code)
    this.name = 'HttpError'
  }
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

export interface AppContext {
  db: Db
  config: ServerConfig
  mailer: Mailer
  limiter: RateLimiter
  fetchImpl: FetchLike
  now: () => number
}

// --- validators -------------------------------------------------------------

export function readBody(request: FastifyRequest): Record<string, unknown> {
  const body = request.body
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'invalid_body', 'Expected a JSON object body.')
  }
  return body as Record<string, unknown>
}

export function readString(source: Record<string, unknown>, field: string, maxLen = 400): string {
  const value = source[field]
  if (typeof value !== 'string' || value.length === 0) {
    throw new HttpError(400, 'invalid_field', `Field "${field}" must be a non-empty string.`, undefined)
  }
  if (value.length > maxLen) throw new HttpError(400, 'invalid_field', `Field "${field}" is too long (max ${maxLen}).`)
  return value
}

/** JSON object value with a byte budget (keeps state rows bounded). */
export function readObject(source: Record<string, unknown>, field: string, maxBytes: number): object {
  const value = source[field]
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'invalid_field', `Field "${field}" must be a JSON object.`)
  }
  const size = Buffer.byteLength(JSON.stringify(value), 'utf8')
  if (size > maxBytes) throw new HttpError(413, 'too_large', `Field "${field}" exceeds ${maxBytes} bytes.`)
  return value as object
}

export function readInt(source: Record<string, unknown>, field: string): number {
  const value = source[field]
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new HttpError(400, 'invalid_field', `Field "${field}" must be a non-negative integer.`)
  }
  return value
}

// --- auth guards ------------------------------------------------------------

/** Session lookup from the cookie; null when absent/expired/banned. */
export function currentUser(ctx: AppContext, request: FastifyRequest): User | null {
  const token = request.cookies?.[SESSION_COOKIE]
  if (!token) return null
  return findSessionUser(ctx.db, token)
}

/** Require a signed-in user (401 otherwise). */
export function requireUser(ctx: AppContext, request: FastifyRequest): User {
  const user = currentUser(ctx, request)
  if (!user) throw new HttpError(401, 'unauthorized', 'Sign in to use this endpoint.')
  return user
}

/** Require the admin role: 401 when signed out, 403 when not an admin. */
export function requireAdmin(ctx: AppContext, request: FastifyRequest): User {
  const user = requireUser(ctx, request)
  if (user.role !== 'admin') throw new HttpError(403, 'forbidden', 'Admin access required.')
  return user
}

/** Owner-or-admin check that answers 404 to strangers (no existence oracle). */
export function requireOwnerOrAdmin(user: User, ownerUserId: string): void {
  if (user.role === 'admin') return
  if (user.id !== ownerUserId) throw new HttpError(404, 'not_found', 'No such record.')
}

/** Consume one rate-limit hit or throw 429 with a Retry-After header. */
export function rateLimit(ctx: AppContext, request: FastifyRequest, key: string, limit: number, windowMs: number): RateResult {
  const result = ctx.limiter.consume(`${key}:${request.ip}`, limit, windowMs)
  if (!result.allowed) {
    throw new HttpError(429, 'rate_limited', 'Too many attempts — wait a moment and try again.', {
      'retry-after': String(result.retryAfterSeconds),
    })
  }
  return result
}

export function assertExists<T>(value: T | null): T {
  if (value === null) throw new HttpError(404, 'not_found', 'No such record.')
  return value
}