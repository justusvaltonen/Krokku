import type { Role } from './repos'

export type { GameStatus, Role, User } from './repos'

/** The public shape of a user (never leaks password hashes). */
export interface PublicUser {
  id: string
  username: string
  email: string
  provider: 'password' | 'google'
  role: Role
  createdAt: string
}

/** One rate-limiter outcome. */
export interface RateResult {
  allowed: boolean
  remaining: number
  retryAfterSeconds: number
}