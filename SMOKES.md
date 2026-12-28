# Browser smokes — how to run them

Every `verify-*.mjs` file at the repo root is a Playwright smoke: it boots the
**real UI** of the built bundle and fails on any console/page/HTTP error.
Screenshots land in [`shots-verify/`](shots-verify/).

## The standard verification run (one command)

```bash
pnpm verify
```

That is the runbook order end-to-end: **typecheck (client + server) → full test
suite → production build → all smokes**. Any step failing fails the command
(`&&` chain, exit statuses preserved).

Suite only (when `dist/` already exists):

```bash
pnpm smokes
```

`run-smokes.mjs` behaviour:

- Target is `URL` if you pass it. Otherwise the runner asks the OS for a free
  local port, starts `vite preview --port <port> --strictPort --host 127.0.0.1`
  and stops it afterwards. The old default port 4173 is not needed; on some
  Windows PCs it is blocked. `WEMBLY_PORT=<port> pnpm smokes` forces a specific
  preview port. The runner always passes `URL` to each smoke.
- With no `URL`, the runner also starts a temporary API server on its own free
  port (`server/index.ts` through tsx, in-memory DB, no local DB file). The
  preview proxy points `/api` and `/auth` at it. Both the preview and the API
  stop when the run ends. You do not need to start `pnpm server` first.
- If you pass `URL`, no temporary preview or API starts. The server at `URL`
  must serve the built bundle and its own API. If that turns out to be a vite
  **dev** server (sources, not `dist`), the runner prints a WARNING.
- It requires `dist/index.html` (run `pnpm build` first).
- Every smoke runs even after a failure (no fail-fast); the run ends with a
  PASS/FAIL + duration summary per file and exits **1** if anything failed.

## The suite

| # | Smoke | Verifies | Needs |
|---|-------|----------|-------|
| 1 | `verify-auth.mjs` | P1.5 accounts: register/login/forgot/reset, progress + game records, drafts, admin ban/unban, Google disabled-note, offline degradation | **Own stack** — spawns its own API + Vite dev; ports **5601 + 8891** must be free |
| 2 | `verify-prod.mjs` | Production bundle: real shot + turn counter, ball motion, editor palette + Test Play round-trip | runner's preview + temporary API |
| 3 | `verify-hud.mjs` | Desktop HUD layout at 1280x720, 1366x768, 1920x1080: party scoreboard rows + controls card buttons stay on screen, uncovered and readable (also with keys open); narrow sizes 320, 360 and 720 px wide do not overflow | runner's preview + temporary API |
| 4 | `verify-club.mjs` | B5 full-club presentation: nameplate colours, active club out, roster stowed, windup → drive-through | runner's preview + temporary API |
| 5 | `verify-chairs-clubs.mjs` | P2: chairs + clubs against the **rebuilt editor build** — palette pointer placement, ROUTE OPEN, Test Play boots the draft, chair moves-once/bank contract in the live loop, club presentation, BACK TO EDITOR round-trip | runner's preview + temporary API |
| 6 | `verify-jump.mjs` | B7 jump-clearance overlay: threshold label, live inspector edits, top-down view, toggle/deselect hiding, ALWAYS COLLIDES | runner's preview + temporary API |
| 7 | `verify-route.mjs` | B6/B9 route validation: OPEN → injected wall flips BLOCKED → Test Play refused with reason → removal revalidates → launch | runner's preview + temporary API |
| 8 | `verify-styles.mjs` | B10/B11 hitting styles: H-cycling through the canonical five, pose/label/hint, identity colours constant, real Whipping shot settles with the style line | runner's preview + temporary API |
| 9 | `verify-trees.mjs` | B3/B4 trees: all four tree types placed through the real pointer path, editor screenshot, Test Play, draft restore | runner's preview + temporary API |
| 10 | `verify-wrestling.mjs` | B8 wrestling at the Big Tree: forced trigger/no-trigger, DQ + vote tally, real shot advances the round, 3/3 wait vote blocks play, event end + reset | runner's preview + temporary API |
| 11 | `verify-touching.mjs` | Multiplayer turn rules: solo default + P picks the 5-player party, turn rotation, ball-ball contact, Balls Touching prompt (extra shot vs Newton's cradle), clean blast, foot hit + urgent medicating sit-out | runner's preview + temporary API |
| 12 | `verify-menu.mjs` | Title screen: START, party size up to six players, HOW TO PLAY (tutorial over the menu), editor entry; keys are ignored while the menu is open | runner's preview + temporary API |
| 13 | `verify-accessibility.mjs` | F10 accessibility: title screen colour/motion switches, colour-blind-safe colours in balls, scoreboard rows, nameplates, handoff and clubs, persistence across reloads, reduced motion freezing the wrestling stage and keeping the camera still; CHANGE KEYS panel: reserved key rejected, remapped strike key takes a real shot while the old key does nothing, key swap, persistence and RESET KEYS | runner's preview + temporary API |
| 14 | `verify-visual.mjs` | F8 visual regression: key views (play, editor, 5-player party HUD, party handoff, first-run tutorial, win state, Balls Touching prompt) compared with the committed references in `tests/visual/<platform>/` (`linux/` in CI, `win32/` locally on Windows) — 4x4 block averages, channel tolerance 18, at most 2% changed blocks | runner's preview + temporary API + Google web fonts (DM Mono, Space Grotesk) |
| 15 | `verify-performance.mjs` | F9 performance budget: game's low-end profile (CPU throttled 4x, 960x600 viewport), five-player party, one real shot; the game loop records every frame interval and the smoke asserts the `src/game/perfBudget.ts` budget (enough frames, mean ≤ 80 ms, p95 ≤ 110 ms, worst ≤ 220 ms, verdict passes) | runner's preview + temporary API |
| 16 | `verify-replay.mjs` | F11 replay and highlights: one real solo shot, then replay with B and with the REPLAY button; the ball returns to the start spot, gets the same launch and rests in the same place, the turn count stays the same, the event line marks the replay, undo after a replay works, a changed live state turns replay off; SAVE SHOT stores a highlight that survives a reload, the HIGHLIGHTS modal (title screen + HUD) lists it, CODE fills the code box, PLAY and a pasted replay code play the shot again, bad codes are rejected, remove empties the library | runner's preview + temporary API |
| 17 | `verify-touch-controls.mjs` | F3 phone and tablet controls: touch tutorial wording with no keyboard keys, touch HUD hints (UNDO / REPLAY / TAP TO CYCLE / TAP TO CHANGE), a tablet controls card with touch hints instead of the key list, desktop wording unchanged, real touch taps for aim / handle height / hold-to-strike / cancel, and the web app manifest + maskable icons for Add to home screen | runners preview + temporary API |
| 18 | `verify-offline.mjs` | Offline shell: the built site registers `sw.js`, the worker controls the page and installs one versioned shell cache with the built files (index, manifest, icons, scripts, styles), then with the network switched off the app boots, starts and reopens from the cache, and requests outside the cached shell are left to the network | runners preview (built bundle) |

## Running one smoke manually

```bash
pnpm build                  # smokes test the built bundle, not the dev server
pnpm server &               # API on http://127.0.0.1:8787 (set DB_PATH=:memory: to skip the DB file)
WEMBLY_PORT=4100 pnpm preview &   # pnpm preview alone picks a free port and prints its URL
URL=http://127.0.0.1:4100 node verify-chairs-clubs.mjs
```

`pnpm preview` serves `dist/` on `127.0.0.1` with a free local port. Set
`WEMBLY_PORT` to force a port (the smokes' fallback URL uses port 4100; 4173 is
blocked on some Windows PCs). The preview proxy sends `/api` and `/auth` to port
8787 by default, or to `WEMBLY_API` if you set it.

All preview-based smokes read `URL`. If `URL` is not set, they use
`http://127.0.0.1:4100` as a safe fallback (4173 is blocked on some Windows PCs).
`pnpm preview` picks a free port and prints it, so pass `URL` with that port, or
start preview with `WEMBLY_PORT=4100`:

```bash
WEMBLY_PORT=4100 pnpm preview &
node verify-route.mjs
```

`verify-auth.mjs` needs no preview — it spawns its own API (in-memory DB) and a
proxied Vite dev server, so ports **5601 + 8891** must be free:

```bash
node verify-auth.mjs
```

Each smoke exits **0** only when every check passed *and* no console/page/HTTP
error occurred; failures print `FAIL — …` lines and exit **1**. Re-run after a
fix — screenshots are overwritten in `shots-verify/`.

## Visual references (F8)

`verify-visual.mjs` compares seven key UI views (play, editor, 5-player party
HUD, party handoff, first-run tutorial, win state, Balls Touching prompt)
against the PNG references in `tests/visual/<platform>/`. Text rasterisation differs between operating
systems, so there is one reference set per platform: `linux/` (used by CI on
ubuntu-latest) and `win32/` (used for local runs on Windows). The WebGL canvas
is hidden before each shot, so the check covers the DOM UI, not the 3D scene.
A mismatch or a missing reference saves the actual shot as
`shots-verify/visual-<name>.png`; CI uploads those files as the `visual-shots`
artifact when the job fails.

If a UI change is intended, refresh the references for your platform, check
the images, then commit them with the change. For a UI change that touches
CI, also refresh `linux/` (download the `visual-shots` artifact and copy the
files into `tests/visual/linux/`), or run `--update` on a Linux machine:

```bash
pnpm build
# start a preview + API, or run the whole suite (see above)
node verify-visual.mjs --update     # or UPDATE_VISUALS=1; writes tests/visual/<platform>/
```

## Legacy

`pnpm smoke` (`smoke.mjs`) is the pre-modular flat-build walker (old menu
layout, EN/ZH). It is **not** part of `pnpm verify`; `verify-prod.mjs` is
its successor for the current bundle.

## Prerequisites

- `pnpm install` once.
- Playwright browser once: `pnpm exec playwright install chromium`.
- Free ports: the runner picks two free ports itself (preview and API);
  `WEMBLY_PORT` overrides the preview port. `verify-auth.mjs` needs **5601 +
  8891** free.
