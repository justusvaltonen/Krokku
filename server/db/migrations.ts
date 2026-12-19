/**
 * Additive, deterministic database migrations.
 *
 * Rules (from the accounts TODO): migrations only ever add — never rewrite an
 * applied migration. Each entry runs inside its own transaction and is recorded
 * in schema_migrations, so a fresh DB and an upgraded DB converge on identical
 * shape. To change something already shipped, append a new migration.
 */

export interface Migration {
  version: number
  name: string
  sql: string
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'accounts_and_state',
    sql: `
      CREATE TABLE users (
        id             TEXT PRIMARY KEY,
        username       TEXT NOT NULL,
        username_lower TEXT NOT NULL UNIQUE,
        email          TEXT NOT NULL,
        email_lower    TEXT NOT NULL UNIQUE,
        password_hash  TEXT,
        provider       TEXT NOT NULL DEFAULT 'password' CHECK (provider IN ('password', 'google')),
        google_sub     TEXT,
        role           TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'admin')),
        banned         INTEGER NOT NULL DEFAULT 0,
        created_at     TEXT NOT NULL,
        updated_at     TEXT NOT NULL
      );
      CREATE UNIQUE INDEX users_google_sub_idx ON users (google_sub) WHERE google_sub IS NOT NULL;

      CREATE TABLE sessions (
        id           TEXT PRIMARY KEY,
        user_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        token_hash   TEXT NOT NULL UNIQUE,
        created_at   TEXT NOT NULL,
        expires_at   TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      );
      CREATE INDEX sessions_user_idx ON sessions (user_id);

      CREATE TABLE password_resets (
        id         TEXT PRIMARY KEY,
        user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used_at    TEXT
      );
      CREATE INDEX password_resets_user_idx ON password_resets (user_id);

      -- Owned player record: profile + progress + wallet + inventory with an
      -- optimistic-concurrency revision bumped on every accepted write.
      CREATE TABLE players (
        user_id     TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
        display_name TEXT NOT NULL,
        progress    TEXT NOT NULL DEFAULT '{}',
        wallet      TEXT NOT NULL DEFAULT '{}',
        inventory   TEXT NOT NULL DEFAULT '{}',
        revision    INTEGER NOT NULL DEFAULT 0,
        updated_at  TEXT NOT NULL
      );

      -- Owned game records: server-generated id, owner from the session.
      CREATE TABLE games (
        id         TEXT PRIMARY KEY,
        user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        status     TEXT NOT NULL CHECK (status IN ('completed', 'abandoned', 'interrupted')),
        title      TEXT NOT NULL DEFAULT '',
        payload    TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
      CREATE INDEX games_user_idx ON games (user_id, created_at);

      -- Owned course drafts from the level editor.
      CREATE TABLE drafts (
        id         TEXT PRIMARY KEY,
        user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        title      TEXT NOT NULL,
        course     TEXT NOT NULL,
        revision   INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX drafts_user_idx ON drafts (user_id, updated_at);
    `,
  },
]