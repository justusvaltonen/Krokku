# Browser smokes — how to run them

Every `verify-*.mjs` file at the repo root is a Playwright smoke: it boots the
**real UI** of the built bundle and fails on any console/page/HTTP error.
Screenshots land in [`shots-verify/`](shots-verify/).

## The standard verification run (one command)

```bash
npm run verify
```

That is the runbook order end-to-end: **typecheck (client + server) → full test
suite → production build → all smokes**. Any step failing fails the command
(`&&` chain, exit statuses preserved).

Suite only (when `dist/` already exists):

```bash
npm run smokes
```

`run-smokes.mjs` behaviour:

- Target is `URL` (default `http://127.0.0.1:4173`). If no `URL` was passed and
  the default preview isn't reachable, the runner starts
  `vite preview --port <port> --strictPort --host 127.0.0.1` itself and stops
  **only what it started** — a pre-existing server (yours) is left running.
  `WEMBLY_PORT=4188 npm run smokes` cold-runs the suite on a different port
  (useful when 4173 is already taken by something you don't own).
- An already-running target is reused **as-is** — if that turns out to be a
  vite **dev** server (sources, not `dist`), the runner prints a WARNING saying
  so. For a guaranteed built-bundle run, use `WEMBLY_PORT=<free port>` or point
  `URL` at `npm run preview` output.
- It requires `dist/index.html` (run `npm run build` first).
- Every smoke runs even after a failure (no fail-fast); the run ends with a
  PASS/FAIL + duration summary per file and exits **1** if anything failed.

## The suite

| # | Smoke | Verifies | Needs |
|---|-------|----------|-------|
| 1 | `verify-auth.mjs` | P1.5 accounts: register/login/forgot/reset, progress + game records, drafts, admin ban/unban, Google disabled-note, offline degradation | **Own stack** — spawns its own API + Vite dev; ports **5601 + 8891** must be free |
| 2 | `verify-prod.mjs` | Production bundle: real shot + turn counter, ball motion, editor palette + Test Play round-trip | preview at `URL` |
| 3 | `verify-club.mjs` | B5 full-club presentation: nameplate colours, active club out, roster stowed, windup → drive-through | preview at `URL` |
| 4 | `verify-chairs-clubs.mjs` | P2: chairs + clubs against the **rebuilt editor build** — palette pointer placement, ROUTE OPEN, Test Play boots the draft, chair moves-once/bank contract in the live loop, club presentation, BACK TO EDITOR round-trip | preview at `URL` |
| 5 | `verify-jump.mjs` | B7 jump-clearance overlay: threshold label, live inspector edits, top-down view, toggle/deselect hiding, ALWAYS COLLIDES | preview at `URL` |
| 6 | `verify-route.mjs` | B6/B9 route validation: OPEN → injected wall flips BLOCKED → Test Play refused with reason → removal revalidates → launch | preview at `URL` |
| 7 | `verify-styles.mjs` | B10/B11 hitting styles: H-cycling through the canonical five, pose/label/hint, identity colours constant, real Whipping shot settles with the style line | preview at `URL` |
| 8 | `verify-trees.mjs` | B3/B4 trees: all four tree types placed through the real pointer path, editor screenshot, Test Play, draft restore | preview at `URL` (its own default is 5173 — the runner passes `URL`) |
| 9 | `verify-wrestling.mjs` | B8 wrestling at the Big Tree: forced trigger/no-trigger, DQ + vote tally, real shot advances the round, 3/3 wait vote blocks play, event end + reset | preview at `URL` |

## Running one smoke manually

```bash
npm run build                # smokes test the built bundle, not the dev server
npm run preview &            # serves dist/ on http://127.0.0.1:4173
node verify-chairs-clubs.mjs
```

All preview-based smokes read `URL`:

```bash
URL=http://127.0.0.1:5199 node verify-route.mjs
```

`verify-auth.mjs` needs no preview — it spawns its own API (in-memory DB) and a
proxied Vite dev server, so ports **5601 + 8891** must be free:

```bash
node verify-auth.mjs
```

Each smoke exits **0** only when every check passed *and* no console/page/HTTP
error occurred; failures print `FAIL — …` lines and exit **1**. Re-run after a
fix — screenshots are overwritten in `shots-verify/`.

## Legacy

`npm run smoke` (`smoke.mjs`) is the pre-modular flat-build walker (old menu
layout, EN/ZH). It is **not** part of `npm run verify`; `verify-prod.mjs` is
its successor for the current bundle.

## Prerequisites

- `npm install` (or pnpm; `packageManager: pnpm@10.18.0`) once.
- Playwright browser once: `npx playwright install chromium`.
- Free ports: **4173** (or your `URL`), **5601 + 8891** for `verify-auth.mjs`.
