# Version comparison — Freebuff (local) version vs Manus version

Compiled 2026-12-19 after the conflict between the two codebases. Updated 2026-12-20.
This file is for both sides to read. It lists what each version is, and what each
side has that the other can use. The comparison below records the two codebases as
they were on 2026-12-19.

## Branch and commit facts (GitHub `justusvaltonen/Krokku`)

| Ref | Contents |
|---|---|
| `officialbranch` (default) | Base branch. The playable Freebuff game, editor, accounts server, tests and smokes are at the root. `shared/`, `recovery/`, `docs/` and `Stuff-by-freebuff/` also live here. |
| `freebuff-game` | Holds the same game for now. `shared/` must stay byte-identical with `officialbranch`. |

History: `df134aa` Initial commit → `cf07867` Import Manus Wembly checkpoint c43ad91
→ `d052c13` Fix Windows pnpm build wrapper → `34a6a6f` Merge PR #1. After that, the
Freebuff game was copied to the root of `officialbranch` (commit `1daeb46`); the old
Manus course editor at the root is replaced but stays in git history (commit `6554938`
and earlier). The old `main` and `shared-course-schema` branches are deleted.

The Freebuff work started in `D:\Krokku` (a plain folder, no git). It is now in the
repo on `officialbranch`. See `shared/DECISIONS.md` for current decisions and open items.

## The two versions are different products

- **Manus version** (it was on `officialbranch` on 2026-12-19, now in git history): a **course editor** for Wembly.
  `src/main.ts` boots only `WemblyEditor`; the page title is
  "Wembly Field Forces · Course Editor". "Test play" only shows "true forces"
  and a test ball. It does not play a round. The old Sky Cores starter files
  (`game.ts`, `world.ts`, `rules.ts`, `ui.ts`, `engine/`) are still in the tree
  but `main.ts` does not use them.
- **Freebuff version** (`D:\Krokku`): a **playable croquet game** plus an editor,
  an accounts server, unit tests and browser smokes. `src/main.ts` starts the
  game (`?mode=play`) or the editor (`?mode=editor`).

Both sides implement the same design papers. They do not share code. A
file-by-file merge will not work well; port single pieces instead.

## What Manus has that the Freebuff version can use

| Piece (Manus path) | What it gives us | Freebuff side today |
|---|---|---|
| `src/game/character-rules.ts` | Ukko ability by grass height and playable grass, RNG outcome, currency gain, wrestling state machine (42 s event, 70 % wait vote of non-wrestlers), frustration and boosters ("PSYKOOSIT TULILLE") | wrestling exists in the live game, but not Ukko's grass ability, currency, frustration, boosters |
| `scripts/manus-tuning/` + `src/game/tuning.ts` | Manus parameter panel (LIVE / NEXT_ACTION / NEXT_RUN) and the "unranked" guard | none |
| `scripts/manus-game-sharing/build.mjs` + `metadata.mjs`, `game-sharing.json`, `scripts/check-size.mjs` | Manus share/publish build, OG image, bundle-size budget | `build` is plain `tsc + vite build`; no Manus share step |
| `public/fonts/` (ManusCC0 + Chinese), `src/engine/i18n.ts`, `src/i18n/en.json`, `zh-CN.json` | English / Chinese text, fonts, i18n test | no i18n, no fonts |
| `src/engine/input.ts`, `src/ui/touch.ts`, `src/engine/audio.ts`, `src/ui/ui.ts` | Gamepad and touch controls, synthesized sound effects, title / pause / settings / results screens, localStorage leaderboard | keyboard + mouse only, no sound, no settings |
| `src/game/course.ts`, `course-scene.ts`, `editor.ts` | Pure rule functions for trees, chairs, Nap-Man and route checks; editor with palette drag-drop, numeric inspector, lock, seed control, grass slider, noisy-vs-true forces toggle, camera-follow | these rules live inside the live game (`collide.ts`, `wrestling.ts`, `club.ts`, `hittingStyles.ts`, `editor/`), not in one shared rules file |

## What the Freebuff version has that Manus can use

| Piece (Freebuff path) | What it gives the project | Manus side today |
|---|---|---|
| `src/game/game.ts` + `aim.ts`, `shotLaunch.ts`, `render.ts`, `world.ts`, `collide.ts` | A real playable game: aim, charge, swing, striker, ball physics 60 Hz loop, gates in order, next-gate marker, movable camera, grass tamper, elevation vectors | editor preview only |
| Live trees and jump clearance | `fallen-tree-with-jump` clears only at 1.6 m; big/small tree solids act in the game | pure functions only, not in play |
| Chairs, sacred bicycle, clubs, roster (`collide.ts`, `club.ts`) | chair moves once, bicycle never moves, roster (Generic, REST-API, CrazyJew666, Ukko, Garden Hippy) with club colours and nameplate | names only in `character-rules.ts` |
| Live wrestling at the Big Tree (`wrestling.ts`) | both variants, DQ for the current round, 3/3 wait vote blocks play, event end, banner | pure rules with a different model (42 s timer vs rounds) |
| `hittingStyles.ts` | five styles with illustrated SVG poses, HUD card, `H` cycle, per-style swing animation and deterministic physics | 18-line style table + `simulateStyleShot` |
| Editor `src/editor/` | 3D gizmos (ring / knob rotate + scale), grid snap, valley terrain brush, gate reorder, route validation, jump overlay, Test Play boots the real player mode, JSON save/load/export, REVERT | solid DOM editor, but no real Test Play |
| `server/` + `src/account.ts` + `src/net/api.ts` | Fastify + SQLite accounts: register, login, forgot/reset, admin, ban, drafts, progress sync, game records | none (localStorage only) |
| `objectTypes.ts`, `wembly-course.json`, `wrestling-course.json` | one registry for all object types (Freebuff adds `slope-zone`) and test fixture courses | types hard-coded in `course.ts` |
| Tests and smokes | 284 unit tests, 9 Playwright smokes (`verify-*.mjs`), `run-smokes.mjs`, `npm run verify`, `SMOKES.md`, `BACKLOG.md` | 8 starter-era tests + `tests/preview.test.mjs` |

## Course files are compatible

Both sides use the same course format:

- `version: 2`, `name: "Wembly"`, bounds 120 × 80
- normalized 0..1 positions, fixed valley (0.5, 0.53, 0.68, 0.78)
- the same 10 object types with the same property names

So `wembly-course.json` from the Freebuff side should load into the Manus
editor. A JSON exported from the Manus editor should load into the Freebuff
game. (The Freebuff side adds one extra type, `slope-zone`.)

## Suggested merge plan

Status 2026-12-20: this plan was followed for the base. The Freebuff game is at the
root of `officialbranch`. The Manus port list is still open; see `shared/DECISIONS.md`.

Use the Freebuff version as the base (it has the playable game, editor, server
and smokes). Copy in from Manus only what it lacks:

1. Manus build and tuning harness (`scripts/manus-tuning/`, `tuning.ts`,
   `scripts/manus-game-sharing/`, `scripts/check-size.mjs`) so "Publish with
   Manus" still works. The earlier build conflict was in this area — do it
   first and run `build`.
2. Fonts, `i18n`, audio, touch/gamepad input and the menu screens.
3. `character-rules.ts` rules, after choosing one wrestling model (Freebuff's
   round-based one or Manus's 42-second timer).
4. Editor ideas: elevation seed control, noisy-vs-true forces preview,
   camera-follow toggle.
