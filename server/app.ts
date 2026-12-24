/**
 * App factory: wires plugin/config/context together and returns a ready
 * Fastify instance. Tests call it directly with an in-memory DB, an injected
 * clock and an outbox mailer — no sockets, no network, no sleeping.
 */
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify'
import cookie from '@fastify/cookie'

import type { ServerConfig } from './config'
import type { Mailer } from './auth/mailer'
import { createRateLimiter } from './auth/ratelimit'
import type { Db } from './db/index'
import { migrationCount } from './db/index'
import { type AppContext, HttpError } from './context'
import type { FetchLike } from './context'
import { createMailer } from './auth/mailer'
import { ensureAdmin } from './repos'
import { hashPassword } from './auth/passwords'
import { authRoutes } from './routes/auth'
import { stateRoutes } from './routes/state'
import { adminRoutes } from './routes/admin'

export interface BuildAppOptions {
  db: Db
  config: ServerConfig
  /** Injected in tests: outbox-capturing mailer, stubbed OAuth fetch, pinned clock. */
  mailer?: Mailer
  fetchImpl?: FetchLike
  now?: () => number
  logger?: FastifyServerOptions['logger']
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { db, config } = options

  // Idempotent admin bootstrap: create-or-promote from env (password applied
  // only on creation — see ensureAdmin).
  if (config.admin) await ensureAdmin(db, config.admin, hashPassword)

  const ctx: AppContext = {
    db,
    config,
    mailer: options.mailer ?? createMailer(config),
    limiter: createRateLimiter(options.now ?? Date.now),
    fetchImpl: options.fetchImpl ?? ((url, init) => fetch(url, init)),
    now: options.now ?? Date.now,
  }

  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: config.trustLoopbackProxy ? 'loopback' : false,
    // Generous enough for exported course drafts, small enough to bound memory.
    bodyLimit: 2 * 1024 * 1024,
  })

  await app.register(cookie)

  // CSRF backstop: browsers attach Origin to cross-site (and same-site POST)
  // requests; anything whose origin doesn't match this app or the request host
  // is refused before it reaches a mutating route. SameSite=Lax cookies are
  // the primary defence — this is defence in depth for older clients/tests
  // that still attach cookies. Non-browser clients (curl, tests) sending no
  // Origin are unaffected; they'd need the session cookie itself.
  app.addHook('onRequest', async request => {
    const method = request.method
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return
    const origin = request.headers.origin
    if (!origin || origin === 'null') return
    let originHost: string
    try {
      originHost = new URL(origin).host
    } catch {
      throw new HttpError(403, 'forbidden', 'Cross-origin request rejected.')
    }
    const allowed = new Set<string>()
    try {
      allowed.add(new URL(config.appOrigin).host)
    } catch {
      /* appOrigin is validated elsewhere; ignore */
    }
    if (request.headers.host) allowed.add(String(request.headers.host))
    if (!allowed.has(originHost)) {
      throw new HttpError(403, 'forbidden', 'Cross-origin request rejected.')
    }
  })

  // Resolve the session inside each guard (a single point read); no global
  // pre-decorate so a handler invoked outside this lifecycle still works.

  app.setErrorHandler((error: unknown, request, reply) => {
    if (error instanceof HttpError) {
      if (error.headers) reply.headers(error.headers)
      if (error.statusCode >= 500) request.log.error({ err: error }, error.message)
      return reply.code(error.statusCode).send({ error: error.code, message: error.message })
    }
    const err = (error ?? new Error('unknown error')) as Error & { statusCode?: number }
    // Fastify validation/body errors: keep the status, drop internals.
    const statusCode = err.statusCode ?? 500
    if (statusCode < 500) {
      return reply.code(statusCode).send({ error: 'bad_request', message: err.message })
    }
    request.log.error({ err: error }, 'unhandled error')
    return reply.code(500).send({
      error: 'internal_error',
      message: config.production ? 'Internal error.' : err.message,
    })
  })

  app.setNotFoundHandler((request, reply) => {
    return reply.code(404).send({ error: 'not_found_message', message: `No route for ${request.method} ${request.url}.` })
  })

  // Unauthenticated liveness probe — reports migration state, no secrets.
  app.get('/api/health', async (_request, reply) => {
    return reply.send({
      status: 'ok',
      service: 'wembly-server',
      migrations: migrationCount(db),
      time: new Date(ctx.now()).toISOString(),
    })
  })

  await authRoutes(app, ctx)
  await stateRoutes(app, ctx)
  await adminRoutes(app, ctx)

  return app
}