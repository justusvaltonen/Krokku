/**
 * SQLite handle + migration runner.
 *
 * openDb() is the single door to the database: it applies every pending
 * migration in order (each in its own transaction) so callers always get the
 * latest schema, whether the file is brand new or long-lived.
 */
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import Database from 'better-sqlite3'
import { MIGRATIONS } from './migrations'

export type Db = Database.Database

/** Apply pending migrations; returns the number applied. */
export function runMigrations(db: Db): number {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    INTEGER PRIMARY KEY,
      name       TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `)
  const applied = new Set(
    db
      .prepare('SELECT version FROM schema_migrations')
      .all()
      .map(row => (row as { version: number }).version),
  )

  let count = 0
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue
    const record = db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
    db.transaction(() => {
      db.exec(migration.sql)
      record.run(migration.version, migration.name, new Date().toISOString())
    })()
    count += 1
  }
  return count
}

/** Open (creating if needed) the database at `path` and migrate it. */
export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new Database(path)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  return db
}

/** Number of applied migrations (used by the health endpoint). */
export function migrationCount(db: Db): number {
  const row = db.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get() as { n: number }
  return row.n
}