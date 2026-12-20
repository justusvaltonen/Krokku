# Decisions — Wembly croquette project

Updated 2026-12-20.

## Decided

- **Base branch: `officialbranch`.** It is the default branch on GitHub. All new work goes here.
- **The playable game lives at the repo root on `officialbranch`.** It was copied from
  `freebuff-game` (commit `8b8f19b`). It has the game (`src/game/`), the editor
  (`src/editor/`), the accounts server (`server/`), the unit tests and the browser smokes.
- **The Manus course editor is no longer at the root.** Its code is still in git history
  (commit `6554938` and earlier). The standalone recovery build stays in `recovery/` in its
  own folder and does not touch the root build.
- **`freebuff-game` stays for now.** It holds the same game. Keep `shared/` byte-identical on
  `officialbranch` and `freebuff-game`. Check it with `pnpm check-shared`.
  The old `shared-course-schema` and `main` branches are deleted.
- **Course file format:** one schema in `shared/course/` (version 2; 10 shared object types
  plus the Freebuff extension `slope-zone`). Both versions validate with
  `shared/course/validate.ts`.
- **`Stuff-by-freebuff/` is removed.** It was an old snapshot from commit `8ac7e5f` (before
  the shared schema wiring). It is still in git history; use the root files.
- **Dependency security fixes:** Vite is 8.4.4 in the root and in `recovery/`.
  pnpm overrides pin `fast-uri` 3.1.9 / 4.2.4 and `semver` 7.8.6 so Fastify pulls patched
  versions. `pnpm audit` finds no known vulnerabilities in the root;
  the audit in `recovery/` finds none.
- **Build and publish path: root `pnpm build`.** `pnpm build` runs `tsc` and `vite build`
  into `dist/`. CI, `pnpm preview` and the browser smokes use that output. Do not use the
  old Manus sharing build (`scripts/manus-game-sharing/build.mjs`); it is not wired to a
  script and stays only as history for now.
- **Manus work is paused.** Do not send Manus tasks or trust its changes until the user says
  Manus is ready again.

## Open (no decision yet)

1. **Wrestling model:** the game uses rounds (3 rounds, disqualification per round). The
   Manus rules use a 42-second timer. Choose one.
2. **Editor:** keep the Freebuff editor (`src/editor/`), or port ideas from `recovery/` and
   the old Manus editor. `recovery/` stays standalone until this is decided.
3. **Release branch and deploy:** no release branch and no deploy target yet. The accounts
   server is local only.
4. **Port from Manus later:** fonts and i18n, sound, touch and gamepad input, menu screens,
   `character-rules.ts` (Ukko grass ability, currency, frustration, boosters) and the tuning
   panel.
5. **Clean-up:** remove `freebuff-game` when the root is stable. `Stuff-by-freebuff/` is
already removed.

## How to check

- `pnpm check-shared` — `shared/` is identical on `officialbranch` and `freebuff-game`.
- `pnpm typecheck`, `pnpm test`, `pnpm build` — root game checks.
- `recovery/`: `npm ci`, `npm run typecheck`, `npm run build -- candidate.html`,
  `npm run smoke -- candidate.html`.
- `pnpm audit` (root) — no known vulnerabilities.
