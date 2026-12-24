import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { SESSION_COOKIE } from '../../server/auth/session'
import { createPasswordReset, ids } from '../../server/repos'
import { RESET_TTL_MS } from '../../server/auth/session'
import { type TestApp, makeTestApp, registerPlayer, resetTokenFromOutbox } from './helpers'

let ctx: TestApp

const forgot = (email: string) => ctx.app.inject({ method: 'POST', url: '/api/auth/forgot', payload: { email } })

beforeAll(async () => {
  ctx = await makeTestApp()
  await registerPlayer(ctx.app, { username: 'forgetful', email: 'forgetful@wembly.local', password: 'lantern-ditch-08' })
})

afterAll(async () => {
  await ctx.app.close()
})

describe('forgot password', () => {
  it('disables password reset in production until real mail is configured', async () => {
    const prod = await makeTestApp({ NODE_ENV: 'production' })
    try {
      await registerPlayer(prod.app, { username: 'no-mail', email: 'no-mail@wembly.local', password: 'lantern-ditch-08' })
      for (const email of ['no-mail@wembly.local', 'unknown@wembly.local']) {
        const res = await prod.app.inject({ method: 'POST', url: '/api/auth/forgot', payload: { email } })
        expect(res.statusCode).toBe(503)
        expect(res.json().error).toBe('password_reset_not_configured')
      }
      expect(prod.mailer.outbox).toHaveLength(0)
    } finally {
      await prod.app.close()
      prod.db.close()
    }
  })

  it('answers identically for known and unknown addresses, mailing only the known one', async () => {
    const known = await forgot('forgetful@wembly.local')
    const unknown = await forgot('nobody@wembly.local')
    expect(known.statusCode).toBe(202)
    expect(unknown.statusCode).toBe(202)
    expect(known.json()).toEqual(unknown.json())
    expect(unknown.json()).toEqual({ ok: true, message: 'If that address has an account, a password reset link is on its way.' })

    expect(ctx.mailer.outbox).toHaveLength(1)
    expect(ctx.mailer.outbox[0].to).toBe('forgetful@wembly.local')
    expect(ctx.mailer.outbox[0].text).toContain('http://localhost:5173/?reset=')
  })

  it('normalizes the address casing before lookup', async () => {
    const response = await forgot('  FORGETFUL@Wembly.LOCAL ')
    expect(response.statusCode).toBe(202)
    expect(ctx.mailer.outbox).toHaveLength(2)
  })

  it('sends nothing for a banned account but keeps the generic answer', async () => {
    const { response } = await registerPlayer(ctx.app, { username: 'banned-reset', email: 'banned@wembly.local', password: 'tulip-fence-90' })
    expect(response.statusCode).toBe(201)
    const id = (ctx.db.prepare('SELECT id FROM users WHERE username_lower = ?').get('banned-reset') as { id: string }).id
    ctx.db.prepare('UPDATE users SET banned = 1 WHERE id = ?').run(id)

    const before = ctx.mailer.outbox.length
    const res = await forgot('banned@wembly.local')
    expect(res.statusCode).toBe(202)
    expect(ctx.mailer.outbox.length).toBe(before)
  })

  it('rate-limits repeated forgot requests per address', async () => {
    // Fresh window first: earlier tests in this file already used this address.
    ctx.clock.advance(11 * 60_000)
    for (let i = 0; i < 3; i += 1) {
      const res = await forgot('forgetful@wembly.local')
      expect(res.statusCode, `attempt ${i + 1}`).toBe(202)
    }
    const blocked = await forgot('forgetful@wembly.local')
    expect(blocked.statusCode).toBe(429)
    expect(blocked.headers['retry-after']).toBeDefined()

    ctx.clock.advance(11 * 60_000)
    const nextWindow = await forgot('forgetful@wembly.local')
    expect(nextWindow.statusCode).toBe(202)
  })
})

describe('reset password', () => {
  it('accepts the mailed token, revokes old sessions, and flips to the new password', async () => {
    // A pre-reset session that must die with the old password.
    const stale = await ctx.app.inject({ method: 'POST', url: '/api/auth/register', payload: { username: 'turncoat', email: 'turncoat@wembly.local', password: 'old-thread-101' } })
    const staleToken = stale.cookies.find(c => c.name === SESSION_COOKIE)!.value!

    await forgot('turncoat@wembly.local')
    const token = resetTokenFromOutbox(ctx.mailer)

    const reset = await ctx.app.inject({ method: 'POST', url: '/api/auth/reset', payload: { token, password: 'new-thread-202' } })
    expect(reset.statusCode).toBe(200)

    const oldLogin = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'turncoat', password: 'old-thread-101' } })
    expect(oldLogin.statusCode).toBe(401)
    const newLogin = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'turncoat', password: 'new-thread-202' } })
    expect(newLogin.statusCode).toBe(200)

    const replay = await ctx.app.inject({ method: 'GET', url: '/api/session', cookies: { [SESSION_COOKIE]: staleToken } })
    expect((replay.json() as { user: unknown }).user).toBeNull()
  })

  it('refuses to reuse a consumed token', async () => {
    await registerPlayer(ctx.app, { username: 'oneshot', email: 'oneshot@wembly.local', password: 'egret-mirror-19' })
    await forgot('oneshot@wembly.local')
    const token = resetTokenFromOutbox(ctx.mailer)

    const first = await ctx.app.inject({ method: 'POST', url: '/api/auth/reset', payload: { token, password: 'second-wind-77' } })
    expect(first.statusCode).toBe(200)
    const second = await ctx.app.inject({ method: 'POST', url: '/api/auth/reset', payload: { token, password: 'third-wind-88' } })
    expect(second.statusCode).toBe(400)
    expect((second.json() as { error: string }).error).toBe('invalid_or_expired_token')
  })

  it('refuses an expired token', async () => {
    await registerPlayer(ctx.app, { username: 'laggard', email: 'laggard@wembly.local', password: 'juniper-boat-41' })
    const userId = (ctx.db.prepare('SELECT id FROM users WHERE username_lower = ?').get('laggard') as { id: string }).id
    const direct = createPasswordReset(ctx.db, userId, RESET_TTL_MS, ids)
    ctx.db.prepare('UPDATE password_resets SET expires_at = ? WHERE token_hash IS NOT NULL').run('2000-01-01T00:00:00.000Z')

    const response = await ctx.app.inject({ method: 'POST', url: '/api/auth/reset', payload: { token: direct.token, password: 'brand-new-43x' } })
    expect(response.statusCode).toBe(400)
    expect((response.json() as { error: string }).error).toBe('invalid_or_expired_token')
  })

  it('validates the new password and still burns the token on refusal', async () => {
    await registerPlayer(ctx.app, { username: 'parsimon', email: 'parsimon@wembly.local', password: 'valid-pass-500' })
    await forgot('parsimon@wembly.local')
    const token = resetTokenFromOutbox(ctx.mailer)

    const weak = await ctx.app.inject({ method: 'POST', url: '/api/auth/reset', payload: { token, password: 'password123' } })
    expect(weak.statusCode).toBe(400)
    expect((weak.json() as { error: string }).error).toBe('invalid_password')

    // Token was consumed first: even a strong retry can't reuse it.
    const retry = await ctx.app.inject({ method: 'POST', url: '/api/auth/reset', payload: { token, password: 'valid-pass-999' } })
    expect(retry.statusCode).toBe(400)

    // And the original password still works (nothing changed on refusal).
    const original = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'parsimon', password: 'valid-pass-500' } })
    expect(original.statusCode).toBe(200)
  })

  it('rejects a garbage token without touching anything', async () => {
    const response = await ctx.app.inject({ method: 'POST', url: '/api/auth/reset', payload: { token: 'definitely-not-a-token', password: 'valid-pass-501' } })
    expect(response.statusCode).toBe(400)
  })
})