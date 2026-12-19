/**
 * Test harness for the server suite.
 *
 * Every test gets a fresh in-memory database, an outbox mailer, a pinned clock
 * (for rate-limit windows) and an injected OAuth fetch — no sockets, no real
 * network, no sleeping.
 */
import type { FastifyInstance, InjectOptions } from 'fastify'

import { loadConfig } from '../../server/config'
import { openDb } from '../../server/db/index'
import { buildApp } from '../../server/app'
import { DevMailer } from '../../server/auth/mailer'
import type { FetchLike } from '../../server/context'
import { SESSION_COOKIE } from '../../server/auth/session'
import { createUser, getUserByEmail, ids, revokeAllSessions } from '../../server/repos'

export type Response = Awaited<ReturnType<FastifyInstance['inject']>>

export const APP_ORIGIN = 'http://localhost:5173'

export interface TestClock {
  now(): number
  advance(ms: number): void
}

export function makeClock(start = Date.parse('2026-01-01T00:00:00.000Z')): TestClock {
  let t = start
  return {
    now: () => t,
    advance: ms => {
      t += ms
    },
  }
}

export interface TestApp {
  app: FastifyInstance
  db: ReturnType<typeof openDb>
  mailer: DevMailer
  clock: TestClock
}

/** Fresh app with an in-memory DB; `env` supplies config overrides.
 *  Tests get a generous registration budget by default — the dedicated rate
 *  -limit test brings its own low limits. */
export async function makeTestApp(env: Record<string, string> = {}, fetchImpl?: FetchLike): Promise<TestApp> {
  const clock = makeClock()
  const config = loadConfig({ NODE_ENV: 'test', APP_ORIGIN, RATE_REGISTER: '1000', ...env })
  const db = openDb(':memory:')
  const mailer = new DevMailer()
  const app = await buildApp({ db, config, mailer, now: () => clock.now(), fetchImpl })
  await app.ready()
  return { app, db, mailer, clock }
}

/** Extract the session cookie from an inject response. */
export function sessionCookie(response: Response): string {
  const cookie = response.cookies.find(c => c.name === SESSION_COOKIE)
  if (!cookie?.value) throw new Error('expected a session cookie on the response')
  return cookie.value
}

export interface Registration {
  username: string
  email: string
  password: string
  token?: string
}

/** Register (or sign in) a test player and return the session token. */
export async function registerPlayer(
  app: FastifyInstance,
  spec: Registration,
): Promise<{ response: Response; token: string }> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username: spec.username, email: spec.email, password: spec.password },
  })
  if (response.statusCode !== 201) throw new Error(`register failed: ${response.statusCode} ${response.body}`)
  return { response, token: sessionCookie(response) }
}

/** Sign in an existing account and return the session token. */
export async function login(app: FastifyInstance, identifier: string, password: string): Promise<string> {
  const response = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier, password } })
  if (response.statusCode !== 200) throw new Error(`login failed: ${response.statusCode} ${response.body}`)
  return sessionCookie(response)
}

/** GET helper that presents a session cookie. */
export function asUser(token: string, url: string): InjectOptions {
  return { method: 'GET', url, cookies: { [SESSION_COOKIE]: token } }
}

/** Create a user straight at the repo level (for banned/reset-user fixtures). */
export function makeUser(
  db: TestApp['db'],
  spec: { username: string; email: string; passwordHash?: string | null; google?: boolean },
): string {
  const user = createUser(
    db,
    {
      username: spec.username,
      email: spec.email,
      passwordHash: spec.passwordHash ?? null,
      provider: spec.google ? 'google' : 'password',
      googleSub: spec.google ? `sub-${ids.id('x')}` : null,
    },
    ids,
  )
  return user.id
}

/** Wipe every live session for a user (fixture setup). */
export function killSessions(db: TestApp['db'], email: string): number {
  const user = getUserByEmail(db, email)
  return user ? revokeAllSessions(db, user.id) : 0
}

/** Offline Google stub: answers token + userinfo from the given profile. */
export function googleStubFetch(profile: {
  sub: string
  email: string
  email_verified?: boolean
  name?: string
}): FetchLike {
  return async url => {
    if (String(url).includes('oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'stub-access-token' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    if (String(url).includes('openidconnect.googleapis.com')) {
      return new Response(
        JSON.stringify({ sub: profile.sub, email: profile.email, email_verified: profile.email_verified, name: profile.name }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
    throw new Error(`unexpected fetch in test: ${String(url)}`)
  }
}

/** Capture the reset token from the newest mail in the outbox. */
export function resetTokenFromOutbox(mail: DevMailer): string {
  const last = mail.outbox[mail.outbox.length - 1]
  if (!last) throw new Error('no mail in the outbox')
  const match = /[?&]reset=([A-Za-z0-9_-]+)/.exec(last.text)
  if (!match) throw new Error(`no reset token in mail: ${last.text}`)
  return match[1]
}