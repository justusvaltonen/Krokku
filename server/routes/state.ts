/**
 * Owned-state routes: the player record (profile/progress/wallet/inventory with
 * optimistic revisions), game records, and editor course drafts.
 *
 * Ownership always comes from the authenticated session — a body can name any
 * user id it likes and it is ignored. Cross-player reads answer 404 so foreign
 * record ids can't be probed for existence.
 */
import type { FastifyInstance } from 'fastify'

import {
  type AppContext,
  HttpError,
  rateLimit,
  readBody,
  readInt,
  readObject,
  readString,
  requireOwnerOrAdmin,
  requireUser,
} from '../context'
import { validateDisplayName } from '../auth/passwords'
import {
  createDraft,
  createGame,
  deleteDraft,
  deleteGame,
  getDraft,
  getGame,
  getPlayer,
  listDrafts,
  listGames,
  updateDraft,
  updatePlayer,
} from '../repos'
import type { DraftRecord, GameRecord, GameStatus } from '../repos'

const MAX_PROGRESS_BYTES = 64 * 1024
const MAX_GAME_PAYLOAD_BYTES = 256 * 1024
const MAX_COURSE_BYTES = 1024 * 1024
const GAME_STATUSES: readonly GameStatus[] = ['completed', 'abandoned', 'interrupted']

function limitFromQuery(query: unknown, fallback: number, max: number): number {
  const raw = (query as { limit?: unknown } | undefined)?.limit
  if (raw === undefined) return fallback
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 1) throw new HttpError(400, 'invalid_limit', 'limit must be a positive integer.')
  return Math.min(value, max)
}

export async function stateRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  // --- player record -------------------------------------------------------
  app.get('/api/player', async (request, reply) => {
    const user = requireUser(ctx, request)
    reply.header('cache-control', 'no-store')
    const player = getPlayer(ctx.db, user.id)
    if (!player) throw new HttpError(500, 'player_missing', 'Player record missing.')
    return reply.send({ player })
  })

  app.put('/api/player', async (request, reply) => {
    const user = requireUser(ctx, request)
    rateLimit(ctx, request, 'player-put', 60, 60_000)
    const body = readBody(request)
    const expectedRevision = readInt(body, 'expectedRevision')

    const patch: Parameters<typeof updatePlayer>[2] = {}
    if ('displayName' in body) {
      const problem = validateDisplayName(body.displayName)
      if (problem) throw new HttpError(400, 'invalid_displayName', problem.message)
      patch.displayName = (body.displayName as string).trim()
    }
    if ('progress' in body) patch.progress = readObject(body, 'progress', MAX_PROGRESS_BYTES)
    if ('wallet' in body) patch.wallet = readObject(body, 'wallet', MAX_PROGRESS_BYTES)
    if ('inventory' in body) patch.inventory = readObject(body, 'inventory', MAX_PROGRESS_BYTES)
    if (Object.keys(patch).length === 0) throw new HttpError(400, 'invalid_body', 'Nothing to update.')

    const result = updatePlayer(ctx.db, user.id, patch, expectedRevision)
    if (!result.ok) {
      // Conflict carries the current server state so the client can merge or
      // rebase without a second round trip.
      return reply.code(409).send({ error: 'revision_conflict', player: result.player })
    }
    return reply.send({ player: result.player })
  })

  // --- game records ---------------------------------------------------------
  app.get('/api/games', async (request, reply) => {
    const user = requireUser(ctx, request)
    reply.header('cache-control', 'no-store')
    const limit = limitFromQuery(request.query, 20, 100)
    return reply.send({ games: listGames(ctx.db, user.id, limit) })
  })

  app.post('/api/games', async (request, reply) => {
    const user = requireUser(ctx, request)
    rateLimit(ctx, request, 'games-post', 30, 60_000)
    const body = readBody(request)
    const status = readString(body, 'status', 32) as GameStatus
    if (!GAME_STATUSES.includes(status)) throw new HttpError(400, 'invalid_status', 'status must be completed | abandoned | interrupted.')
    const title = typeof body.title === 'string' ? body.title.slice(0, 120) : ''
    const payload = body.payload === undefined ? {} : readObject(body, 'payload', MAX_GAME_PAYLOAD_BYTES)

    // Ownership + identity are server-controlled: ids are generated here.
    const game: GameRecord = createGame(ctx.db, user.id, status, title, payload)
    return reply.code(201).send({ game })
  })

  app.get('/api/games/:id', async (request, reply) => {
    const user = requireUser(ctx, request)
    const { id } = request.params as { id: string }
    const game = getGame(ctx.db, id)
    requireOwnerOrAdmin(user, game?.userId ?? '')
    if (!game) throw new HttpError(404, 'not_found', 'No such record.')
    reply.header('cache-control', 'no-store')
    return reply.send({ game })
  })

  app.delete('/api/games/:id', async (request, reply) => {
    const user = requireUser(ctx, request)
    const { id } = request.params as { id: string }
    const game = getGame(ctx.db, id)
    requireOwnerOrAdmin(user, game?.userId ?? '')
    if (!game || !deleteGame(ctx.db, id)) throw new HttpError(404, 'not_found', 'No such record.')
    return reply.send({ ok: true })
  })

  // --- course drafts ---------------------------------------------------------
  app.get('/api/drafts', async (request, reply) => {
    const user = requireUser(ctx, request)
    reply.header('cache-control', 'no-store')
    return reply.send({ drafts: listDrafts(ctx.db, user.id) })
  })

  app.post('/api/drafts', async (request, reply) => {
    const user = requireUser(ctx, request)
    rateLimit(ctx, request, 'drafts-post', 30, 60_000)
    const body = readBody(request)
    const course = readObject(body, 'course', MAX_COURSE_BYTES)
    const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 120) : 'Untitled course'
    const draft: DraftRecord = createDraft(ctx.db, user.id, title, course)
    return reply.code(201).send({ draft })
  })

  app.get('/api/drafts/:id', async (request, reply) => {
    const user = requireUser(ctx, request)
    const { id } = request.params as { id: string }
    const draft = getDraft(ctx.db, id)
    requireOwnerOrAdmin(user, draft?.userId ?? '')
    if (!draft) throw new HttpError(404, 'not_found', 'No such record.')
    reply.header('cache-control', 'no-store')
    return reply.send({ draft })
  })

  app.put('/api/drafts/:id', async (request, reply) => {
    const user = requireUser(ctx, request)
    rateLimit(ctx, request, 'drafts-put', 60, 60_000)
    const { id } = request.params as { id: string }
    const existing = getDraft(ctx.db, id)
    requireOwnerOrAdmin(user, existing?.userId ?? '')
    if (!existing) throw new HttpError(404, 'not_found', 'No such record.')

    const body = readBody(request)
    const expectedRevision = readInt(body, 'expectedRevision')
    const patch: { title?: string; course?: object } = {}
    if ('course' in body) patch.course = readObject(body, 'course', MAX_COURSE_BYTES)
    if ('title' in body) {
      if (typeof body.title !== 'string') throw new HttpError(400, 'invalid_field', 'Field "title" must be a string.')
      patch.title = body.title.trim().slice(0, 120) || existing.title
    }
    if (Object.keys(patch).length === 0) throw new HttpError(400, 'invalid_body', 'Nothing to update.')

    const result = updateDraft(ctx.db, id, patch, expectedRevision)
    if (!result.ok) {
      if (result.reason === 'missing') throw new HttpError(404, 'not_found', 'No such record.')
      return reply.code(409).send({ error: 'revision_conflict', draft: result.draft })
    }
    return reply.send({ draft: result.draft })
  })

  app.delete('/api/drafts/:id', async (request, reply) => {
    const user = requireUser(ctx, request)
    const { id } = request.params as { id: string }
    const draft = getDraft(ctx.db, id)
    requireOwnerOrAdmin(user, draft?.userId ?? '')
    if (!draft || !deleteDraft(ctx.db, id)) throw new HttpError(404, 'not_found', 'No such record.')
    return reply.send({ ok: true })
  })
}