# Wembly (Croquette) — Recovery Backlog

Session topic: **Croquette game collaboration with Manus**.
Compiled 2026-10-13 after the daily build failed.

## Progress log (local rebuild — Freebuff)
- ✅ **Offline shell service worker** — new pure `src/pwa/swPlan.ts` (`precacheEntries`, `swCacheName`, `serviceWorkerSource`). The Vite build plugin in `vite.config.ts` writes `dist/sw.js` after every build: it precaches every built file (relative `./…` entries, so it works at `/` and at `/Krokku/`) in a versioned cache named by a hash of the file names and contents, removes old shell caches on activate, serves cached files first and does nothing for other requests (no API or cross-origin caching). `src/main.ts` registers it in production builds only, with the build base as scope. Chrome can now offer "Install app" for the static Pages site, and the home-screen icon opens offline. Tests in [tests/sw.test.ts](tests/sw.test.ts); browser smoke [verify-offline.mjs](verify-offline.mjs) (#18) registers the worker, checks the precached shell, then reloads, boots and reopens the app with the network off.
- ✅ **Phone tutorial, touch hints and home-screen install** — new pure `src/game/hints.ts` (keyboard vs touch wording for the UNDO / REPLAY / style / party buttons and the charge hint; `touchControlsShown()` uses the same `any-pointer: coarse` query as the touch controls CSS). The first-run tutorial (all four steps) now uses touch wording and never lists keyboard keys when touch controls are shown (`touchBody` / `touchKeys`, `tutorialContent` in `src/game/tutorial.ts`); desktop wording is unchanged. The controls card swaps its keyboard key list for touch hints on coarse-pointer screens. New web app manifest (`public/manifest.webmanifest`, fullscreen, `start_url: "./"`, maskable 192 + 512 icons) and icons drawn by `scripts/make-icons.mjs`; `index.html` links the manifest, favicon and Apple touch icon. Tests in [tests/hints.test.ts](tests/hints.test.ts) and [tests/tutorial-sound.test.ts](tests/tutorial-sound.test.ts); [verify-touch-controls.mjs](verify-touch-controls.mjs) checks the phone tutorial, touch hints, tablet controls card, desktop wording and the manifest/icons.
- ✅ **Replay last shot (F11, first pass)** — new pure `src/game/replay.ts` (`makeReplay`, `replayAvailable`) and `src/game/undo.ts` (undo snapshot helpers moved out of `game.ts`, re-exported there). Every real shot saves the pre-shot state, the shot inputs (aim, handle height, power, style), the exact launch velocity, the readout note and the wobble. `B` or the `REPLAY — B` button (shown when a replay can run) restores that state and fires the same launch again; the replayed shot settles in the same place and can be undone. Replay first checks that the live state still matches the recorded pre-shot state or the settled state, and turns off when it does not. `SAVE SHOT` stores the shot in a highlight library (`wembly.highlights`, newest 10, survives a reload); the `HIGHLIGHTS` modal (title screen and HUD) lists saved shots with PLAY / CODE / remove. A replay code (`WEMBLY-REPLAY-1.<base64url>`) can be copied and pasted into the code box to play that shot without the library; bad codes are rejected. `debugReplay` hooks, tests in [tests/replay.test.ts](tests/replay.test.ts), browser smoke [verify-replay.mjs](verify-replay.mjs).
- ✅ **Performance budget check (F9)** — new `src/game/perfBudget.ts` (pure: low-end profile, frame-time limits, `summarizeFrameTimes`, `checkFrameBudget`, `FrameWindow`). The game loop records every frame interval; `debugPerf` reports the summary and the budget verdict. Browser smoke [verify-performance.mjs](verify-performance.mjs) runs a five-player party and one real shot with the CPU throttled 4x at 960x600, then asserts the budget (enough frames, mean ≤ 80 ms, p95 ≤ 110 ms, worst ≤ 220 ms; measured about 57 ms mean on the dev laptop). Runs in `pnpm smokes` / CI. Tests: [tests/perf-budget.test.ts](tests/perf-budget.test.ts) (9 tests).
- ✅ **Key remapping (F10, last open item)** — new `src/game/keymap.ts` (pure keymap + guarded localStorage `wembly.keyMap`): ten remappable controls (`aim-left/right`, `handle-up/down`, `strike`, `luckshot`, `style`, `undo`, `vectors`, `party`) with default keys. Title screen gains `CHANGE KEYS`: a small panel lists each control, captures a new key press, rejects reserved keys (Esc, Enter, arrows, camera keys, digits for picks, R/G/Z/T/K/Y/N), swaps keys on a clash and has `RESET KEYS`. Arrow keys stay as extra aim/handle keys. The controls card, style/party/undo buttons and strike hint follow the bound keys. Tests: [tests/keymap.test.ts](tests/keymap.test.ts) (10 tests); browser smoke checks added to [verify-accessibility.mjs](verify-accessibility.mjs) (real shot on the new strike key, old key inert, swap, persistence, reset).
- ✅ **Accessibility switches (F10, colour + motion)** — new `src/game/accessibility.ts` (pure palette mode + persisted switches in localStorage `wembly.colourMode` / `wembly.reducedMotion`). Title screen gains `PLAYER COLOURS: STANDARD / COLOUR-BLIND SAFE` and `MOTION: FULL / REDUCED`. The colour-blind-safe palette uses Okabe-Ito colours (`colourBlindColor` per roster player in `club.ts`) and repaints balls, scoreboard rows, nameplates, handoff prompt and clubs. Reduced motion skips the wrestling stage camera move and holds the stage on its first frame. Tests: [tests/accessibility.test.ts](tests/accessibility.test.ts) (10 tests); browser smoke [verify-accessibility.mjs](verify-accessibility.mjs). Defaults keep the standard look, so visual references do not change.
- ✅ **Simple main menu (title screen)** — `#main-menu` overlay in `src/ui.ts` (WEMBLY title,
  START GAME, PARTY SIZE 1–6, HOW TO PLAY, LEVEL EDITOR); styles in `src/styles/main.css`.
  `src/main.ts` wires the buttons; `src/game/game.ts` ignores game keys while the menu is open
  (`menuOpen`), cycles the party from the title screen, opens the tutorial over the menu, and
  shows the first-run tutorial only after START. Smokes dismiss the title screen through
  `smoke-menu.mjs`; new browser smoke [verify-menu.mjs](verify-menu.mjs) covers the menu.
- ✅ **MMA-Mike playable character** — sixth roster entry (`mma-mike`, colour `#d8342c`) in
  `src/game/club.ts`; pure profile in `src/game/mmaMike.ts` (ripped torso, MMA shorts,
  Rambo headband, MMA gloves; ringside entrance music collection: Sandstorm — Darude,
  Eye of the Tiger — Survivor, Walk — Pantera; three air-karate moves; coach config).
  `render.ts` builds his bespoke mesh (articulated karate rig, `userData.gear`) and
  `createCoach` (scenery figure with a towel; no ball, no collision, not a party member).
  His turn announces the round's entrance track; on the bench he hops and kicks. Party
  size cycles up to the full six-player roster. Tests: `tests/mma-mike.test.ts`; club,
  wrestling and smoke expectations updated for six roster players.
- ✅ **Public deploy on GitHub Pages (static game)** — repo made public; Pages enabled with
  GitHub Actions as the source. New workflow `.github/workflows/pages.yml` builds `dist/`
  with `WEMBLY_BASE=/Krokku/` and deploys on every push to `officialbranch` (plus manual
  dispatch). `vite.config.ts` reads the asset base from `WEMBLY_BASE` (default `/`), so
  local builds and smokes are unchanged. Live: https://justusvaltonen.github.io/Krokku/
  (editor `?mode=editor`, wrestling `wrestling-spectacle.html`). Verified from the public
  URL: index, wrestling page and editor return 200; the game boots with the HUD and the
  closed CONTROLS card, and the toggle opens the key list. Only `/api/session` and
  `/api/auth/google/enabled` return 404 (no accounts server on Pages) — the game degrades
  offline as designed. Remaining runbook steps: accounts API host, real Google OAuth
  keys, mail provider, and a local `manus-deploy-YYYY-MM-DD/` mirror of the live bundle.
- ✅ **Multiplayer turn rules + Balls Touching** — party size 1–5 (default **1 = solo**;
  `P` or the PARTY button cycles the size and starts a fresh round): one
  colour-coded ball per party player, turn rotation after each shot (skips
  finished, disqualified and medicating players), and every ball collides with
  terrain, boundaries, obstacles and the other balls (equal-mass contact, near
  full momentum transfer). `src/game/touching.ts` (pure, deterministic): equal
  gates + contact holds the turn — **BALLS TOUCHING**, keys `1` extra shot or
  `2` Newton cradle (foot on own ball, mallet driven straight down). A clean
  hit blasts the other ball (a blasted ball that reaches the finish is a HOME
  RUN); usually the mallet lands on the shooter's own foot — pain, wobble and
  a chance (0.5, injected roll) to miss the next turn for urgent medicating.
  Tests: [tests/touching.test.ts](tests/touching.test.ts) (25 tests) · typecheck 0 ·
  **319/319 tests** · build 0 · browser smoke [verify-touching.mjs](verify-touching.mjs)
  Party games show a HUD scoreboard: name, gates passed, TURN tag and a
MEDICATING tag for a sit-out; it is hidden in a solo game. **ALL PASS** (solo
default, `P` to five players). Smokes pick their
  party; no turn hand-off hack needed. `verify-auth.mjs` could not run in
  this local pass: an existing Vite dev server (PID 20108, port 5173) holds the
  project command lock; the other 9/10 smokes passed.
- ✅ **Standard verification run + smoke docs** — `npm run verify` = typecheck → full
  tests → build → **all nine browser smokes** via [run-smokes.mjs](run-smokes.mjs)
  (per-file PASS/FAIL summary, runs everything even after a failure, exit 1 if any
  failed; with no `URL`, picks free local ports for its own
  `vite preview --host 127.0.0.1` and a temporary in-memory API, and stops both
  afterwards; `WEMBLY_PORT=…` forces the preview port; warns when the reused
  target turns out to be a vite dev server instead of `dist`).
  [SMOKES.md](SMOKES.md) documents each smoke, ports (free runner ports for preview
  + API; 5601+8891 for auth; manual preview smokes fall back to
  `http://127.0.0.1:4100` when `URL` is not set) and manual usage. `pnpm preview`
  also picks a free port on `127.0.0.1` (`WEMBLY_PORT` forces one).
  Fixed a sampling race in [verify-club.mjs](verify-club.mjs) (the swing check
  polled on an 80 ms grid and could miss the sub-grid downswing trough under
  load — now records every animation frame in-page; assertion threshold
  unchanged, true trough is ≈ −0.83 rad). Verified: full `npm run verify`
  **exit 0** and the free-port smoke runner **9/9 exit 0** with its preview and
  temporary API released afterwards.
- ✅ **P2 chairs + clubs verified against the rebuilt editor build** — new browser smoke
  [verify-chairs-clubs.mjs](verify-chairs-clubs.mjs) (41/41 PASS, 0 console/page/HTTP
  errors, screenshots `shots-verify/chairs-clubs-*.png`): chair placed through the real
  palette pointer path (grid-snapped) + target chair injected on the aim line, ROUTE stays
  OPEN, TEST PLAY boots the draft (4 chairs → runtime obstacles with scaled radii), a real
  charged shot lands `CHAIR MOVED` (single 0.2 m nudge, moved flag, no NaN, every other
  obstacle untouched), a second shot `CHAIR BANK` with zero movement, club presentation
  (nameplate/colours/stowed roster/windup→drive-through) inside the draft-built game, and
  BACK TO EDITOR restores the draft round-trip. Checks: typecheck 0 · **263/263 tests** ·
  build 0 · smoke exit 0. Store half stays deferred per P2.5. Also ticked the stale P1
  checkboxes already delivered by P1.5 / B8 / club.ts.
- ✅ **B10/B11 Illustrated hitting styles + deterministic per-style simulation** —
  `src/game/hittingStyles.ts` (pure registry of the five styles with illustrated SVG
  poses + bounded kinematics/physics), `src/game/shotLaunch.ts` (one shared launch path
  for game + tests, injected rolls), HUD preview card + `H` cycling, per-style swing
  animation (mirrored backhand for `between-legs-reversed`, bounded lateral whip).
  Checks: typecheck 0 · **208/208 tests** (43 new) · build 0 · browser smoke
  [verify-styles.mjs](verify-styles.mjs) **34/34, 0 errors** (run twice), screenshots in
  `shots-verify/styles-*.png`. B1–B11 now all ✅ implemented locally.
- ✅ **Server-side accounts, admin & saved state (local; not deployed)** — new `server/`
  package (Fastify + SQLite + tsx): username/password **and** Google OAuth sign-in,
  forgotten-password reset with a pluggable mailer (dev-log transport now, SMTP/API seam
  later), env-seeded admin with moderation/data routes, owned **player / game / course-draft**
  records with optimistic revisions, rate limits, session cookies, Origin/CSRF backstop.
  Client: account panel (sign in / register / forgot / reset / signed-in view), SYNC pill,
  progress sync + game records from real game events, draft save/load/delete, admin user
  management — logged-out local play fully preserved when the server is absent.
  Checks: typecheck (client **and** `tsconfig.server.json`) 0 · **263/263 tests (55 new in
  `tests/server/`)** · build 0 · browser smoke [verify-auth.mjs](verify-auth.mjs)
  **38/38 PASS, 0 console/page errors** (spawns its own API + Vite), screenshots
  `shots-verify/auth-*.png`.
- ✅ Rebuilt the broken flat export into a modular Vite+TS project driven by `wembly-course.json`.
- ✅ `GameLoop` (fixed timestep) matches `loop.test.ts`; 28+ tests green; typecheck + build clean.
- ✅ **Movable camera** — `src/engine/camera.ts`: Q/E rotate, `=`/`-` zoom (also wheel), `,`/`.` strafe, `[`/`]` elevate, RMB-drag orbit, Shift+RMB pan, C reset.
- ✅ **Next-gate marker** — green beacon + "▼ NEXT" label above the current target gate; target gate pulses blue; hides on win.
- ✅ **Grass tamper** — `T` presses stack (max 5): +power (×1.28/stack) and ±spread (0.16 rad/stack); HUD meter + event readout.
- ✅ **Striker beside the ball** — player character walks to the ball, faces the aim line, winds the mallet up with the charge meter and swings on release; physics impulse lands at the mallet's contact point (0.16s after release) so the hit matches the animation. Pure math in `src/game/aim.ts` (windup/swing/standoff/trajectory), tested.
- ✅ **Elevation vectors** (spec: field-force toggle) — `V` or the HUD button toggles the launch vector + dashed ballistic preview arc + live degree label; new LAUNCH ELEVATION readout in the shot panel. Preview is approximate only; no true-force reveal (per spec §5).
- ✅ **B1 Wembly Level Editor** (local, not yet deployed) — desktop-first in-game editor at `?mode=editor` (entry point in the game's CONTROLS card; draft round-trips via `sessionStorage`). New: `src/editor/{model,forces,Editor,panel}.ts` + `src/game/collide.ts`.
  - Top-down/angled/player cameras, drag-drop + click-arm palette (gate, chair, bicycle, crate, rock, Nap-Man, slope-zone), ring/knob rotate+scale gizmos, move-by-drag, grid snap, valley terrain brush, ordered-gate list (reorder + select), selected-object & course inspector, undo/redo (one snapshot per gesture), Test Play + JSON save/load/export + REVERT.
  - Spec §5 force overlay: noisy animated arrows (incommensurate oscillators, decoy direction, animated opacity — take no terrain input, so they can't leak the truth); true static forces + seed revealed **only** in editor Test mode (`forces.ts`, tested). Spec §9 seeded elevation control grid (10×15, central-biased, smoothed) folded into `groundY`; slope zones + valley editing preserve normalized coords and the fixed valley.
  - Regression fix: chair-moves-once contract pinned to the shipped bundle (nudge after separation along the contact normal, one message then bank), fuzz-stable, no teleport/NaN/drift.
  - Verified live: select+snap-drag+undo/redo, palette place, gate reorder, valley brush, reveal toggle, export modal, and Test Play round-trip (game showed 1/6 gates from the draft; BACK TO EDITOR restored all edits); **zero console errors**.
  - Checks: typecheck 0 · **89/89 tests** · build 0.

## Situation

- Daily build task: **"Wembly Level Editor, Ukko, and Garden Hippy"** (`ZV8o7LgMZq7TUMgAB2DLjw`)
  in Manus project **Krokku** — ended in **failed** state ~18:50 local, dying on
  "Manus has encountered an unrecoverable error" at the final hitting-style test step.
- Last deployed checkpoint: https://wembly-vwaekadi.manus.game — copied byte-verified to
  [manus-deploy-2026-10-13/](manus-deploy-2026-10-13/) and confirmed rendering locally.
- Bundle inspection of that checkpoint:
  - **Present**: Ukko, Garden Hippy, wrestling event, chairs, crates, sacred bicycles,
    Manus account panel (login UI), grass/wobble/aim physics, gates 1–4.
  - **Absent (lost with the failed sandbox — never deployed)**: level editor, tree
    obstacles, Nap-Man, path validation, jump-clearance overlay, hitting styles,
    full-club turn presentation.
- Full requirement texts recovered and archived in [backlog-sources/](backlog-sources/).

## How to use this backlog

Each batch is self-contained with its acceptance criteria. To recover in Manus, resume task
`ZV8o7LgMZq7TUMgAB2DLjw` (or a fresh task in project Krokku) **one batch at a time**, and
after each batch require: typecheck → full tests → production build → canonical checkpoint
→ redeploy → re-copy to `manus-deploy-YYYY-MM-DD/` locally. Do not stack batches before the
previous one has checkpointed; that is what lost this work.

Locally, the first four steps collapse into one command: **`npm run verify`** =
typecheck → full tests → build → every browser smoke (`run-smokes.mjs`, including
[verify-chairs-clubs.mjs](verify-chairs-clubs.mjs)). See [SMOKES.md](SMOKES.md) for
the per-smoke list, ports and manual usage.

---

## P0 — Lost work, must be rebuilt (from the failed task)

All P0 batches (B1–B11) are done and live with the static game on GitHub Pages
(see the progress log). The old Manus checkpoint / redeploy / mirror steps are
retired and removed from the batch notes below.

### B1. Wembly Level Editor milestone ✅ implemented — live on GitHub Pages
Source: task prompt, [Manus task ZV8o](https://manus.im/app/ZV8o7LgMZq7TUMgAB2DLjw).
- [x] Desktop-first in-game editor: 3D viewport, top-down/angled/player cameras, drag-drop
      palette, move/rotate/scale, grid snapping, terrain/valley editing, ordered gates,
      object inspector, undo/redo, test-play, JSON save/load/export.
- [x] Place/edit gates, chairs, sacred bicycles, crates, rocks, Nap-Man **without code changes**.
- [x] Expanded course bounds, normalized coordinates preserved, fixed Wembly valley kept.
- [x] Seeded generated elevations; SHOW FIELD FORCES overlay with noisy animated arrows;
      true forces visible only in editor Test mode.
- [x] Chair bug regression test: hit moves chair once, then stable (no teleport, NaN, drift).

### B2. Nap-Man obstacle ✅ implemented — live on GitHub Pages
- [x] Fixed, non-violent sleeping obstacle: soft deflection, speed loss, breathing/snore
      feedback, editor properties per spec.

### B3. Four tree obstacle types ✅ implemented — live on GitHub Pages
- [x] `fallen-tree` (fixed log, blocks rolling), `fallen-tree-with-jump` (low log with
      explicit exported jump-clearance metadata), `big-tree` (immovable, broad radius),
      `small-tree` (immovable, smaller radius) — all in palette/registry with placeholder
      geometry, labels, selection, transforms, snapping, delete, undo/redo, JSON round-trip,
      Test Play compatibility.
- [x] Deterministic tests: registry presence, serialization round-trips, fixed/movable/
      jumpable flags, collision metadata.

### B4. Trees in core gameplay loop ✅ implemented — live on GitHub Pages
- [x] Tree collision/deflection rules in core loop; stable post-collision velocity; no NaN
      or accumulated movement; `fallen-tree-with-jump` clears only at/above threshold.
- [x] Editor Test Play uses the same collision rules and serialized metadata as core loop
      (one registry feeds both; `collide.ts` `resolveObstacle` gained an optional
      `clearance` — ball bottom ≥ obstacle ground + threshold ⇒ sails over untouched).
- [x] Tests: below-threshold collision, at/above-threshold clearance, stability (+ fuzz).

### B5. Full-club turn presentation ✅ implemented — live on GitHub Pages
- [x] Active player's complete club — grip, shaft with accent ring, mallet head with an
      identity marker band — rendered through aim/charge/swing. Identity data:
      [src/game/club.ts](src/game/club.ts) (pure: roster + colour derivation, no Three/DOM);
      geometry in `render.ts` `createCharacter` (club parts in `userData.club`, plus a
      `setClubVisible` helper that hides only the club, never the body).
- [x] Color-coded identity: grip + head marker carry the player colour, shaft accent is a
      darker shade of it; HUD nameplate (portrait initial + name) renders in the same
      colour (`--player` CSS var wired by the game); portrait/name labels kept for
      accessibility.
- [x] Non-active roster members (REST-API, CrazyJew666, Ukko, Garden Hippy) wait behind
      the start facing the course with clubs stowed; only the active player's club is out.
- [x] Tests: [tests/club.test.ts](tests/club.test.ts) (18 tests — roster completeness,
      colour derivation/clamping, active-only visibility, full-club geometry parts) +
      browser smoke [verify-club.mjs](verify-club.mjs) (20/20 checks: nameplate colours,
      stowed roster, windup → drive-through across the whole swing, shot launch/settle,
      zero console/page/HTTP errors; screenshots in [shots-verify/](shots-verify)).

### B6. Tree placement path validation ✅ implemented — live on GitHub Pages
Source: [backlog-sources/batch-path-validation.txt](backlog-sources/batch-path-validation.txt).
- [x] Editor validation: do placed trees block every viable route pentagram → ordered gates →
      finish stick? Implemented as grid **reachability** (not straight-line): ball-centre
      grid over the `resolveBoundaries` play rect, obstacle circles inflated by
      `radius·scale + ballRadius + 0.1 m`, 8-connected flood from START; waypoints use the
      core loop's own pass windows (gate `width·0.58`, finish 1 m). Terrain sampled via
      `groundY` (non-finite ground invalidates the route); a jump log standing above the
      nearest waypoint's ground spends that height out of its clearance.
- [x] `fallen-tree-with-jump` passable only if route satisfies its jump threshold; ordinary
      rolling routes still blocked by it (two floods: ROLLING = all solids, JUMP =
      threshold-passable logs opened; threshold = scaled `jumpClearance` vs
      `MAX_JUMP_CLEARANCE` ≈ 1.52 m derived from a max-power 46° shot apex).
- [x] Distinguish "fully blocked" vs "difficult"; report blocking object IDs/types + affected
      segment; block Test Play when blocked, keep editing allowed.
      Module: [src/editor/validateRoute.ts](src/editor/validateRoute.ts); UI: `COURSE ROUTE`
      card in the inspector (revalidated via `panel.sync()` on every non-drag mutation,
      drag end, undo/redo) + `Editor.testPlay()` refusal with reason.
- [x] Tests: open route, fully blocked, rolling-blocked-but-jump-open, overlapping
      placements, revalidation after move/delete → [tests/validate-route.test.ts](tests/validate-route.test.ts)
      (13 tests; bundled default course asserted OPEN — no false blocks).

### B7. Jump-clearance visualization ✅ implemented — live on GitHub Pages
Source: same file as B6.
- [x] Selected `fallen-tree-with-jump` shows translucent vertical clearance indicator from
      ground to exact threshold; numeric label in editor units; synced with inspector,
      transforms, serialization, Test Play physics.
      Module: [src/editor/jumpOverlay.ts](src/editor/jumpOverlay.ts) — threshold =
      `jumpClearance × transform.scale` (mirrors `game.ts`; invalid raw → `ALWAYS COLLIDES`),
      mint measurement column + gold base/cap rings + numeric sprite; wired per-frame in
      [src/editor/Editor.ts](src/editor/Editor.ts) (`updateJumpOverlay`, `debugState()`),
      `JUMP GUIDE` toolbar toggle in [src/editor/panel.ts](src/editor/panel.ts).
- [x] Visible in angled and top-down views; not mistakable for collidable object (outside
      every picking root); hidden on deselect/overlay-off.
- [x] Legend/inspector note: below threshold collides; at/above clears (live numeric note
      under PROPERTIES).
- [x] Tests: threshold math/clamping, labels, visibility rules, export/import round-trip,
      indicator geometry → [tests/jump-overlay.test.ts](tests/jump-overlay.test.ts)
      (12 tests); browser smoke [verify-jump.mjs](verify-jump.mjs) (19 checks, 0 errors,
      screenshots in `shots-verify/jump-*.png`).

### B8. Wrestling simulation near Big Tree (Test Play) ✅ implemented — live on GitHub Pages
Source: [backlog-sources/batch-validation-sim.txt](backlog-sources/batch-validation-sim.txt) §B.
- [x] Deterministic fixture: Ukko + Garden Hippy near immovable `big-tree`; both trigger
      variants (both players / Garden Hippy watering); injected rolls force trigger/no-trigger.
      Fixture: [wrestling-course.json](wrestling-course.json) (locked `The Big Tree` at the
      start/bench — doubles as a real collision landmark: the ball banks off it in play).
      Model: [src/game/wrestling.ts](src/game/wrestling.ts) — pure deterministic
      (`wrestlingTriggers(near, roll)`, `startWrestling` with injected `waitRolls`,
      `advanceRound`, `blocksPlay`); integration in [src/game/game.ts](src/game/game.ts)
      (settle → round tick → trigger check; `debugWrestling.attempt/advanceRound` hooks).
- [x] Event non-graphic, long-running by default (3 rounds); disqualifies both for the
      current round only; big tree unchanged; other players continue unless ≥70% of
      *eligible other* players vote to wait; wrestler self-votes excluded from denominator;
      next round resets (blocked rounds auto-advance after 12 s — no deadlocks).
- [x] Visible state: event, disqualification (banner + nameplate DQ chip + DQ sprites over
      the wrestlers + stowed club), Big Tree landmark sprite, vote count/outcome.
- [x] Deterministic tests ([tests/wrestling.test.ts](tests/wrestling.test.ts), 14 tests:
      fixture geometry, forced rolls both ways, vote boundary 7/10=70%, self-vote
      exclusion, per-round DQ reset, end outcome, blocksPlay) + one simulation run in the
      browser smoke [verify-wrestling.mjs](verify-wrestling.mjs) (39 checks, 0 errors,
      real shot settles and advances the round; screenshots `shots-verify/wrestling-*.png`).

### B9. Blocked-course validation fixture test ✅ implemented — live on GitHub Pages
Source: same file as B8 §A.
- [x] Fixture where trees fully block every path (sealed wall spanning the field, 4 m
      spacing); validation reports blocked-course error with object IDs/types + segment;
      Test Play blocked, editing allowed → `tests/validate-route.test.ts` + browser smoke
      [verify-route.mjs](verify-route.mjs) (injects a sealing wall through the editor's own
      `apply()`, asserts ROUTE BLOCKED card, refused Test Play, revalidation to OPEN,
      successful launch; screenshots in [shots-verify/](shots-verify)).
- [x] Move/delete one blocking tree → fixture becomes valid. Automated in the same test
      file; visible in the smoke run (wall removed → ROUTE OPEN → Test Play boots).

### B10. Illustrated hitting styles ✅ implemented — live on GitHub Pages
Source: same file as B8 §D.
- [x] Typed style registry + selection/preview UI + full active-player club animation for:
      `one-hand`, `between-legs`, `between-legs-reversed`, `golf-putt`, `whipping`.
      Registry: [src/game/hittingStyles.ts](src/game/hittingStyles.ts) (pure: labels,
      hints, inline-SVG placeholder poses using `currentColor`, stance/hand offsets,
      bounded swing kinematics + shot modifiers — no colours of its own).
- [x] Each style: illustrated placeholder pose, readable label, active player's face/name
      and color-coded club (pose tinted with the same `--player` identity colour as the
      nameplate), visually non-graphic; full club visible; non-active stowed (B5 rules
      untouched — styles only move the mallet pivot).
- [x] Style physics bounded and deterministic: speed 0.94–1.12×, extra spread ≤ 0.06 rad
      through the injected-roll channel ([src/game/shotLaunch.ts](src/game/shotLaunch.ts)
      `computeLaunch` — the game's release path and the sim tests call the same function);
      styles can never bypass tree collisions, jump clearance, gate rules or boundaries
      (modifiers apply at launch only, downstream rules are shared code).
- [x] UI: preview card in the SHOT READOUT (pose + label + hint), `H` key + HUD button to
      cycle, event line names the style on switch and at contact; `debugHittingStyle`
      hooks (`set/cycle/list/malletPosition`) + `hittingStyle`/`ball`/`aimAngle` in
      `debugState()`.
- [x] Tests: [tests/hitting-styles.test.ts](tests/hitting-styles.test.ts) (20 tests:
      registry completeness, reversed-style identity/mirroring, preview selection,
      colour propagation, bounded deterministic modifiers, shot-rule compatibility).

### B11. Deterministic hitting-style simulation (the step that crashed the build) ✅ implemented — live on GitHub Pages
Source: final task prompt.
- [x] For each of the five styles: style registry/pose selection, full visible club with
      identity colours, bounded finite shot, tree collisions still apply,
      jump-clearance threshold respected, gates/terrain/boundaries/finish unchanged,
      non-active clubs stowed (covered by B10 tests + the shared `computeLaunch` path).
- [x] Compact fixture per style: one gate, one fixed-tree collision, one jump-clearance
      attempt (low shot blocked / high shot clears); injected seeds; pass/fail captured
      in automated tests → [tests/style-sim.test.ts](tests/style-sim.test.ts) (23 tests;
      headless mirror of `updatePhysics` using the game's own `computeLaunch`,
      `resolveObstacle` + `groundY`; same seed → identical result, putt shorter than
      whip, no tunneling by any style).
- [x] Browser smoke [verify-styles.mjs](verify-styles.mjs) (**34/34 PASS, 0 errors**,
      run twice deterministically; screenshots `shots-verify/styles-*.png`): default
      style, H/button cycling through the canonical five, mirrored pivot on the reversed
      variant read from the live scene, club colours constant across styles, a real
      whipped shot struck → settles, contact line `15% power / 12° launch / Whipping /
      style ×1.10` read from the game's new `eventLog` (the contact line is overwritten
      in-frame by the fixture tree bank, so smokes read the log instead of racing the
      visible text).
- [x] typecheck 0 · **208/208 tests** · production build 0.

---

## P1 — Accounts & character loop (mostly deployed; verification pending)
Source: [backlog-sources/accounts-todo.txt](backlog-sources/accounts-todo.txt) (PDF, 2026-10-13).
Deployed bundle already contains the Manus login panel; remaining items:

- [ ] Real provider login completed in the user's browser (callback path is implemented;
      interactive login was never exercised). Verify `webdev_app_session` cookie JWT
      validation, expiry, SameSite=None; Secure, single-use OAuth nonce, fixed redirect path.
- [x] Owned player records persist profile/progress/wallet/inventory + revisions across devices.
      ✅ Done by P1.5 (local): owned `players` rows carry profile/progress/wallet/inventory
      + `revision` with 409-on-stale re-base; tests in `tests/server/` + `verify-auth.mjs`.
- [x] Owned game records (completed/abandoned/interrupted), server-generated IDs, ownership
      from authenticated user. ✅ Done by P1.5 (local): owned `games` rows, session-derived
      ownership, `sendBeacon` interrupted record on pagehide; tests in `tests/server/`.
- [x] Authenticated API routes: session, profile, progress, game records, logout — reject
      unauthenticated and cross-player access. ✅ Done by P1.5 (local): 401 unauthenticated,
      404 on cross-player (no existence oracle), no-store caches; covered by `tests/server/`.
- [x] Additive deterministic DB migrations + unauthenticated health endpoint verified.
      ✅ Done by P1.5 (local): `schema_migrations` additive runner + `GET /api/health`,
      tested in `tests/server/` (migrations).
- [x] Static-copy limitation: the GitHub Pages build has no accounts server, so login
      stays offline there (expected). Auth is tested against a local server (`pnpm server`
      and `verify-auth.mjs`); the live site needs the API host from P1.5.
- [x] Character loop: canonical roster note = Generic Croquet Player, REST-API, CrazyJew666,
      Ukko, Garden Hippy; BearB/Tsihh/Barrel/ExtraTC/Keinonen/Spede/CheapBeer listed as
      planned fictional resources, not characters. ✅ Canonical five pinned as
      `ROSTER` in [src/game/club.ts](src/game/club.ts); the planned fictional names are
      absent from the roster by design (roster completeness asserted in
      [tests/club.test.ts](tests/club.test.ts)).
- [x] Ukko grass-dependent RNG boost, off-grass/minimum-grass penalty, personal currency
      multiplier — bounded, deterministic, authoritative-ready, tested outside Three.js.
      ✅ Done: [src/game/characterRules.ts](src/game/characterRules.ts) (pure: Luckshot luck
      delta by grass level — High +10, Lawn +4, Trimmed −6, off-grass −12 — clamped to the
      luck limits; currency multiplier High 1.5, Lawn 1.25, Trimmed 0.75, off-grass 0.5;
      `earnedCurrency`; `isInGrassArea` = course bounds inset by `GRASS_BORDER` 2 m, so the
      rough strip is reachable when a ball rolls to the edge). Game wiring: `luckChance`
      and the gate-clear piuha award (base 4) call the module; only Ukko changes, other
      characters stay at baseline. Earned piuha banks in the run total (solo save
      `wembly.run.solo` v2, undo snapshot) and in `progress.piuha` via the game events.
      Tests: [tests/character-rules.test.ts](tests/character-rules.test.ts).
- [x] Wrestling vote math: wrestlers excluded from the 70% denominator; next-round reset.
      ✅ Done with B8: [tests/wrestling.test.ts](tests/wrestling.test.ts) pins the 7/10=70%
      boundary, self-vote exclusion, and per-round DQ reset.

## P1.5 — Server-side accounts & saved state ✅ implemented locally (server not hosted yet)
Source: user request 2026-10-17 (supersedes the old `accounts-todo.txt` line "Use Manus OAuth;
do not build a separate email/password provider" — the user explicitly asked for Google **or**
username/password plus password recovery).

- [x] **Auth**: `POST /api/auth/{register,login,logout,forgot,reset}`, `GET /api/session`.
      scrypt password hashes (async, per-password salt, constant-time compare, equal-work
      path for unknown accounts), NIST-style validation (≥10 chars, common-password
      blocklist, no username/email containment, 200-char DoS cap), opaque session tokens
      stored as SHA-256 hashes in an HttpOnly SameSite=Lax cookie (Secure in production),
      generic login errors, enumeration-safe forgot (identical 202, mail only on match),
      single-use 30-min reset tokens that revoke every session on success.
- [x] **Google OAuth 2.0**: `GET /auth/google` → fixed redirect URI = `<APP_ORIGIN>/auth/google/callback`,
      single-use `state` bound to an HttpOnly cookie (burned on first callback), token
      exchange + userinfo via injected fetch, account linking **only on verified email**
      (otherwise `auth_error=email_unverified`), fixed-path redirects only, disabled cleanly
      (503 + `enabled:false`) until GOOGLE_CLIENT_ID/SECRET are set.
- [x] **Server-side state**: owned `players` (profile/progress/wallet/inventory + `revision`
      with 409-on-stale writes returning the authoritative record), owned `games`
      (completed/abandoned/interrupted, server-generated ids), owned `drafts` (course bodies,
      revisioned). Ownership always from the session; cross-player reads answer 404 (no
      existence oracle); unauthenticated 401 everywhere; caches marked no-store.
- [x] **Admin**: env-seeded first admin (`ADMIN_EMAIL`/`ADMIN_USERNAME`/`ADMIN_PASSWORD`,
      idempotent — password applied only on creation), `role` on users, routes
      `/api/admin/{users,users/:id/role,users/:id/ban,users/:id/revoke-sessions,games,drafts}`,
      self-demote/self-ban lockout guards, session revocation on demote/ban, plus an in-game
      MANAGE USERS view (ban/unban) for the admin account.
- [x] **Pitfall hardening**: fixed-window rate limits (register/login/forgot/reset, injectable
      clock, per-identifier + per-IP), Origin check on mutations, JSON validation + byte caps
      on state rows, prepared statements only, no stack traces in production, additive
      deterministic migrations (`schema_migrations`) + unauthenticated `/api/health`.
- [x] **Client**: [src/net/api.ts](src/net/api.ts) (typed API + offline normalization),
      [src/account.ts](src/account.ts) panel (all auth flows, SYNC pill, records, drafts,
      admin users view; XSS-safe rendering; debounced revision-guarded progress PUT with
      conflict re-base; `sendBeacon` interrupted-record on pagehide), game event hooks
      (`onGameEvent` settle/win/restart + `turns/gates/won` in `debugState()`), Vite dev
      proxy (`WEMBLY_API` overridable) so cookies stay same-origin.
- [x] Tests: [tests/server/](tests/server/) — **55 tests** across auth/reset/google/state/
      admin/migrations; browser smoke [verify-auth.mjs](verify-auth.mjs) **38/38, 0 errors**
      (spawns its own isolated API + Vite), screenshots `shots-verify/auth-*.png`.
- ⏳ Remaining: API hosting, real Google OAuth credentials + exact redirect registration,
      an SMTP/API mail provider (MAIL_MODE seam is ready) and production APP_ORIGIN/NODE_ENV.

## P2 — Older known issues (from original task feedback, pre-failure)
- [ ] Store: "Didn't find the store" — in-game store (piuha currency, Gamblers Addiction
      skill, "I owe you" tickets) was requested but never implemented; no real money.
- [x] Verify chairs, clubs, and store against the **rebuilt** editor build once P0 lands.
      ✅ Chairs + clubs verified locally by [verify-chairs-clubs.mjs](verify-chairs-clubs.mjs)
      (editor → TEST PLAY → live chair one-nudge/bank contract → club presentation →
      BACK TO EDITOR round-trip; 41/41, 0 errors — see the progress log). Store half stays
      deferred per P2.5 (menus are a non-priority; bonus materials are its groundwork).
- [x] Level editor discoverability: LEVEL EDITOR button in the CONTROLS card + contextual ◄ BACK TO EDITOR in player mode.

## P2.5 — Design decisions (user, 2026-10-14)
- [ ] **Menus are a non-priority**, including the store UI. The store stays deferred.
- [ ] **Bonus materials**: scatter bonus/pickup materials across levels — they feed the
      store later and grant boosts. (New: level-pickup economy → store currency.)
- [ ] **Ball archetypes** (characters in progress — do not touch character code until
      the user finishes): one character has a unique ball that **doesn't bounce** —
      slippery, slides on grass, slightly easier to miss-hits. Later: every character can
      get upgraded / hand-crafted balls. Implementation lands after characters are done.
- [x] **Player turn-taking**: implemented (hot-seat party of five, one ball per roster
      player, rotation after each shot, medicating sit-out skips) together with the
      Balls Touching / Newton cradle rule — see the progress log and `src/game/touching.ts`.
- [ ] **Extensibility**: object types are now registry-driven (`src/game/objectTypes.ts` +
      `OBJECT_MESHES` in `render.ts`). Adding a future obstacle/collectible = one spec
      entry + one mesh factory; palette, inspector, gizmos, serialization and core-loop
      collision pick it up automatically.

## P3 — Nice-to-have / later
- [ ] Final character portraits and bespoke art (placeholders only for now).
- [ ] Preview video refresh after the editor milestone is deployed (intro video exists:
      `Croquette_Game_Introduction.mp4`).
- [ ] Backend features beyond accounts (matchmaking/multiplayer persistence) — deferred.

## P4 — Follow-up ideas (user, 2026-12-21)

New items from the ranked follow-up list. Items already tracked elsewhere are
not repeated here: **accounts on the live site** stays in P1.5 (remaining:
API hosting, real Google OAuth keys, mail provider); **online multiplayer**
extends the P3 deferred "matchmaking/multiplayer persistence" line with the
first concrete step below (F1).

- [ ] **F1. Online multiplayer rooms on the accounts server.** Each player joins
      from their own device; the server passes the turn. Biggest missing
      feature, reuses accounts/sessions. Needs user decisions: hosting, room
      size, reconnect rules. Blocked on user + hosting.
- [x] **F2. Undo shot (take-back).** ✅ Done: `U` key and `UNDO — U` button in
      the telemetry action row restore the last shot's state (all balls, turn, gates,
      turns, medicating, chairs, event line). One level; unavailable while a ball
      moves, on a win, while the handoff prompt or a Balls Touching choice is open, or
      during a wrestling block. In party mode the previous shooter gets the handoff
      prompt again after undo. Pure helpers `captureUndoState` / `restoreUndoState` /
      `undoAvailable` / `takeUndo` in `src/game/game.ts`, `debugUndo` hooks,
      6 tests in `tests/undo-shot.test.ts`.
- [ ] **F3. Touch controls for phones and tablets.** First pass: aim, handle height and
      hold-to-strike. Touch wording for the tutorial and HUD hints, a touch key list and a
      web app manifest with icons (Add to home screen, fullscreen) are done.
      `verify-touch-controls.mjs` covers phone and tablet emulation; a full solo round
      on a real device is still needed.
- [x] **F4. Course sharing.** ✅ Done: the editor EXPORT JSON dialog downloads the
      course file, its LOAD button imports a course file (schema-checked), and a
      COPY SHARE LINK button builds a play link with the course encoded in the URL
      hash (`#course=...`); the link box shows the URL when the clipboard is blocked.
      Opening a share link starts the game on that course and keeps it as the
      session draft, so BACK TO EDITOR and Test Play work. Pure helpers in
      `src/game/share.ts`, tests in `tests/course-share.test.ts`.
- [x] **F5. First-run tutorial.** ✅ Done: `#tutorial` overlay with four steps (aim,
      charge and strike, hitting style, party handoff), NEXT/SKIP buttons, Esc/Enter/Space
      keys, closes without charging a shot. Shown once on first play
      (`wembly.tutorial.seen`); skipped under `navigator.webdriver` so smokes are not
      blocked; HOW TO PLAY button in the telemetry card reopens it. Steps and safe
      storage helpers in `src/game/tutorial.ts`.
- [x] **F6. Sound and haptic feedback.** ✅ Done: `src/game/sound.ts` lazy WebAudio
      beeps for strike, ball contact, handoff prompt and turn end, guarded vibration on
      mobile; never throws when audio or vibration is missing. SOUND ON/OFF toggle in
      the telemetry card persists in `wembly.sound`. Tests in
      `tests/tutorial-sound.test.ts`.
- [x] **F7. Resume a solo game after reload.** ✅ Done: solo runs are saved to
      localStorage `wembly.run.solo` after each settled shot (ball, gate progress,
      turns, round, wobble, tamper, grass, wobble mode, aim, handle, style and
      chair positions). After a reload a CONTINUE SOLO RUN button shows the saved
      turn count; it restores the run, and works signed out and offline. Reset,
      party change and a win clear the save. Pure helpers in `src/game/resume.ts`,
      tests in `tests/resume-run.test.ts`.
- [x] **F8. Screenshot comparison in CI.** ✅ Done: `verify-visual.mjs` captures
      the key views (play, editor, 5-player party HUD, party handoff, first-run
      tutorial, win state, Balls Touching prompt) with the WebGL canvas hidden, and
      compares them with the committed references in `tests/visual/<platform>/`
      (`linux/` in CI, `win32/` locally on Windows) using 4x4 block averages (channel
      tolerance 18, max 2% changed blocks). A mismatch saves the actual shot to
      `shots-verify/visual-<name>.png`; CI uploads those as the `visual-shots`
      artifact. Refresh references with `node verify-visual.mjs --update` on the
      platform. Runs in `pnpm smokes` and CI.
- [x] **F9. Performance budget check.** ✅ Done: `src/game/perfBudget.ts` (pure:
      low-end profile, frame-time limits, `summarizeFrameTimes`,
      `checkFrameBudget`, `FrameWindow`); the game loop records every frame
      interval and `debugPerf` reports the summary + verdict. Browser smoke
      `verify-performance.mjs` runs a five-player shot with the CPU throttled
      4x at 960x600 and checks the budget (enough frames, mean ≤ 80 ms,
      p95 ≤ 110 ms, worst ≤ 220 ms). Runs in `pnpm smokes` / CI; unit tests in
      `tests/perf-budget.test.ts`.
- [x] **F10. Accessibility options.** ✅ Done: reduced-motion switch (camera move +
      wrestling show) and colour-blind-safe player colours (title screen
      switches, `src/game/accessibility.ts`), plus key remapping (`CHANGE KEYS`
      panel on the title screen, `src/game/keymap.ts`, `tests/keymap.test.ts`).
      Covered by `verify-accessibility.mjs`.
- [x] **F11. Replay and highlights.** ✅ Done: each shot saves its pre-shot
      state, inputs and launch velocity; `B` / `REPLAY — B` plays the last shot
      again only while the live state still matches that shot, and turns off
      otherwise. `SAVE SHOT` keeps a highlight library (newest 10, persisted);
      the `HIGHLIGHTS` modal lists saved shots with PLAY, CODE and remove, and
      accepts a shared replay code (`WEMBLY-REPLAY-1.<base64url>`) to play a
      shot on its own. Pure helpers in `src/game/replay.ts`, tests in
      `tests/replay.test.ts`, browser smoke `verify-replay.mjs`.
- [ ] **F12. Challenge / course of the day mode.** Published courses with
      target scores and star ratings; reuses editor + validation.

---

## Recovery runbook (per batch — historical)

The static game now deploys from `officialbranch` with GitHub Actions (GitHub
Pages, see the progress log). Steps 1–3 below are kept for reference only.

1. Manus: resume `ZV8o7LgMZq7TUMgAB2DLjw` (or new task in project Krokku) with **one** batch
   prompt from this backlog; require typecheck + full tests + build + canonical checkpoint
   + redeploy in that batch.
2. Manus finishes → task status `completed` (do not proceed while `failed`/`running`).
3. Locally: mirror the redeployed site into `Krokku/manus-deploy-YYYY-MM-DD/` (index + assets
   + fonts + share; verify sizes against Content-Length).
4. Serve locally, screenshot, grep bundle for the batch's feature markers.
5. Tick the batch off here and move to the next.

## Reference

- Manus project: **Krokku** (`BnFYm9XZkgEqsQsGaburUv`)
- Failed build task: `ZV8o7LgMZq7TUMgAB2DLjw` — https://manus.im/app/ZV8o7LgMZq7TUMgAB2DLjw
- Original build task: `pW6oJQJn9dOhyTLflPXvI7` — https://manus.im/app/pW6oJQJn9dOhyTLflPXvI7
- Intro video task: `5TBHSOEufFlAuIp5YmmxEF`
- Live deployment: https://wembly-vwaekadi.manus.game
- Local checkpoint copy: [manus-deploy-2026-10-13/](manus-deploy-2026-10-13/)
