/**
 * Admin routes: moderation + data inspection, guarded by role=admin.
 *
 * Lockout guards: an admin can neither demote nor ban themselves, so a single
 * click can never leave the server with zero admins.
 */
import type { FastifyInstance } from 'fastify'

import { type AppContext, HttpError, rateLimit, readBody, readString, requireAdmin } from '../context'
import {
  deleteDraft,
  deleteGame,
  getDraft,
  getGame,
  getUserById,
  listAllDrafts,
  listAllGames,
  listUsers,
  revokeAllSessions,
  setUserBanned,
  setUserRole,
} from '../repos'

function publicish(user: {
  id: string
  username: string
  email: string
  provider: 'password' | 'google'
  role: 'player' | 'admin'
  banned: boolean
  createdAt: string
}) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    provider: user.provider,
    role: user.role,
    banned: user.banned,
    createdAt: user.createdAt,
  }
}

function limitFromQuery(query: unknown, fallback: number, max: number): number {
  const raw = (query as { limit?: unknown } | undefined)?.limit
  if (raw === undefined) return fallback
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 1) throw new HttpError(400, 'invalid_limit', 'limit must be a positive integer.')
  return Math.min(value, max)
}

export async function adminRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  // --- users ---------------------------------------------------------------
  app.get('/api/admin/users', async (request, reply) => {
    requireAdmin(ctx, request)
    reply.header('cache-control', 'no-store')
    return reply.send({ users: listUsers(ctx.db).map(publicish) })
  })

  app.post('/api/admin/users/:id/role', async (request, reply) => {
    const admin = requireAdmin(ctx, request)
    rateLimit(ctx, request, 'admin-role', 30, 60_000)
    const { id } = request.params as { id: string }
    const body = readBody(request)
    const role = readString(body, 'role', 16)
    if (role !== 'player' && role !== 'admin') throw new HttpError(400, 'invalid_role', 'role must be player | admin.')

    if (id === admin.id && role !== 'admin') {
      throw new HttpError(400, 'cannot_demote_self', 'You cannot remove your own admin role.')
    }
    const target = getUserById(ctx.db, id)
    if (!target) throw new HttpError(404, 'not_found', 'No such user.')
    setUserRole(ctx.db, id, role)
    // Role changes must matter immediately: kill live sessions so a demoted
    // admin's open tabs lose access on their next request.
    if (role === 'player') revokeAllSessions(ctx.db, id)
    return reply.send({ user: publicish(getUserById(ctx.db, id)!) })
  })

  app.post('/api/admin/users/:id/ban', async (request, reply) => {
    const admin = requireAdmin(ctx, request)
    rateLimit(ctx, request, 'admin-ban', 30, 60_000)
    const { id } = request.params as { id: string }
    const body = readBody(request)
    if (typeof body.banned !== 'boolean') throw new HttpError(400, 'invalid_field', 'Field "banned" must be a boolean.')
    if (id === admin.id) throw new HttpError(400, 'cannot_ban_self', 'You cannot ban yourself.')

    const target = getUserById(ctx.db, id)
    if (!target) throw new HttpError(404, 'not_found', 'No such user.')
    setUserBanned(ctx.db, id, body.banned)
    if (body.banned) revokeAllSessions(ctx.db, id) // banned means out, now
    return reply.send({ user: publicish(getUserById(ctx.db, id)!) })
  })

  app.post('/api/admin/users/:id/revoke-sessions', async (request, reply) => {
    requireAdmin(ctx, request)
    const { id } = request.params as { id: string }
    const target = getUserById(ctx.db, id)
    if (!target) throw new HttpError(404, 'not_found', 'No such user.')
    return reply.send({ revoked: revokeAllSessions(ctx.db, id) })
  })

  // --- data: games ----------------------------------------------------------
  app.get('/api/admin/games', async (request, reply) => {
    requireAdmin(ctx, request)
    reply.header('cache-control', 'no-store')
    const limit = limitFromQuery(request.query, 50, 200)
    return reply.send({ games: listAllGames(ctx.db, limit) })
  })

  app.delete('/api/admin/games/:id', async (request, reply) => {
    requireAdmin(ctx, request)
    const { id } = request.params as { id: string }
    if (!getGame(ctx.db, id) || !deleteGame(ctx.db, id)) throw new HttpError(404, 'not_found', 'No such record.')
    return reply.send({ ok: true })
  })

  // --- data: drafts ---------------------------------------------------------
  app.get('/api/admin/drafts', async (request, reply) => {
    requireAdmin(ctx, request)
    reply.header('cache-control', 'no-store')
    const limit = limitFromQuery(request.query, 50, 200)
    return reply.send({ drafts: listAllDrafts(ctx.db, limit) })
  })

  app.delete('/api/admin/drafts/:id', async (request, reply) => {
    requireAdmin(ctx, request)
    const { id } = request.params as { id: string }
    if (!getDraft(ctx.db, id) || !deleteDraft(ctx.db, id)) throw new HttpError(404, 'not_found', 'No such record.')
    return reply.send({ ok: true })
  })
}