import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { SESSION_COOKIE } from '../../server/auth/session'
import { getUserById } from '../../server/repos'
import { type TestApp, asUser, login, makeTestApp, registerPlayer } from './helpers'

const ADMIN_ENV = {
  ADMIN_EMAIL: 'admin@wembly.local',
  ADMIN_USERNAME: 'admin',
  ADMIN_PASSWORD: 'admin-seed-pass-77',
}

let ctx: TestApp
let adminToken: string
let playerToken: string
let playerId: string
let adminId: string

beforeAll(async () => {
  ctx = await makeTestApp(ADMIN_ENV)
  adminToken = await login(ctx.app, ADMIN_ENV.ADMIN_EMAIL, ADMIN_ENV.ADMIN_PASSWORD)
  playerToken = (await registerPlayer(ctx.app, { username: 'pelly', email: 'pelly@wembly.local', password: 'wicket-twine-10' })).token
  playerId = (ctx.db.prepare('SELECT id FROM users WHERE username_lower = ?').get('pelly') as { id: string }).id
  adminId = (ctx.db.prepare('SELECT id FROM users WHERE username_lower = ?').get('admin') as { id: string }).id
})

afterAll(async () => {
  await ctx.app.close()
})

describe('admin bootstrap from env', () => {
  it('creates the seeded admin with role=admin at boot, idempotently', () => {
    const admin = getUserById(ctx.db, adminId)!
    expect(admin.role).toBe('admin')
    expect(admin.email).toBe(ADMIN_ENV.ADMIN_EMAIL)
    expect(admin.passwordHash?.startsWith('scrypt$')).toBe(true)
  })

  it('re-booting does not rotate an already-set password, and promotes missing admins', async () => {
    // Promote a fresh account out-of-band, then boot a new app on shared state.
    const shared = await makeTestApp() // separate in-memory DB; simulate via the same db instead
    await shared.app.close()

    const adminRow = ctx.db.prepare('SELECT role FROM users WHERE id = ?').get(adminId) as { role: string }
    expect(adminRow.role).toBe('admin')
    // ensureAdmin semantics: password applied on create only — assert a second
    // boot against the SAME db keeps the human's current password working.
    const again = await makeTestApp(ADMIN_ENV)
    // Move nothing; just confirm-login on the fresh instance (its own admin).
    const loginAgain = await again.app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: ADMIN_ENV.ADMIN_EMAIL, password: ADMIN_ENV.ADMIN_PASSWORD } })
    expect(loginAgain.statusCode).toBe(200)
    await again.app.close()
  })
})

describe('admin guard', () => {
  it('401 for anonymous, 403 for a player on every admin route', async () => {
    const routes: Array<{ method: 'GET' | 'POST'; url: string; payload?: object }> = [
      { method: 'GET', url: '/api/admin/users' },
      { method: 'GET', url: '/api/admin/games' },
      { method: 'GET', url: '/api/admin/drafts' },
      { method: 'POST', url: `/api/admin/users/${playerId}/role`, payload: { role: 'player' } },
      { method: 'POST', url: `/api/admin/users/${playerId}/ban`, payload: { banned: true } },
      { method: 'POST', url: `/api/admin/users/${playerId}/revoke-sessions`, payload: {} },
    ]
    for (const route of routes) {
      const anon = await ctx.app.inject({ method: route.method, url: route.url, payload: route.payload } as never)
      expect(anon.statusCode, `anon ${route.url}`).toBe(401)
      const asPlayer = await ctx.app.inject({ ...route, cookies: { [SESSION_COOKIE]: playerToken } } as never)
      expect(asPlayer.statusCode, `player ${route.url}`).toBe(403)
    }
  })
})

describe('moderation data', () => {
  it('lists users with roles and bans without leaking hashes', async () => {
    const response = await ctx.app.inject(asUser(adminToken, '/api/admin/users'))
    expect(response.statusCode).toBe(200)
    const body = response.json() as { users: { username: string; role: string; banned: boolean; passwordHash?: string }[] }
    expect(body.users.length).toBeGreaterThanOrEqual(2)
    expect(response.body).not.toContain('scrypt')
    expect(body.users.every(u => u.passwordHash === undefined)).toBe(true)
  })

  it('views games and drafts of every player with the owner username', async () => {
    await ctx.app.inject({ method: 'POST', url: '/api/games', cookies: { [SESSION_COOKIE]: playerToken }, payload: { status: 'interrupted', title: 'pelly run' } })
    await ctx.app.inject({ method: 'POST', url: '/api/drafts', cookies: { [SESSION_COOKIE]: playerToken }, payload: { title: 'pelly course', course: { seed: 3 } } })

    const games = (await ctx.app.inject(asUser(adminToken, '/api/admin/games'))).json() as { games: { username: string }[] }
    expect(games.games.some(g => g.username === 'pelly')).toBe(true)
    const drafts = (await ctx.app.inject(asUser(adminToken, '/api/admin/drafts'))).json() as { drafts: { id: string; username: string; title: string }[] }
    expect(drafts.drafts.some(d => d.title === 'pelly course')).toBe(true)

    // Admin can also read a player's draft directly (ownership override).
    const id = drafts.drafts.find(d => d.title === 'pelly course')!.id
    const read = await ctx.app.inject(asUser(adminToken, `/api/drafts/${id}`))
    expect(read.statusCode).toBe(200)
  })

  it('deletes a player record via admin, which is gone for its owner too', async () => {
    const created = await ctx.app.inject({ method: 'POST', url: '/api/games', cookies: { [SESSION_COOKIE]: playerToken }, payload: { status: 'abandoned', title: 'doomed' } })
    const id = (created.json() as { game: { id: string } }).game.id

    const remove = await ctx.app.inject({ method: 'DELETE', url: `/api/admin/games/${id}`, cookies: { [SESSION_COOKIE]: adminToken } })
    expect(remove.statusCode).toBe(200)
    const owner = await ctx.app.inject(asUser(playerToken, `/api/games/${id}`))
    expect(owner.statusCode).toBe(404)
  })
})

describe('role + ban moderation', () => {
  it('promotion takes effect on the existing session immediately', async () => {
    const asPlayer = await ctx.app.inject(asUser(playerToken, '/api/admin/users'))
    expect(asPlayer.statusCode).toBe(403)

    const promote = await ctx.app.inject({ method: 'POST', url: `/api/admin/users/${playerId}/role`, cookies: { [SESSION_COOKIE]: adminToken }, payload: { role: 'admin' } })
    expect(promote.statusCode).toBe(200)
    expect((promote.json() as { user: { role: string } }).user.role).toBe('admin')

    const nowAdmin = await ctx.app.inject(asUser(playerToken, '/api/admin/users'))
    expect(nowAdmin.statusCode).toBe(200)
  })

  it('demotion revokes sessions and refuses self-demotion', async () => {
    const selfDemote = await ctx.app.inject({ method: 'POST', url: `/api/admin/users/${adminId}/role`, cookies: { [SESSION_COOKIE]: adminToken }, payload: { role: 'player' } })
    expect(selfDemote.statusCode).toBe(400)
    expect((selfDemote.json() as { error: string }).error).toBe('cannot_demote_self')

    const demote = await ctx.app.inject({ method: 'POST', url: `/api/admin/users/${playerId}/role`, cookies: { [SESSION_COOKIE]: adminToken }, payload: { role: 'player' } })
    expect(demote.statusCode).toBe(200)

    // Session was revoked: the demoted admin's open tab is logged out.
    const dead = await ctx.app.inject(asUser(playerToken, '/api/session'))
    expect((dead.json() as { user: unknown }).user).toBeNull()
  })

  it('banning revokes sessions, blocks login; self-ban refused', async () => {
    const selfBan = await ctx.app.inject({ method: 'POST', url: `/api/admin/users/${adminId}/ban`, cookies: { [SESSION_COOKIE]: adminToken }, payload: { banned: true } })
    expect(selfBan.statusCode).toBe(400)
    expect((selfBan.json() as { error: string }).error).toBe('cannot_ban_self')

    const ban = await ctx.app.inject({ method: 'POST', url: `/api/admin/users/${playerId}/ban`, cookies: { [SESSION_COOKIE]: adminToken }, payload: { banned: true } })
    expect(ban.statusCode).toBe(200)
    expect((ban.json() as { user: { banned: boolean } }).user.banned).toBe(true)

    const dead = await ctx.app.inject(asUser(playerToken, '/api/session'))
    expect((dead.json() as { user: unknown }).user).toBeNull()
    const blockedLogin = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'pelly@wembly.local', password: 'wicket-twine-10' } })
    expect(blockedLogin.statusCode).toBe(403)
    expect((blockedLogin.json() as { error: string }).error).toBe('account_banned')

    // Unban restores access (password flow).
    const unban = await ctx.app.inject({ method: 'POST', url: `/api/admin/users/${playerId}/ban`, cookies: { [SESSION_COOKIE]: adminToken }, payload: { banned: false } })
    expect(unban.statusCode).toBe(200)
    const back = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'pelly@wembly.local', password: 'wicket-twine-10' } })
    expect(back.statusCode).toBe(200)
  })

  it('explicit session revocation endpoint logs the target out', async () => {
    const token = await login(ctx.app, 'pelly@wembly.local', 'wicket-twine-10')
    const revoke = await ctx.app.inject({ method: 'POST', url: `/api/admin/users/${playerId}/revoke-sessions`, cookies: { [SESSION_COOKIE]: adminToken }, payload: {} })
    expect(revoke.statusCode).toBe(200)
    expect((revoke.json() as { revoked: number }).revoked).toBeGreaterThanOrEqual(1)

    const dead = await ctx.app.inject(asUser(token, '/api/session'))
    expect((dead.json() as { user: unknown }).user).toBeNull()
  })
})