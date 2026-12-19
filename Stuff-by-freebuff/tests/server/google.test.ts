import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { OAUTH_STATE_COOKIE, SESSION_COOKIE } from '../../server/auth/session'
import { type TestApp, APP_ORIGIN, googleStubFetch, makeTestApp, registerPlayer } from './helpers'

const GOOGLE_ENV = {
  GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'test-client-secret',
}

let ctx: TestApp

const start = () => ctx.app.inject({ method: 'GET', url: '/auth/google' })

function location(response: { headers: Record<string, unknown> }): string {
  return String(response.headers.location)
}

beforeAll(async () => {
  // Base app has Google disabled; dedicated tests spin up configured apps.
  ctx = await makeTestApp()
})

afterAll(async () => {
  await ctx.app.close()
})

describe('google oauth availability', () => {
  it('reports disabled when unconfigured, and refuses /auth/google with 503', async () => {
    const enabled = await ctx.app.inject({ method: 'GET', url: '/api/auth/google/enabled' })
    expect(enabled.json()).toEqual({ enabled: false })

    const startResponse = await start()
    expect(startResponse.statusCode).toBe(503)
    expect((startResponse.json() as { error: string }).error).toBe('google_sign_in_not_configured')
  })
})

describe('configured flow (offline via stubbed fetch)', () => {
  it('redirects to Google with a state nonce bound to an HttpOnly cookie', async () => {
    const { app } = await makeTestApp(GOOGLE_ENV)
    try {
      const response = await app.inject({ method: 'GET', url: '/auth/google' })
      expect(response.statusCode).toBe(302)
      const url = new URL(location(response))
      expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
      expect(url.searchParams.get('client_id')).toBe(GOOGLE_ENV.GOOGLE_CLIENT_ID)
      expect(url.searchParams.get('redirect_uri')).toBe(`${APP_ORIGIN}/auth/google/callback`)
      expect(url.searchParams.get('response_type')).toBe('code')
      expect(url.searchParams.get('scope')).toContain('email')
      expect(url.searchParams.get('state')!.length).toBeGreaterThanOrEqual(16)

      const stateCookie = response.cookies.find(c => c.name === OAUTH_STATE_COOKIE)
      expect(stateCookie?.httpOnly).toBe(true)
      expect(stateCookie?.sameSite?.toLowerCase()).toBe('lax')
      expect(stateCookie?.value).toBe(url.searchParams.get('state'))
    } finally {
      await app.close()
    }
  })

  it('exchanges the code, creates a google user, and lands on a fixed path', async () => {
    const { app } = await makeTestApp(GOOGLE_ENV, googleStubFetch({ sub: 'g-123', email: 'googler@gmail.com', email_verified: true, name: 'Googler' }))
    try {
      const started = await app.inject({ method: 'GET', url: '/auth/google' })
      const state = started.cookies.find(c => c.name === OAUTH_STATE_COOKIE)!.value

      const response = await app.inject({
        method: 'GET',
        url: '/auth/google/callback',
        query: { code: 'auth-code-1', state },
        cookies: { [OAUTH_STATE_COOKIE]: state },
      })
      expect(response.statusCode).toBe(302)
      expect(location(response)).toBe(`${APP_ORIGIN}/?auth=google`)

      const session = response.cookies.find(c => c.name === SESSION_COOKIE)
      expect(session?.value).toBeTruthy()
      const me = await app.inject({ method: 'GET', url: '/api/session', cookies: { [SESSION_COOKIE]: session!.value } })
      const user = (me.json() as { user: { username: string; email: string; provider: string } }).user
      expect(user.email).toBe('googler@gmail.com')
      expect(user.provider).toBe('google')
      expect(user.username).toBe('googler') // derived from the local part
    } finally {
      await app.close()
    }
  })

  it('burns the state nonce: a replayed callback is refused with no session', async () => {
    const { app } = await makeTestApp(GOOGLE_ENV, googleStubFetch({ sub: 'g-456', email: 'replay@wembly.local', email_verified: true }))
    try {
      const started = await app.inject({ method: 'GET', url: '/auth/google' })
      const state = started.cookies.find(c => c.name === OAUTH_STATE_COOKIE)!.value

      const first = await app.inject({ method: 'GET', url: '/auth/google/callback', query: { code: 'c1', state }, cookies: { [OAUTH_STATE_COOKIE]: state } })
      expect(first.statusCode).toBe(302)
      expect(location(first)).toBe(`${APP_ORIGIN}/?auth=google`)
      // Consuming the nonce clears the cookie — a browser replays without it.
      const cleared = first.cookies.find(c => c.name === OAUTH_STATE_COOKIE)
      expect(cleared?.value === '' || cleared?.maxAge === 0 || (cleared?.expires !== undefined && cleared.expires.getTime() < Date.now())).toBe(true)

      const replay = await app.inject({ method: 'GET', url: '/auth/google/callback', query: { code: 'c1', state } })
      expect(location(replay)).toContain('auth_error=state_mismatch')
      expect(replay.cookies.find(c => c.name === SESSION_COOKIE)).toBeUndefined()
    } finally {
      await app.close()
    }
  })

  it('rejects missing or mismatched state without touching the provider', async () => {
    const { app } = await makeTestApp(GOOGLE_ENV, googleStubFetch({ sub: 'g-789', email: 'any@wembly.local' }))
    try {
      const noState = await app.inject({ method: 'GET', url: '/auth/google/callback', query: { code: 'code' } })
      expect(location(noState)).toContain('auth_error=state_mismatch')

      const started = await app.inject({ method: 'GET', url: '/auth/google' })
      const state = started.cookies.find(c => c.name === OAUTH_STATE_COOKIE)!.value
      const wrongState = await app.inject({
        method: 'GET',
        url: '/auth/google/callback',
        query: { code: 'code', state: `${state}tampered` },
        cookies: { [OAUTH_STATE_COOKIE]: state },
      })
      expect(location(wrongState)).toContain('auth_error=state_mismatch')
      expect(wrongState.cookies.find(c => c.name === SESSION_COOKIE)).toBeUndefined()
    } finally {
      await app.close()
    }
  })

  it('reports a provider refusal as a fixed-path auth error (no throw, no session)', async () => {
    const failing = googleStubFetch({ sub: 'x', email: 'x@wembly.local' })
    const failingFetch = async (url: string): Promise<Response> => {
      if (String(url).includes('oauth2.googleapis.com/token')) {
        return new Response('bad code', { status: 400 })
      }
      return failing(url)
    }
    const { app } = await makeTestApp(GOOGLE_ENV, failingFetch)
    try {
      const started = await app.inject({ method: 'GET', url: '/auth/google' })
      const state = started.cookies.find(c => c.name === OAUTH_STATE_COOKIE)!.value
      const response = await app.inject({ method: 'GET', url: '/auth/google/callback', query: { code: 'bad', state }, cookies: { [OAUTH_STATE_COOKIE]: state } })
      expect(location(response)).toContain('auth_error=exchange_failed')
      expect(response.cookies.find(c => c.name === SESSION_COOKIE)).toBeUndefined()
    } finally {
      await app.close()
    }
  })

  it('links google to an existing password account only via a verified email', async () => {
    const fixture = await makeTestApp(GOOGLE_ENV)
    const { app } = fixture
    try {
      const { token } = await registerPlayer(app, { username: 'duo', email: 'duo@wembly.local', password: 'river-boat-404' })
      const before = {
        google_sub: (fixture.db.prepare('SELECT google_sub FROM users WHERE email_lower = ?').get('duo@wembly.local') as { google_sub: string | null }).google_sub,
      }
      expect(before.google_sub).toBeNull()

      // Unverified email → refused, account untouched. Each fixture app has its
      // own in-memory DB, so duo must exist in this one too.
      const appUnverified = await makeTestApp(GOOGLE_ENV, googleStubFetch({ sub: 'g-unv', email: 'duo@wembly.local', email_verified: false }))
      await registerPlayer(appUnverified.app, { username: 'duo', email: 'duo@wembly.local', password: 'river-boat-404' })
      const su = await appUnverified.app.inject({ method: 'GET', url: '/auth/google' })
      const st = su.cookies.find(c => c.name === OAUTH_STATE_COOKIE)!.value
      const refused = await appUnverified.app.inject({ method: 'GET', url: '/auth/google/callback', query: { code: 'c', state: st }, cookies: { [OAUTH_STATE_COOKIE]: st } })
      expect(location(refused)).toContain('auth_error=email_unverified')
      expect((appUnverified.db.prepare('SELECT google_sub FROM users WHERE email_lower = ?').get('duo@wembly.local') as { google_sub: string | null }).google_sub).toBeNull()
      // The unique-email constraint was never violated (no new row either).
      expect((appUnverified.db.prepare('SELECT COUNT(*) n FROM users WHERE email_lower = ?').get('duo@wembly.local') as { n: number }).n).toBe(1)
      await appUnverified.app.close()

      // Verified email → linked, password login still works, provider unchanged.
      const linked = await makeTestApp(GOOGLE_ENV, googleStubFetch({ sub: 'g-ok', email: 'duo@wembly.local', email_verified: true }))
      await registerPlayer(linked.app, { username: 'duo', email: 'duo@wembly.local', password: 'river-boat-404' })
      const sl = await linked.app.inject({ method: 'GET', url: '/auth/google' })
      const slState = sl.cookies.find(c => c.name === OAUTH_STATE_COOKIE)!.value
      const ok = await linked.app.inject({ method: 'GET', url: '/auth/google/callback', query: { code: 'c', state: slState }, cookies: { [OAUTH_STATE_COOKIE]: slState } })
      expect(location(ok)).toBe(`${APP_ORIGIN}/?auth=google`)
      const after = linked.db.prepare('SELECT google_sub, provider FROM users WHERE email_lower = ?').get('duo@wembly.local') as { google_sub: string | null; provider: string }
      expect(after.google_sub).toBe('g-ok')
      expect(after.provider).toBe('password')
      // Existing password still works alongside the new Google link.
      const loginResponse = await linked.app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'duo@wembly.local', password: 'river-boat-404' } })
      expect(loginResponse.statusCode).toBe(200)
      await linked.app.close()

      // Original app session still valid (untouched by other fixtures).
      const me = await app.inject({ method: 'GET', url: '/api/session', cookies: { [SESSION_COOKIE]: token } })
      expect((me.json() as { user: { username: string } | null }).user?.username).toBe('duo')
    } finally {
      await app.close()
    }
  })
})