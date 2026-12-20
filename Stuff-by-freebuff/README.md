# Stuff-by-freebuff — the Freebuff (local) version of Wembly

This folder is a snapshot of the Freebuff version of the croquette project,
copied from branch `freebuff-game` (commit `8ac7e5f`). It sits inside the repo
so it can live beside the Manus code without touching the root build.

- The same code is available as a full branch: `freebuff-game`.
- How the two versions compare, and what each side can reuse from the other:
  see [`../docs/VERSION-COMPARE.md`](../docs/VERSION-COMPARE.md).

## What is inside

- `src/` — playable croquet game (`src/game/`), in-game level editor
  (`src/editor/`), account client (`src/account.ts`, `src/net/api.ts`).
- `server/` — Fastify + SQLite accounts server (register, login, reset, admin,
  drafts, progress sync). Local only; not deployed.
- `tests/` — 263 unit tests (game rules, editor, hitting styles, trees,
  wrestling, server).
- `verify-*.mjs`, `run-smokes.mjs`, `smoke.mjs` — Playwright browser smokes.
- `wembly-course.json`, `wrestling-course.json` — course fixtures.
- `BACKLOG.md` — progress log. `SMOKES.md` — how to run the browser smokes.
- `scripts/`, `public/`, `game-sharing.json`, `template.json`,
  `.manus-starter-init.json` — kept from the Manus tree for later reuse
  (Manus tuning, sharing build, fonts). Not wired into this build.

## How to run it (from inside this folder)

```bash
npm install
npm run dev        # game at http://localhost:5173, editor at /?mode=editor
npm run typecheck  # client + server
npm run test       # 263 unit tests
npm run build
npm run verify     # typecheck + tests + build + all 9 browser smokes
```

Checks run when this snapshot was committed: typecheck 0, server typecheck 0,
263/263 tests passed, production build OK. The 9 browser smokes were not run
on the snapshot; they passed earlier on `freebuff-game`.
