import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { SESSION_COOKIE } from '../../server/auth/session'
import { setUserBanned } from '../../server/repos'
import { APP_ORIGIN, type TestApp, login, makeTestApp, registerPlayer } from './helpers'

let ctx: TestApp

beforeAll(async () => {
  ctx = await makeTestApp()
})

afterAll(async () => {
  await ctx.app.close()
})

describe('health endpoint (unauthenticated)', () => {
  it('answers with status and migration count, no internals', async () => {
    const response = await ctx.app.inject({ method: 'GET', url: '/api/health' })
    expect(response.statusCode).toBe(200)
    const body = response.json() as { status: string; service: string; migrations: number }
    expect(body.status).toBe('ok')
    expect(body.service).toBe('wembly-server')
    expect(body.migrations).toBeGreaterThanOrEqual(1)
    expect(response.body).not.toContain('scrypt')
  })
})

describe('registration', () => {
  it('caps registrations per IP in their own window (low-limit fixture app)', async () => {
    const limited = await makeTestApp({ RATE_REGISTER: '3' })
    try {
      for (let i = 0; i < 3; i += 1) {
        const response = await limited.app.inject({
          method: 'POST',
          url: '/api/auth/register',
          payload: { username: `burst${i}`, email: `burst${i}@wembly.local`, password: 'valid-pass-313' },
        })
        expect(response.statusCode, `attempt ${i + 1}`).toBe(201)
      }
      const blocked = await limited.app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { username: 'burst9', email: 'burst9@wembly.local', password: 'valid-pass-313' },
      })
      expect(blocked.statusCode).toBe(429)
      expect(blocked.headers['retry-after']).toBeDefined()

      limited.clock.advance(61_000)
      const nextWindow = await limited.app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { username: 'burst10', email: 'burst10@wembly.local', password: 'valid-pass-313' },
      })
      expect(nextWindow.statusCode).toBe(201)
    } finally {
      await limited.app.close()
    }
  })

  it('creates a session cookie with hardened attributes', async () => {
    const { token } = await registerPlayer(ctx.app, { username: 'wembler', email: 'wembler@wembly.local', password: 'yard-mallet-42' })
    const response = await ctx.app.inject({ method: 'GET', url: '/api/session', cookies: { [SESSION_COOKIE]: token } })
    const { user } = response.json() as { user: { username: string; email: string } }
    expect(user.username).toBe('wembler')
    expect(user.email).toBe('wembler@wembly.local')

    const raw = await ctx.app.inject({ method: 'POST', url: '/api/auth/register', payload: { username: 'cook-attr', email: 'cook@wembly.local', password: 'yard-mallet-42' } })
    const cookie = raw.cookies.find(c => c.name === SESSION_COOKIE)!
    expect(cookie.httpOnly).toBe(true)
    expect(cookie.sameSite?.toLowerCase()).toBe('lax')
  })

  it('rejects reused usernames and emails with one generic 409', async () => {
    await registerPlayer(ctx.app, { username: 'taken-name', email: 'unique@wembly.local', password: 'fairway-lamp-3' })
    const dupUser = await ctx.app.inject({ method: 'POST', url: '/api/auth/register', payload: { username: 'taken-name', email: 'other@wembly.local', password: 'fairway-lamp-3' } })
    const dupEmail = await ctx.app.inject({ method: 'POST', url: '/api/auth/register', payload: { username: 'fresh-name', email: 'unique@wembly.local', password: 'fairway-lamp-3' } })
    expect(dupUser.statusCode).toBe(409)
    expect(dupEmail.statusCode).toBe(409)
    expect(dupUser.json()).toEqual(dupEmail.json())
  })

  it('applies validation: short username, bad email, short/common/identical passwords', async () => {
    const cases: Array<Record<string, unknown>> = [
      { username: 'ab', email: 'a1@wembly.local', password: 'long-enough-pass' }, // username too short
      { username: 'has space!', email: 'a2@wembly.local', password: 'long-enough-pass' }, // illegal chars
      { username: 'goodname', email: 'not-an-email', password: 'long-enough-pass' }, // bad email
      { username: 'goodname2', email: 'a3@wembly.local', password: 'short7' }, // <10
      { username: 'goodname3', email: 'a4@wembly.local', password: 'password123' }, // common
      { username: 'goodname4', email: 'goodname4@wembly.local', password: 'goodname4-secret' }, // contains username
    ]
    for (const payload of cases) {
      const response = await ctx.app.inject({ method: 'POST', url: '/api/auth/register', payload })
      expect(response.statusCode, JSON.stringify(payload)).toBe(400)
      expect((response.json() as { error: string }).error).toMatch(/^invalid_/)
    }
  })

  it('never stores the password in the clear (hash only) and leaks no hash via the API', async () => {
    const { response } = await registerPlayer(ctx.app, { username: 'hashy', email: 'hashy@wembly.local', password: 'kiosk-brush-09' })
    expect(response.body).not.toContain('scrypt$')
    expect(response.body).not.toContain('kiosk-brush-09')
    const row = ctx.db.prepare('SELECT password_hash FROM users WHERE username_lower = ?').get('hashy') as { password_hash: string }
    expect(row.password_hash.startsWith('scrypt$')).toBe(true)
    expect(row.password_hash).not.toContain('kiosk-brush-09')
  })
})

describe('login', () => {
  it('accepts email or username, rejects wrong password and unknown user identically', async () => {
    await registerPlayer(ctx.app, { username: 'dual-login', email: 'dual@wembly.local', password: 'cart-path-7788' })

    const byEmail = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'dual@wembly.local', password: 'cart-path-7788' } })
    const byUser = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'DUAL-LOGIN', password: 'cart-path-7788' } })
    expect(byEmail.statusCode).toBe(200)
    expect(byUser.statusCode).toBe(200)

    const wrongPassword = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'dual@wembly.local', password: 'not-the-password' } })
    const unknownUser = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'ghost@wembly.local', password: 'not-the-password' } })
    expect(wrongPassword.statusCode).toBe(401)
    expect(unknownUser.statusCode).toBe(401)
    // Identical bodies: the response is an enumeration oracle either way.
    expect(wrongPassword.json()).toEqual(unknownUser.json())
  })

  it('refuses a banned account only after the password checks out', async () => {
    const { token } = await registerPlayer(ctx.app, { username: 'banny', email: 'banny@wembly.local', password: 'green-sward-55' })
    const id = (ctx.db.prepare('SELECT id FROM users WHERE username_lower = ?').get('banny') as { id: string }).id
    setUserBanned(ctx.db, id, true)

    const wrong = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'banny', password: 'wrong-password-x' } })
    expect(wrong.statusCode).toBe(401) // banned state must not leak through wrong password
    const right = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'banny', password: 'green-sward-55' } })
    expect(right.statusCode).toBe(403)
    expect((right.json() as { error: string }).error).toBe('account_banned')
    // Existing sessions die too.
    const still = await ctx.app.inject({ method: 'GET', url: '/api/session', cookies: { [SESSION_COOKIE]: token } })
    expect((still.json() as { user: unknown }).user).toBeNull()
  })

  it('logout ends the session and the old cookie is dead afterwards', async () => {
    const { token } = await registerPlayer(ctx.app, { username: 'leavy', email: 'leavy@wembly.local', password: 'quiet-bridge-66' })
    const out = await ctx.app.inject({ method: 'POST', url: '/api/auth/logout', cookies: { [SESSION_COOKIE]: token } })
    expect(out.statusCode).toBe(200)
    const after = await ctx.app.inject({ method: 'GET', url: '/api/session', cookies: { [SESSION_COOKIE]: token } })
    expect((after.json() as { user: unknown }).user).toBeNull()
  })
})

describe('rate limiting', () => {
  it('caps login attempts per identifier per minute, then unlocks on the clock', async () => {
    await registerPlayer(ctx.app, { username: 'bruted', email: 'bruted@wembly.local', password: 'paddock-tent-12' })
    let last = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'bruted', password: 'wrong-guess-00' } })
    expect(last.statusCode).toBe(401)
    for (let i = 1; i < 10; i += 1) {
      last = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'bruted', password: 'wrong-guess-00' } })
      expect(last.statusCode, `attempt ${i + 1}`).toBe(401)
    }
    const blocked = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'bruted', password: 'wrong-guess-00' } })
    expect(blocked.statusCode).toBe(429)
    expect(blocked.headers['retry-after']).toBeDefined()
    // The correct password is refused too while limited (no oracle), then a
    // fresh window restores service for it.
    const alsoBlocked = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'bruted', password: 'paddock-tent-12' } })
    expect(alsoBlocked.statusCode).toBe(429)

    ctx.clock.advance(61_000)
    const allowed = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'bruted', password: 'paddock-tent-12' } })
    expect(allowed.statusCode).toBe(200)
  })
})

describe('origin / CSRF backstop', () => {
  it('rejects mutating requests from a foreign Origin and accepts this app', async () => {
    const foreign = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: 'https://evil.example' },
      payload: { identifier: 'x', password: 'wrong-guess-0000' },
    })
    expect(foreign.statusCode).toBe(403)

    const own = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: APP_ORIGIN },
      payload: { identifier: 'x', password: 'wrong-guess-0000' },
    })
    expect(own.statusCode).toBe(401) // origin accepted → real auth logic runs

    const noOrigin = await ctx.app.inject({ method: 'POST', url: '/api/auth/logout', payload: {} })
    expect(noOrigin.statusCode).toBe(200) // non-browser clients are unaffected
  })

  it('never applies the origin rule to GETs', async () => {
    const response = await ctx.app.inject({ method: 'GET', url: '/api/health', headers: { origin: 'https://evil.example' } })
    expect(response.statusCode).toBe(200)
  })
})

describe('session reuse across restart-safe state', () => {
  it('a session created once is valid on later requests until revoked', async () => {
    const { token } = await registerPlayer(ctx.app, { username: 'persisty', email: 'persisty@wembly.local', password: 'meadow-wick-31' })
    for (let i = 0; i < 3; i += 1) {
      const response = await ctx.app.inject({ method: 'GET', url: '/api/session', cookies: { [SESSION_COOKIE]: token } })
      expect((response.json() as { user: { username: string } | null }).user?.username).toBe('persisty')
    }
    // An expired session row is rejected (simulate expiry directly).
    ctx.db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash IS NOT NULL').run('2000-01-01T00:00:00.000Z')
    const expired = await ctx.app.inject({ method: 'GET', url: '/api/session', cookies: { [SESSION_COOKIE]: token } })
    expect((expired.json() as { user: unknown }).user).toBeNull()
  })

  it('signed-out reads of protected routes answer 401', async () => {
    const routes = ['/api/player', '/api/games', '/api/drafts', '/api/admin/users']
    for (const url of routes) {
      const response = await ctx.app.inject({ method: 'GET', url })
      expect(response.statusCode, url).toBe(401)
    }
    const loginRoute = await login(ctx.app, 'persisty@wembly.local', 'meadow-wick-31')
    expect(loginRoute.length).toBeGreaterThan(10)
  })
})