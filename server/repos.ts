/**
 * Data-access layer: every SQL statement in the server lives here.
 *
 * Rules:
 *  - Always prepared statements with bound parameters (no string interpolation).
 *  - Username/email uniqueness is enforced on *_lower columns so comparisons
 *    are case-insensitive without harming the original casing.
 *  - Sessions store only SHA-256 hashes of bearer tokens, so a leaked database
 *    dump cannot be replayed as live sessions.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { Db } from './db/index'

export type Role = 'player' | 'admin'
export type GameStatus = 'completed' | 'abandoned' | 'interrupted'

export interface User {
  id: string
  username: string
  email: string
  passwordHash: string | null
  provider: 'password' | 'google'
  googleSub: string | null
  role: Role
  banned: boolean
  createdAt: string
  updatedAt: string
}

interface UserRow {
  id: string
  username: string
  email: string
  password_hash: string | null
  provider: 'password' | 'google'
  google_sub: string | null
  role: Role
  banned: number
  created_at: string
  updated_at: string
}

const USER_COLUMNS = 'id, username, email, password_hash, provider, google_sub, role, banned, created_at, updated_at'

function toUser(row: UserRow): User {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    passwordHash: row.password_hash,
    provider: row.provider,
    googleSub: row.google_sub,
    role: row.role,
    banned: row.banned === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** Time + id source so tests can pin clocks and ids. */
export interface Ids {
  nowIso(): string
  id(prefix: string): string
  token(bytes?: number): string
}

export const ids: Ids = {
  nowIso: () => new Date().toISOString(),
  id: prefix => `${prefix}_${randomUUID()}`,
  token: (bytes = 32) => randomBytes(bytes).toString('base64url'),
}

// --- users -----------------------------------------------------------------

export interface NewUser {
  username: string
  email: string
  passwordHash: string | null
  provider: 'password' | 'google'
  googleSub?: string | null
  role?: Role
}

export function createUser(db: Db, input: NewUser, idg: Ids = ids): User {
  const now = idg.nowIso()
  const id = idg.id('usr')
  db.prepare(
    `INSERT INTO users (id, username, username_lower, email, email_lower, password_hash, provider, google_sub, role, banned, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
  ).run(id, input.username, input.username.toLowerCase(), input.email, input.email.toLowerCase(), input.passwordHash, input.provider, input.googleSub ?? null, input.role ?? 'player', now, now)
  // Player row is created with the user so every account owns state from birth.
  db.prepare('INSERT INTO players (user_id, display_name, progress, wallet, inventory, revision, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?)').run(
    id,
    input.username,
    '{}',
    '{}',
    '{}',
    now,
  )
  return getUserById(db, id)!
}

export function getUserById(db: Db, id: string): User | null {
  const row = db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`).get(id) as UserRow | undefined
  return row ? toUser(row) : null
}

export function getUserByUsername(db: Db, username: string): User | null {
  const row = db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE username_lower = ?`).get(username.toLowerCase()) as UserRow | undefined
  return row ? toUser(row) : null
}

export function getUserByEmail(db: Db, email: string): User | null {
  const row = db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE email_lower = ?`).get(email.toLowerCase()) as UserRow | undefined
  return row ? toUser(row) : null
}

/** Login looks up by email OR username in one query. */
export function getUserByIdentifier(db: Db, identifier: string): User | null {
  const key = identifier.toLowerCase()
  const row = db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE email_lower = ? OR username_lower = ?`).get(key, key) as UserRow | undefined
  return row ? toUser(row) : null
}

export function getUserByGoogleSub(db: Db, sub: string): User | null {
  const row = db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE google_sub = ?`).get(sub) as UserRow | undefined
  return row ? toUser(row) : null
}

export function listUsers(db: Db): User[] {
  const rows = db.prepare(`SELECT ${USER_COLUMNS} FROM users ORDER BY created_at ASC`).all() as UserRow[]
  return rows.map(toUser)
}

export function setUserPassword(db: Db, userId: string, passwordHash: string): void {
  db.prepare('UPDATE users SET password_hash = ?, provider = ?, updated_at = ? WHERE id = ?').run(passwordHash, 'password', ids.nowIso(), userId)
}

export function setUserRole(db: Db, userId: string, role: Role): void {
  db.prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?').run(role, ids.nowIso(), userId)
}

export function setUserBanned(db: Db, userId: string, banned: boolean): void {
  db.prepare('UPDATE users SET banned = ?, updated_at = ? WHERE id = ?').run(banned ? 1 : 0, ids.nowIso(), userId)
}

export function linkGoogleAccount(db: Db, userId: string, sub: string): void {
  db.prepare('UPDATE users SET google_sub = ?, updated_at = ? WHERE id = ?').run(sub, ids.nowIso(), userId)
}

/**
 * Idempotent admin bootstrap: create the env-configured admin when missing and
 * promote an existing account when present. The env password is applied only on
 * creation — a later password change by the human is never clobbered on reboot.
 */
export async function ensureAdmin(
  db: Db,
  spec: { email: string; username: string; password: string },
  hash: (password: string) => Promise<string>,
): Promise<User> {
  const existing = getUserByEmail(db, spec.email) ?? getUserByUsername(db, spec.username)
  if (existing) {
    if (existing.role !== 'admin') setUserRole(db, existing.id, 'admin')
    // First boot with the env seed and no password (google-linked account):
    // set the seed password so the human can actually get in. Once a password
    // exists it is never rotated by boot — the human owns it from then on.
    if (!existing.passwordHash) setUserPassword(db, existing.id, await hash(spec.password))
    return getUserById(db, existing.id)!
  }
  return createUser(db, { username: spec.username, email: spec.email, passwordHash: await hash(spec.password), provider: 'password', role: 'admin' })
}

// --- sessions --------------------------------------------------------------

export interface SessionInfo {
  id: string
  userId: string
  expiresAt: string
}

export function createSession(db: Db, userId: string, ttlMs: number, idg: Ids = ids): { token: string; expiresAt: string } {
  const token = idg.token(32)
  const now = idg.nowIso()
  const expiresAt = new Date(Date.now() + ttlMs).toISOString()
  db.prepare('INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    idg.id('ses'),
    userId,
    hashToken(token),
    now,
    expiresAt,
    now,
  )
  return { token, expiresAt }
}

export function findSessionUser(db: Db, token: string, idg: Ids = ids): User | null {
  const row = db
    .prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?')
    .get(hashToken(token)) as { user_id: string; expires_at: string } | undefined
  if (!row) return null
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    deleteSessionByToken(db, token)
    return null
  }
  const user = getUserById(db, row.user_id)
  if (!user || user.banned) return null
  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(idg.nowIso(), hashToken(token))
  return user
}

export function deleteSessionByToken(db: Db, token: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
}

export function revokeAllSessions(db: Db, userId: string): number {
  return db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId).changes
}

// --- password resets -------------------------------------------------------

export function createPasswordReset(db: Db, userId: string, ttlMs: number, idg: Ids = ids): { token: string; expiresAt: string } {
  const token = idg.token(32)
  const expiresAt = new Date(Date.now() + ttlMs).toISOString()
  db.prepare('INSERT INTO password_resets (id, user_id, token_hash, created_at, expires_at, used_at) VALUES (?, ?, ?, ?, ?, NULL)').run(
    idg.id('rst'),
    userId,
    hashToken(token),
    idg.nowIso(),
    expiresAt,
  )
  return { token, expiresAt }
}

/** Consumes a valid, unused, unexpired token — returns the owning user id. */
export function consumePasswordReset(db: Db, token: string, idg: Ids = ids): string | null {
  const row = db
    .prepare('SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?')
    .get(hashToken(token)) as { id: string; user_id: string; expires_at: string; used_at: string | null } | undefined
  if (!row || row.used_at !== null) return null
  if (new Date(row.expires_at).getTime() <= Date.now()) return null
  const claimed = db.prepare('UPDATE password_resets SET used_at = ? WHERE id = ? AND used_at IS NULL').run(idg.nowIso(), row.id)
  if (claimed.changes !== 1) return null // race: another request consumed it first
  return row.user_id
}

// --- player state (profile/progress/wallet/inventory) ---------------------

export interface PlayerState {
  displayName: string
  progress: object
  wallet: object
  inventory: object
  revision: number
  updatedAt: string
}

interface PlayerRow {
  display_name: string
  progress: string
  wallet: string
  inventory: string
  revision: number
  updated_at: string
}

function toPlayer(row: PlayerRow): PlayerState {
  let progress: object = {}
  let wallet: object = {}
  let inventory: object = {}
  try {
    progress = JSON.parse(row.progress)
  } catch {
    /* tolerate legacy rows */
  }
  try {
    wallet = JSON.parse(row.wallet)
  } catch {
    /* tolerate legacy rows */
  }
  try {
    inventory = JSON.parse(row.inventory)
  } catch {
    /* tolerate legacy rows */
  }
  return { displayName: row.display_name, progress, wallet, inventory, revision: row.revision, updatedAt: row.updated_at }
}

export function getPlayer(db: Db, userId: string): PlayerState | null {
  const row = db
    .prepare('SELECT display_name, progress, wallet, inventory, revision, updated_at FROM players WHERE user_id = ?')
    .get(userId) as PlayerRow | undefined
  return row ? toPlayer(row) : null
}

/** Optimistic write: fails with 'conflict' when expectedRevision is stale. */
export function updatePlayer(
  db: Db,
  userId: string,
  patch: Partial<Pick<PlayerState, 'displayName' | 'progress' | 'wallet' | 'inventory'>>,
  expectedRevision: number,
): { ok: true; player: PlayerState } | { ok: false; reason: 'conflict'; player: PlayerState } {
  const current = getPlayer(db, userId)
  if (!current) throw new Error('player row missing')
  if (current.revision !== expectedRevision) return { ok: false, reason: 'conflict', player: current }

  const next: PlayerRow = {
    display_name: patch.displayName ?? current.displayName,
    progress: JSON.stringify(patch.progress ?? current.progress),
    wallet: JSON.stringify(patch.wallet ?? current.wallet),
    inventory: JSON.stringify(patch.inventory ?? current.inventory),
    revision: current.revision + 1,
    updated_at: ids.nowIso(),
  }
  db.prepare(
    `UPDATE players SET display_name = ?, progress = ?, wallet = ?, inventory = ?, revision = ?, updated_at = ?
     WHERE user_id = ? AND revision = ?`,
  ).run(next.display_name, next.progress, next.wallet, next.inventory, next.revision, next.updated_at, userId, expectedRevision)
  return { ok: true, player: getPlayer(db, userId)! }
}

// --- game records -------------------------------------------------------------

export interface GameRecord {
  id: string
  userId: string
  status: GameStatus
  title: string
  payload: object
  createdAt: string
}

interface GameRow {
  id: string
  user_id: string
  status: GameStatus
  title: string
  payload: string
  created_at: string
}

function toGame(row: GameRow): GameRecord {
  let payload: object = {}
  try {
    payload = JSON.parse(row.payload)
  } catch {
    /* tolerate legacy rows */
  }
  return { id: row.id, userId: row.user_id, status: row.status, title: row.title, payload, createdAt: row.created_at }
}

export function createGame(db: Db, userId: string, status: GameStatus, title: string, payload: object, idg: Ids = ids): GameRecord {
  const id = idg.id('game')
  const createdAt = idg.nowIso()
  db.prepare('INSERT INTO games (id, user_id, status, title, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    id,
    userId,
    status,
    title,
    JSON.stringify(payload),
    createdAt,
  )
  return { id, userId, status, title, payload, createdAt }
}

export function listGames(db: Db, userId: string, limit: number): GameRecord[] {
  const rows = db.prepare('SELECT id, user_id, status, title, payload, created_at FROM games WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?').all(userId, limit) as GameRow[]
  return rows.map(toGame)
}

export function getGame(db: Db, id: string): GameRecord | null {
  const row = db.prepare('SELECT id, user_id, status, title, payload, created_at FROM games WHERE id = ?').get(id) as GameRow | undefined
  return row ? toGame(row) : null
}

export function deleteGame(db: Db, id: string): boolean {
  return db.prepare('DELETE FROM games WHERE id = ?').run(id).changes === 1
}

/** Admin view: games joined with their owner's username. */
export function listAllGames(db: Db, limit: number): (GameRecord & { username: string })[] {
  const rows = db
    .prepare('SELECT g.id, g.user_id, g.status, g.title, g.payload, g.created_at, u.username FROM games g JOIN users u ON u.id = g.user_id ORDER BY g.created_at DESC, g.rowid DESC LIMIT ?')
    .all(limit) as (GameRow & { username: string })[]
  return rows.map(row => ({ ...toGame(row), username: row.username }))
}

// --- course drafts ------------------------------------------------------------

export interface DraftRecord {
  id: string
  userId: string
  title: string
  course: object
  revision: number
  createdAt: string
  updatedAt: string
}

interface DraftRow {
  id: string
  user_id: string
  title: string
  course: string
  revision: number
  created_at: string
  updated_at: string
}

function toDraft(row: DraftRow, includeCourse = true): DraftRecord {
  let course: object = {}
  try {
    course = JSON.parse(row.course)
  } catch {
    /* tolerate legacy rows */
  }
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    course: includeCourse ? course : {},
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

const DRAFT_COLUMNS = 'id, user_id, title, course, revision, created_at, updated_at'

export function createDraft(db: Db, userId: string, title: string, course: object, idg: Ids = ids): DraftRecord {
  const id = idg.id('draft')
  const now = idg.nowIso()
  db.prepare('INSERT INTO drafts (id, user_id, title, course, revision, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)').run(
    id,
    userId,
    title,
    JSON.stringify(course),
    now,
    now,
  )
  return { id, userId, title, course, revision: 1, createdAt: now, updatedAt: now }
}

/** List drafts without their (potentially large) course payload. */
export function listDrafts(db: Db, userId: string): DraftRecord[] {
  const rows = db.prepare(`SELECT ${DRAFT_COLUMNS} FROM drafts WHERE user_id = ? ORDER BY updated_at DESC, rowid DESC`).all(userId) as DraftRow[]
  return rows.map(row => toDraft(row, false))
}

export function getDraft(db: Db, id: string): DraftRecord | null {
  const row = db.prepare(`SELECT ${DRAFT_COLUMNS} FROM drafts WHERE id = ?`).get(id) as DraftRow | undefined
  return row ? toDraft(row) : null
}

export function updateDraft(
  db: Db,
  id: string,
  patch: { title?: string; course?: object },
  expectedRevision: number,
): { ok: true; draft: DraftRecord } | { ok: false; reason: 'conflict' | 'missing'; draft: DraftRecord | null } {
  const current = getDraft(db, id)
  if (!current) return { ok: false, reason: 'missing', draft: null }
  if (current.revision !== expectedRevision) return { ok: false, reason: 'conflict', draft: current }
  const next = {
    title: patch.title ?? current.title,
    course: JSON.stringify(patch.course ?? current.course),
    revision: current.revision + 1,
    updated_at: ids.nowIso(),
  }
  db.prepare('UPDATE drafts SET title = ?, course = ?, revision = ?, updated_at = ? WHERE id = ? AND revision = ?').run(
    next.title,
    next.course,
    next.revision,
    next.updated_at,
    id,
    expectedRevision,
  )
  return { ok: true, draft: getDraft(db, id)! }
}

export function deleteDraft(db: Db, id: string): boolean {
  return db.prepare('DELETE FROM drafts WHERE id = ?').run(id).changes === 1
}

/** Admin view: draft metadata joined with owner usernames (no course bodies). */
export function listAllDrafts(db: Db, limit: number): (DraftRecord & { username: string })[] {
  const rows = db
    .prepare(
      'SELECT d.id, d.user_id, d.title, d.course, d.revision, d.created_at, d.updated_at, u.username FROM drafts d JOIN users u ON u.id = d.user_id ORDER BY d.updated_at DESC, d.rowid DESC LIMIT ?',
    )
    .all(limit) as (DraftRow & { username: string })[]
  return rows.map(row => ({ ...toDraft(row, false), username: row.username }))
}

// --- tokens ------------------------------------------------------------------

/** SHA-256 hex of a bearer/session/reset token — what actually gets stored. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}