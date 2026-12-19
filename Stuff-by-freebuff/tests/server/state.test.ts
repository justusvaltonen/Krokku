import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { setUserRole } from '../../server/repos'
import { type TestApp, asUser, login, makeTestApp, registerPlayer } from './helpers'

let ctx: TestApp
let aliceToken: string
let bobToken: string
let aliceId: string

const COURSE_MARKER = 'WEMBLY-DRAFT-MARKER-9021'

beforeAll(async () => {
  ctx = await makeTestApp()
  aliceToken = (await registerPlayer(ctx.app, { username: 'alice', email: 'alice@wembly.local', password: 'haus-mint-001' })).token
  const bob = await registerPlayer(ctx.app, { username: 'bob', email: 'bob@wembly.local', password: 'haus-mint-002' })
  bobToken = bob.token
  aliceId = (ctx.db.prepare('SELECT id FROM users WHERE username_lower = ?').get('alice') as { id: string }).id
})

afterAll(async () => {
  await ctx.app.close()
})

describe('player record (profile/progress/wallet/inventory + revisions)', () => {
  it('starts at revision 0 with identity defaults', async () => {
    const response = await ctx.app.inject(asUser(aliceToken, '/api/player'))
    expect(response.statusCode).toBe(200)
    const { player } = response.json() as { player: { displayName: string; revision: number; progress: object } }
    expect(player.displayName).toBe('alice')
    expect(player.revision).toBe(0)
    expect(player.progress).toEqual({})
    expect(response.headers['cache-control']).toBe('no-store')
  })

  it('accepts a write with the expected revision and bumps it', async () => {
    const first = await ctx.app.inject({
      method: 'PUT',
      url: '/api/player',
      cookies: { wembly_session: aliceToken },
      payload: { progress: { wins: 1, gatesCleared: 4 }, wallet: { piuha: 25 }, inventory: { boosts: { sprint: 1 } }, expectedRevision: 0 },
    })
    expect(first.statusCode).toBe(200)
    const afterFirst = (first.json() as { player: { revision: number; progress: { wins: number }; wallet: { piuha: number } } }).player
    expect(afterFirst.revision).toBe(1)
    expect(afterFirst.progress.wins).toBe(1)
    expect(afterFirst.wallet.piuha).toBe(25)

    const second = await ctx.app.inject({
      method: 'PUT',
      url: '/api/player',
      cookies: { wembly_session: aliceToken },
      payload: { progress: { wins: 2 }, expectedRevision: 1 },
    })
    expect(second.statusCode).toBe(200)
    expect((second.json() as { player: { revision: number } }).player.revision).toBe(2)
  })

  it('answers a stale write with 409 + the authoritative server state', async () => {
    const conflict = await ctx.app.inject({
      method: 'PUT',
      url: '/api/player',
      cookies: { wembly_session: aliceToken },
      payload: { progress: { wins: 999 }, expectedRevision: 0 }, // stale: server is at 2
    })
    expect(conflict.statusCode).toBe(409)
    const body = conflict.json() as { error: string; player: { revision: number; progress: { wins: number } } }
    expect(body.error).toBe('revision_conflict')
    expect(body.player.revision).toBe(2)
    expect(body.player.progress.wins).toBe(2) // losing write did not land

    const reread = await ctx.app.inject(asUser(aliceToken, '/api/player'))
    expect((reread.json() as { player: { progress: { wins: number } } }).player.progress.wins).toBe(2)
  })

  it('validates input: bad revisions, empty patches, hostile display names', async () => {
    const cases: Array<{ payload: object; status: number }> = [
      { payload: { progress: {}, expectedRevision: -1 }, status: 400 },
      { payload: { progress: {}, expectedRevision: 1.5 }, status: 400 },
      { payload: { expectedRevision: 2 }, status: 400 },
      { payload: { displayName: 'x', expectedRevision: 2 }, status: 400 },
      { payload: { displayName: '<script>hi</script>', expectedRevision: 2 }, status: 400 },
      { payload: { displayName: 'Alice on the Green', progress: {}, expectedRevision: 2 }, status: 200 },
    ]
    for (const { payload, status } of cases) {
      const response = await ctx.app.inject({ method: 'PUT', url: '/api/player', cookies: { wembly_session: aliceToken }, payload })
      expect(response.statusCode, JSON.stringify(payload)).toBe(status)
    }
    // That accepted display name persisted and bumped to revision 3.
    const reread = await ctx.app.inject(asUser(aliceToken, '/api/player'))
    expect((reread.json() as { player: { displayName: string; revision: number } }).player).toMatchObject({ displayName: 'Alice on the Green', revision: 3 })
  })

  it('rejects signed-out access', async () => {
    const response = await ctx.app.inject({ method: 'GET', url: '/api/player' })
    expect(response.statusCode).toBe(401)
  })
})

describe('game records (server ids, session ownership)', () => {
  it('creates with a server-generated id and lists only your own', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/games',
      cookies: { wembly_session: aliceToken },
      payload: { status: 'completed', title: 'First win', payload: { turns: 12, gates: 4 } },
    })
    expect(created.statusCode).toBe(201)
    const game = (created.json() as { game: { id: string; userId: string; status: string } }).game
    expect(game.id.startsWith('game_')).toBe(true)
    expect(game.userId).toBe(aliceId)
    expect(game.status).toBe('completed')

    await ctx.app.inject({ method: 'POST', url: '/api/games', cookies: { wembly_session: bobToken }, payload: { status: 'abandoned' } })

    const aliceList = (await ctx.app.inject(asUser(aliceToken, '/api/games'))).json() as { games: { title: string }[] }
    expect(aliceList.games).toHaveLength(1)
    expect(aliceList.games[0].title).toBe('First win')
  })

  it('validates status and body size', async () => {
    const badStatus = await ctx.app.inject({ method: 'POST', url: '/api/games', cookies: { wembly_session: aliceToken }, payload: { status: 'vibes' } })
    expect(badStatus.statusCode).toBe(400)
    const tooBig = await ctx.app.inject({
      method: 'POST',
      url: '/api/games',
      cookies: { wembly_session: aliceToken },
      payload: { status: 'completed', payload: { blob: 'x'.repeat(300 * 1024) } },
    })
    expect(tooBig.statusCode).toBe(413)
  })

  it('blocks cross-player reads with 404 (no existence oracle) and admin passes', async () => {
    const aliceGameId = ((await ctx.app.inject(asUser(aliceToken, '/api/games'))).json() as { games: { id: string }[] }).games[0].id

    const foreign = await ctx.app.inject(asUser(bobToken, `/api/games/${aliceGameId}`))
    expect(foreign.statusCode).toBe(404)

    const anonymous = await ctx.app.inject({ method: 'GET', url: `/api/games/${aliceGameId}` })
    expect(anonymous.statusCode).toBe(401)

    // Promote bob to admin in this app: ownership grants nothing, role does.
    setUserRole(ctx.db, aliceId, 'admin')
    const adminRead = await ctx.app.inject(asUser(aliceToken, `/api/games/${aliceGameId}`))
    expect(adminRead.statusCode).toBe(200)
    setUserRole(ctx.db, aliceId, 'player')

    const missing = await ctx.app.inject(asUser(aliceToken, '/api/games/game_does-not-exist'))
    expect(missing.statusCode).toBe(404)
  })
})

describe('course drafts (editor state server-side)', () => {
  it('round-trips a draft through create → list → get → update → delete', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/drafts',
      cookies: { wembly_session: aliceToken },
      payload: { title: 'Backyard v1', course: { seed: 42, marker: COURSE_MARKER, objects: [{ type: 'gate' }] } },
    })
    expect(created.statusCode).toBe(201)
    const draft = (created.json() as { draft: { id: string; revision: number } }).draft
    expect(draft.id.startsWith('draft_')).toBe(true)
    expect(draft.revision).toBe(1)

    // List is metadata only — a big course body never rides along.
    const list = (await ctx.app.inject(asUser(aliceToken, '/api/drafts'))).json() as { drafts: { id: string; course?: object }[] }
    expect(list.drafts).toHaveLength(1)
    expect(JSON.stringify(list.drafts)).not.toContain(COURSE_MARKER)

    const full = await ctx.app.inject(asUser(aliceToken, `/api/drafts/${draft.id}`))
    expect(full.body).toContain(COURSE_MARKER)

    const updated = await ctx.app.inject({
      method: 'PUT',
      url: `/api/drafts/${draft.id}`,
      cookies: { wembly_session: aliceToken },
      payload: { course: { seed: 7, marker: `${COURSE_MARKER}-v2` }, expectedRevision: 1 },
    })
    expect(updated.statusCode).toBe(200)
    expect((updated.json() as { draft: { revision: number } }).draft.revision).toBe(2)

    const conflict = await ctx.app.inject({
      method: 'PUT',
      url: `/api/drafts/${draft.id}`,
      cookies: { wembly_session: aliceToken },
      payload: { course: { seed: 7 }, expectedRevision: 1 },
    })
    expect(conflict.statusCode).toBe(409)
    expect((conflict.json() as { error: string }).error).toBe('revision_conflict')

    const removed = await ctx.app.inject({ method: 'DELETE', url: `/api/drafts/${draft.id}`, cookies: { wembly_session: aliceToken } })
    expect(removed.statusCode).toBe(200)
    const gone = await ctx.app.inject(asUser(aliceToken, `/api/drafts/${draft.id}`))
    expect(gone.statusCode).toBe(404)
  })

  it('keeps drafts private between players', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/drafts',
      cookies: { wembly_session: aliceToken },
      payload: { title: 'Secret course', course: { seed: 1, marker: 'PRIVATE-MARKER' } },
    })
    const id = (created.json() as { draft: { id: string } }).draft.id

    const bobsList = (await ctx.app.inject(asUser(bobToken, '/api/drafts'))).json() as { drafts: unknown[] }
    expect(bobsList.drafts).toHaveLength(0)
    const bobsRead = await ctx.app.inject(asUser(bobToken, `/api/drafts/${id}`))
    expect(bobsRead.statusCode).toBe(404)
    const bobsDelete = await ctx.app.inject({ method: 'DELETE', url: `/api/drafts/${id}`, cookies: { wembly_session: bobToken } })
    expect(bobsDelete.statusCode).toBe(404)
    const anonymous = await ctx.app.inject({ method: 'GET', url: `/api/drafts/${id}` })
    expect(anonymous.statusCode).toBe(401)
  })
})

describe('session endpoint freshness', () => {
  it('reflects a fresh login immediately and returns null when signed out', async () => {
    const token = await login(ctx.app, 'bob@wembly.local', 'haus-mint-002')
    const response = await ctx.app.inject(asUser(token, '/api/session'))
    expect((response.json() as { user: { username: string } | null }).user?.username).toBe('bob')
    const signedOut = await ctx.app.inject({ method: 'GET', url: '/api/session' })
    expect(signedOut.json()).toEqual({ user: null })
  })
})