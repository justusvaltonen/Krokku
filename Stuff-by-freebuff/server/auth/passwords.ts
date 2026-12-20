/**
 * Password + identity validation.
 *
 * Pitfalls we explicitly avoid (NIST SP 800-63B style):
 *  - length over composition rules: one minimum (10) and one hard max (200, so
 *    a giant body can't turn scrypt into a DoS), no forced mix of classes/symbols
 *    that pushes people to "Password1!";
 *  - blocklist of the passwords that actually get cracked first;
 *  - a password can't be the account's own username/email;
 *  - hashing is async scrypt with a per-password random salt and a
 *    constant-time compare, so login never leaks timing about which half was
 *    wrong and a breach dump stays expensive to crack.
 */
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32, saltBytes: 16 } as const

export const PASSWORD_MIN = 10
export const PASSWORD_MAX = 200
export const USERNAME_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9_.-]{1,30}[A-Za-z0-9])?$/
export const USERNAME_MIN = 3
export const USERNAME_MAX = 32
export const DISPLAY_NAME_MAX = 40
export const EMAIL_MAX = 254

function derive(password: string, salt: Buffer, opts: { N: number; r: number; p: number; keylen: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // maxmem must comfortably exceed 128·N·r or scrypt refuses the parameters.
    const maxmem = 192 * opts.N * opts.r
    scrypt(password, salt, opts.keylen, { N: opts.N, r: opts.r, p: opts.p, maxmem }, (err, key) => {
      if (err) reject(err)
      else resolve(key)
    })
  })
}

/** Hash a password into `scrypt$N$r$p$salt$hash` (self-describing, upgradable). */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SCRYPT.saltBytes)
  const key = await derive(password, salt, SCRYPT)
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${key.toString('base64url')}`
}

/** Constant-work verification: malformed stored hashes simply fail closed. */
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) {
    // Still do a hash so "no such user" and "wrong password" cost the same.
    await derive(password, Buffer.alloc(SCRYPT.saltBytes, 7), SCRYPT)
    return false
  }
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const [, nRaw, rRaw, pRaw, saltB64, hashB64] = parts
  const N = Number(nRaw)
  const r = Number(rRaw)
  const p = Number(pRaw)
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false
  let expected: Buffer
  try {
    expected = Buffer.from(hashB64, 'base64url')
  } catch {
    return false
  }
  if (expected.length === 0) return false
  let actual: Buffer
  try {
    actual = await derive(password, Buffer.from(saltB64, 'base64url'), { N, r, p, keylen: expected.length })
  } catch {
    return false
  }
  return timingSafeEqual(expected, actual)
}

/** The passwords breached databases start with — exact match, minus case. */
const COMMON_PASSWORDS = new Set([
  'password',
  'password1',
  'password123',
  'passw0rd',
  '12345678',
  '123456789',
  '1234567890',
  'qwertyuiop',
  'qwerty123',
  'iloveyou',
  'admin123',
  'administrator',
  'letmein',
  'welcome1',
  'monkey123',
  'abc123456',
  'football1',
  'baseball1',
  'sunshine1',
  'princess1',
  'dragon123',
  'trustno1',
  'starwars1',
  'whatever1',
  'superman1',
  'summer2025',
  'winter2025',
  'chocolate1',
])

export interface FieldProblem {
  field: 'password' | 'username' | 'email' | 'displayName'
  message: string
}

/** Validate a new password against the account's own identifiers. */
export function validatePassword(
  password: unknown,
  identifiers: { username?: string; email?: string } = {},
): FieldProblem | null {
  if (typeof password !== 'string') return { field: 'password', message: `Password must be at least ${PASSWORD_MIN} characters.` }
  if (password.length < PASSWORD_MIN) return { field: 'password', message: `Password must be at least ${PASSWORD_MIN} characters.` }
  if (password.length > PASSWORD_MAX) return { field: 'password', message: `Password must be at most ${PASSWORD_MAX} characters.` }
  const lowered = password.toLowerCase()
  const comparable = new Set([identifiers.username?.toLowerCase(), identifiers.email?.split('@')[0]?.toLowerCase(), 'wembly'])
  if (COMMON_PASSWORDS.has(lowered)) return { field: 'password', message: 'That password appears on common-password lists. Pick another.' }
  for (const value of comparable) {
    if (value && value.length >= 3 && lowered.includes(value)) {
      return { field: 'password', message: 'Password must not contain your username or email.' }
    }
  }
  return null
}

export function validateUsername(username: unknown): FieldProblem | null {
  if (typeof username !== 'string' || username.length < USERNAME_MIN) {
    return { field: 'username', message: `Username must be at least ${USERNAME_MIN} characters.` }
  }
  if (username.length > USERNAME_MAX) return { field: 'username', message: `Username must be at most ${USERNAME_MAX} characters.` }
  if (!USERNAME_PATTERN.test(username)) {
    return { field: 'username', message: 'Username may use letters, digits, dot, dash and underscore (3–32, starts/ends alphanumeric).' }
  }
  return null
}

/** Deliberately permissive-but-sane email check (no over-clever RFC 5322). */
export function validateEmail(email: unknown): FieldProblem | null {
  if (typeof email !== 'string' || email.length > EMAIL_MAX) return { field: 'email', message: 'Email address looks invalid.' }
  if (!/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email)) return { field: 'email', message: 'Email address looks invalid.' }
  return null
}

export function validateDisplayName(name: unknown): FieldProblem | null {
  if (typeof name !== 'string') return { field: 'displayName', message: 'Display name must be text.' }
  const trimmed = name.trim()
  if (trimmed.length < 2 || trimmed.length > DISPLAY_NAME_MAX) {
    return { field: 'displayName', message: `Display name must be 2–${DISPLAY_NAME_MAX} characters.` }
  }
  // Control characters would break the HUD nameplate.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f<>]/.test(trimmed)) return { field: 'displayName', message: 'Display name contains characters that are not allowed.' }
  return null
}