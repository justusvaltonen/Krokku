import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

import { MIGRATIONS } from '../../server/db/migrations'
import { openDb, runMigrations } from '../../server/db/index'
import { makeTestApp } from './helpers'

const dirs: string[] = []

function tempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wembly-mig-'))
  dirs.push(dir)
  return join(dir, 'wembly.db')
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

describe('schema migrations', () => {
  it('migration list is strictly ordered, unique, and starts at 1', () => {
    const versions = MIGRATIONS.map(m => m.version)
    expect(versions[0]).toBe(1)
    expect(new Set(versions).size).toBe(versions.length)
    expect([...versions]).toEqual([...versions].sort((a, b) => a - b))
  })

  it('applies once to a fresh file, then never again (deterministic + additive)', () => {
    const path = tempDbPath()

    const first = openDb(path)
    const appliedOnCreate = runMigrations(first) // already migrated by openDb → nothing left
    expect(appliedOnCreate).toBe(0)
    const firstCount = (first.prepare('SELECT COUNT(*) n FROM schema_migrations').get() as { n: number }).n
    expect(firstCount).toBe(MIGRATIONS.length)
    first.close()

    const second = openDb(path)
    const secondCount = (second.prepare('SELECT COUNT(*) n FROM schema_migrations').get() as { n: number }).n
    expect(secondCount).toBe(firstCount) // reopening changed nothing
    second.close()
  })

  it('creates the full accounts/state surface', () => {
    const db = openDb(':memory:')
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map(t => t.name)
    for (const table of ['users', 'sessions', 'password_resets', 'players', 'games', 'drafts', 'schema_migrations']) {
      expect(tables, table).toContain(table)
    }
    // Unique constraints that back the case-insensitive lookups.
    const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[]).map(i => i.name)
    expect(indexes).toContain('users_google_sub_idx')
    const userIndexes = (db.prepare('PRAGMA index_list(users)').all() as { name: string; unique: number }[])
    expect(userIndexes.filter(i => i.unique === 1).length).toBeGreaterThanOrEqual(2) // username_lower + email_lower
    db.close()
  })

  it('an in-memory app boots with the full migration set (health reports it)', async () => {
    const ctx = await makeTestApp()
    try {
      const health = ctx.app.inject({ method: 'GET', url: '/api/health' })
      // Wait: /api/health must never need auth.
      const response = await health
      expect(response.statusCode).toBe(200)
      expect((response.json() as { migrations: number }).migrations).toBeGreaterThanOrEqual(1)
    } finally {
      await ctx.app.close()
    }
  })
})