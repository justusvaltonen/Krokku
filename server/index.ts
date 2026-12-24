/**
 * Server entrypoint.
 *
 *   pnpm server        (or pnpm server:dev for reload-on-change)
 *
 * Reads the repo-root .env when present (see server/.env.example), opens + migrates
 * the SQLite database, then serves the API on PORT. With no .env at all it
 * still boots with safe dev defaults: local DB, log-mode mailer, admin seed
 * only if ADMIN_EMAIL/ADMIN_PASSWORD are set.
 */
import { loadConfig } from './config'
import { openDb } from './db/index'
import { createMailer } from './auth/mailer'
import { buildApp } from './app'

async function main(): Promise<void> {
  // Node's built-in .env loader (Node ≥20.12); missing file is fine.
  const loadEnv = (process as NodeJS.Process & { loadEnvFile?: (path?: string) => void }).loadEnvFile
  if (loadEnv) {
    try {
      loadEnv.call(process, '.env')
    } catch {
      /* no .env → dev defaults */
    }
  }

  const config = loadConfig()
  const db = openDb(config.dbPath)
  const app = await buildApp({ db, config, mailer: createMailer(config), logger: { level: 'info' } })

  await app.listen({ port: config.port, host: config.host })
  app.log.info(
    `wembly server ready → http://${config.host}:${config.port} (db=${config.dbPath}, google=${config.google ? 'on' : 'off'}, mail=${config.mailMode}, admin=${config.admin ? 'seeded' : 'no seed'})`,
  )

  const shutdown = async (): Promise<void> => {
    await app.close()
    db.close()
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

main().catch(error => {
  console.error('server failed to start:', error)
  process.exit(1)
})