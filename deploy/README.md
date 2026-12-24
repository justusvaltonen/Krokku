# Wembly accounts deployment

Run one Node 24 process and Caddy on the same host. GitHub Pages remains the
static, offline-capable build; use the HTTPS origin below for accounts.

1. Point a DNS name at the host and allow incoming TCP 80/443. Keep port 8787
   private. Install Node 24, pnpm 10.18.0, and Caddy. Install the full locked
   dependency set (`tsx` starts the API), then build from the repository root:

   ```sh
   pnpm install --frozen-lockfile
   WEMBLY_BASE=/ pnpm build
   ```

2. Run the API as an unprivileged user from the repository root, with these
   environment variables (replace the hostname and database path). The data
   directory must be writable by that user and on a persistent disk. Run only
   one API instance against this SQLite database.

   ```sh
   export APP_ORIGIN=https://wembly.example.com
   export PORT=8787 HOST=127.0.0.1 TRUST_LOOPBACK_PROXY=1
   export NODE_ENV=production DB_PATH=/var/lib/wembly/wembly.db MAIL_MODE=log
   pnpm server
   ```

   Keep `ADMIN_*` and `GOOGLE_*` unset for the first rollout. Password reset
   stays disabled until `MAIL_MODE=smtp` and a relay are configured. Never put
   production secrets in the repo.

3. Set the same `APP_ORIGIN` and `PORT` in Caddy's environment, plus an absolute
   `WEMBLY_DIST` pointing to the release's `dist/` directory, readable by Caddy.
   Use `caddy validate --config deploy/Caddyfile`, then
   `caddy run --config deploy/Caddyfile` under the service supervisor.
   Configure both services to restart on failure and boot. Keep Caddy's data
   directory persistent for TLS certificates. Only enable the loopback proxy
   trust flag when the API is reached through Caddy on the same trusted host.

4. Check `node scripts/health.mjs https://wembly.example.com`. Register a test
   player, take a shot and wait for sync, then sign in from a second browser and
   confirm the saved progress. Restart the API and repeat using the same DB.

Before upgrading, keep the previous release and take a consistent SQLite
backup (stop the API, or use SQLite's backup command; do not copy a live DB
file without its WAL). If rollback is needed, stop the API, preserve the current
database separately, and restore the pre-upgrade backup if a migration was
applied. Restart the previous API and point Caddy back to its `dist/`, then
rerun health and sign-in checks.
