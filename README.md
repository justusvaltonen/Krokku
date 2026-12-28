# Wembly — Wobbly Backyard Croquet

Wembly is a 3D croquet game in the browser. Aim the mallet, set the handle height,
charge a shot and get the ball through the gates in order. The course has high grass,
chairs, sacred bicycles and a wrestling event at the Big Tree. The game also has a
level editor and an optional local accounts server.

`officialbranch` is the base branch. It holds the game at the repo root.

Live build (static game only, no accounts server): https://justusvaltonen.github.io/Krokku/ —
the editor is at https://justusvaltonen.github.io/Krokku/?mode=editor and the wrestling
spectacle page is at https://justusvaltonen.github.io/Krokku/wrestling-spectacle.html.
The `Deploy Pages` GitHub Actions workflow rebuilds and publishes `dist/` on every push
to `officialbranch`. Local builds keep the root asset base; the workflow sets
`WEMBLY_BASE=/Krokku/`. The sign-in and sync calls return 404 on the public site; the
game runs offline without the accounts server.

## Start

Use Node.js 22.12 or newer and pnpm 10 (`corepack enable` gives you the pinned
pnpm 10.18.0).

```bash
pnpm install
pnpm dev                 # http://localhost:5173  (play mode)
```

Open `http://localhost:5173/?mode=editor` for the level editor. The editor button in
the game opens the editor too. Drafts stay in `sessionStorage`, so Test Play uses the
draft you just edited.

Open `http://localhost:5173/wrestling-spectacle.html` (or `/wrestling-spectacle.html`
after `pnpm preview`) to compare five animated Ukko vs Garden Hippy wrestling
versions. Keys `1` to `5` switch versions; `Space` pauses and `R` restarts.

## Controls (play mode)

On touch screens, tap ←/→ to aim and ↓/↑ for handle height. Hold **Hold to strike** to charge, then lift your finger to swing. On Android or iPhone, open the page and use the browser menu's **Add to home screen** for a full-screen Wembly icon (web app manifest in `public/manifest.webmanifest`). The built site registers a service worker (`dist/sw.js`, generated from `src/pwa/swPlan.ts`) that caches the app files, so the installed icon opens offline and Chrome offers **Install app**.

- `←` `→` or `A` `D` aim; `↑` `↓` or `W` `S` handle height (hold Shift for fine steps)
- `Space` hold to wind the mallet, release to swing
- `H` cycle hitting style; `V` elevation vectors on/off
- `T` tamper the grass (more power and more spread); `G` grass; `Z` wobble
- `L` optional Luckshot; `Y` accept, `N` decline
- `U` undo the last shot; `B` replay the last shot
- `Q` `E` rotate camera; `=` `-` zoom; `,` `.` strafe; `C` reset camera
- Right mouse drag orbit; Shift + right mouse drag pan; wheel zoom

## Scripts

```bash
pnpm dev             # Vite dev server with the API proxy
pnpm build           # tsc + vite build to dist/
pnpm preview         # serve dist/ on 127.0.0.1 with a free port (WEMBLY_PORT to force one)
pnpm typecheck       # client and server TypeScript
pnpm test            # 284 unit tests (Vitest)
pnpm smokes          # 9 Playwright browser smokes against dist/
pnpm verify          # typecheck -> tests -> build -> all smokes
pnpm check-shared    # shared/ is identical on officialbranch and freebuff-game
pnpm server          # local accounts API (Fastify + SQLite)
```

The browser smokes need Chromium once: `pnpm exec playwright install chromium`.
See [SMOKES.md](SMOKES.md) for the smoke list, ports and how to run one smoke.
The preview server must use `127.0.0.1`; do not expose a dev server to a network.

## Layout

| Path | Role |
| --- | --- |
| `src/game/` | Game loop, aim and shot launch, physics and collision, gates, trees, clubs, chairs, wrestling, hitting styles, rendering |
| `src/editor/` | Level editor: model, panel, forces, route check, jump clearance overlay |
| `src/engine/` | Loop and camera helpers |
| `src/net/`, `src/account.ts`, `src/ui.ts` | Account panel, sync calls and the game HUD |
| `server/` | Local accounts API: register, login, reset, admin, drafts, progress and game records |
| `shared/` | Shared course schema (`shared/course/`) and [DECISIONS.md](shared/DECISIONS.md) |
| `tests/` | Vitest unit tests for game rules, editor logic, schema and server |
| `verify-*.mjs`, `run-smokes.mjs` | Playwright browser smokes |
| `wrestling-spectacle.html`, `src/wrestling-spectacle/` | Five animated wrestling versions for evaluation |
| `recovery/` | Standalone Wembly Recovery editor build; see [recovery/README.md](recovery/README.md) |
| `docs/` | Architecture diagram and [VERSION-COMPARE.md](docs/VERSION-COMPARE.md) (history of the Manus and Freebuff codebases) |

## Accounts server

The accounts server is local by default. Copy `server/.env.example` to `.env` at the repository root and
fill in the values. In development, reset links go to the server log (`MAIL_MODE=log`).
Set `MAIL_MODE=smtp` with `MAIL_HOST`/`MAIL_PORT`/`MAIL_FROM` (and `MAIL_USER`/`MAIL_PASS`
when the relay needs a login) to send reset mail for real. `HOST` sets the listen
address (default `127.0.0.1`). Google sign-in is optional and stays off until both
Google keys are set. The game still works offline when the server is absent.

After a deploy, check the server with `pnpm health <origin>` (or
`node scripts/health.mjs <origin> --retries 10 --delay 3`). It calls `GET /api/health`
and exits 0 only when the server answers ok. For same-origin HTTPS hosting, see the
[accounts deployment runbook](deploy/README.md).

## Checks before you commit

- `pnpm typecheck`, `pnpm test`, `pnpm build`
- `pnpm audit` must report no known vulnerabilities
- `pnpm check-shared` when you change `shared/`
- For `recovery/`, run its own checks from that folder: `npm ci`, `npm run typecheck`,
  `npm run build -- candidate.html`

## Credits

Libraries: three.js (MIT), Rapier (Apache-2.0), Fastify (MIT), better-sqlite3 (MIT).
The old starter fonts and i18n files are kept in history and in the Manus comparison
notes.
