/**
 * Typed client for the Wembly server API.
 *
 * All calls are same-origin (Vite dev proxy / production origin), so the
 * session cookie rides along without CORS. Failures normalize into ApiError so
 * the UI can distinguish "server unreachable → play offline" from "server said
 * no" — signed-out local play must keep working per the accounts TODO.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** Parsed error body when the server sent one (e.g. conflict state). */
    readonly payload?: Record<string, unknown>,
  ) {
    super(message)
    this.name = 'ApiError'
  }

  /** Network-level failure: the server is not reachable (offline expected). */
  get offline(): boolean {
    return this.status === 0
  }
}

export interface PublicUser {
  id: string
  username: string
  email: string
  provider: 'password' | 'google'
  role: 'player' | 'admin'
  createdAt: string
}

export interface PlayerState {
  displayName: string
  progress: Record<string, unknown>
  wallet: Record<string, unknown>
  inventory: Record<string, unknown>
  revision: number
  updatedAt: string
}

export interface GameRecord {
  id: string
  userId: string
  status: 'completed' | 'abandoned' | 'interrupted'
  title: string
  payload: Record<string, unknown>
  createdAt: string
}

export interface DraftRecord {
  id: string
  userId: string
  title: string
  course?: Record<string, unknown>
  revision: number
  createdAt: string
  updatedAt: string
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'offline', 'Server unreachable — playing locally.')
  }
  let payload: unknown = null
  try {
    payload = await response.json()
  } catch {
    /* empty body */
  }
  const record = (payload ?? {}) as { error?: string; message?: string }
  if (!response.ok) {
    throw new ApiError(
      response.status,
      record.error ?? 'error',
      record.message ?? `Request failed (${response.status}).`,
      (payload ?? undefined) as Record<string, unknown> | undefined,
    )
  }
  return payload as T
}

export const api = {
  session: () => request<{ user: PublicUser | null }>('GET', '/api/session'),
  login: (identifier: string, password: string) => request<{ user: PublicUser }>('POST', '/api/auth/login', { identifier, password }),
  register: (username: string, email: string, password: string) =>
    request<{ user: PublicUser }>('POST', '/api/auth/register', { username, email, password }),
  logout: () => request<{ ok: true }>('POST', '/api/auth/logout'),
  forgot: (email: string) => request<{ ok: true; message: string }>('POST', '/api/auth/forgot', { email }),
  reset: (token: string, password: string) => request<{ ok: true; message: string }>('POST', '/api/auth/reset', { token, password }),
  googleEnabled: () => request<{ enabled: boolean }>('GET', '/api/auth/google/enabled'),
  health: () => request<{ status: string; migrations: number }>('GET', '/api/health'),

  player: () => request<{ player: PlayerState }>('GET', '/api/player'),
  putPlayer: (patch: Partial<Pick<PlayerState, 'displayName' | 'progress' | 'wallet' | 'inventory'>> & { expectedRevision: number }) =>
    request<PlayerState>('PUT', '/api/player', patch),

  games: (limit = 10) => request<{ games: GameRecord[] }>('GET', `/api/games?limit=${limit}`),
  createGame: (status: GameRecord['status'], title: string, payload: Record<string, unknown>) =>
    request<{ game: GameRecord }>('POST', '/api/games', { status, title, payload }),

  drafts: () => request<{ drafts: DraftRecord[] }>('GET', '/api/drafts'),
  draft: (id: string) => request<{ draft: DraftRecord }>('GET', `/api/drafts/${id}`),
  createDraft: (title: string, course: Record<string, unknown>) => request<{ draft: DraftRecord }>('POST', '/api/drafts', { title, course }),
  updateDraft: (id: string, course: Record<string, unknown>, expectedRevision: number) =>
    request<DraftRecord>('PUT', `/api/drafts/${id}`, { course, expectedRevision }),
  deleteDraft: (id: string) => request<{ ok: true }>('DELETE', `/api/drafts/${id}`),

  adminUsers: () => request<{ users: Array<PublicUser & { banned: boolean }> }>('GET', '/api/admin/users'),
  adminSetRole: (id: string, role: 'player' | 'admin') => request<{ user: PublicUser & { banned: boolean } }>('POST', `/api/admin/users/${id}/role`, { role }),
  adminSetBan: (id: string, banned: boolean) => request<{ user: PublicUser & { banned: boolean } }>('POST', `/api/admin/users/${id}/ban`, { banned }),
}

/** PUT that turns a 409 into a typed conflict carrying the fresh server state. */
export async function putPlayerResolving(
  patch: Partial<Pick<PlayerState, 'displayName' | 'progress' | 'wallet' | 'inventory'>> & { expectedRevision: number },
): Promise<{ ok: true; player: PlayerState } | { ok: false; player: PlayerState }> {
  try {
    const player = await api.putPlayer(patch)
    return { ok: true, player }
  } catch (error) {
    // The server answers a stale revision with 409 + its current record —
    // re-base on that instead of treating it as an opaque failure.
    if (error instanceof ApiError && error.code === 'revision_conflict') {
      const server = error.payload?.player as PlayerState | undefined
      if (server) return { ok: false, player: server }
    }
    throw error
  }
}