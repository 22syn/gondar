# Smart Volume Radar

Stock volume (RVOL) radar. TypeScript, Node >=20 (CI runs 20), ESM, tsx, Jest. **This repository is public**: no names, addresses, account or database ids, and no private strategy in files or commit messages.

What runs, when, and the variables: `README.md`. Outside agents (Jules): `agents.md`. Formulas and patterns: `.claude/knowledge/`, decisions: `.claude/memory.md`. Cloud sessions: `docs/cloud-readiness.md`.

## Branches

- `main`: Smart Radar code, the weekly base scan (Python) and **all workflow schedules**.
- `stable`: Lean Radar (`src/lean.ts`) and the dashboard app with its own tests. The daily Lean workflow on `main` checks out `stable`. On `main`, `dashboard/` holds seed data only.
- Files listed in `config/shared-files.txt` must be byte-identical on both (`branch-drift.yml`). Change one and it needs a pull request to each.

## Commands (repo root)

| Task | Command |
|---|---|
| Install | `npm ci && npm --prefix mcp-tv-sync ci` |
| Verify before "done" | `bash .claude/skills/verify/run.sh` (0 pass, 1 fail, 2 no verdict) |
| Test | `npm test`; MCP server: `npm run test:mcp` |
| Typecheck | `npm run typecheck` |
| Lint / build | `npm run lint`, `npm run build` |
| Base scan tests | `pip install -r scripts/base-scan/requirements.txt pytest && pytest scripts/base-scan/test_scan.py` |

## Traps

- `typecheck` and `lint:all` fail on `main` with old errors in `scripts/` and `tests/`. Do not add to them: verify compares each error (file, code, message) with `.claude/skills/verify/known-debt.txt`. Test counts are exact: `.claude/skills/verify/expected-counts.txt`.
- `npm run lint` reaches only one folder level under `src/` (not `src/index.ts`). `npx eslint src` covers all of it.
- `DRY_RUN` is **not** read by `src/` on `main`: `npm run start` with real keys writes results and sends to Telegram. `TELEGRAM_ALERTS=off` stops the sends from `src/`. The six scheduled workflows with a Telegram step set it; `d1-snapshot`, `secrets-verify` and `watchlist-sync` have none.
- `scripts/` act on real systems (TradingView, Google Sheet, D1, Telegram). Do not run one to test it.
- Workflows commit files under `results/` to `main`; do not edit them by hand, and do not rename `results/` or the env variables (another repo of the owner reads them).
- `mcp-tv-sync/` has its own `package.json` and is not part of the root build.

## Code rules

- `logger` only, never `console.log` in `src/`.
- `escapeHtml()` for any outside text put into Telegram HTML; `validateTicker()` before a symbol goes into a URL.
- Fetching services return `null` / `[]` on failure and log it.
- Setup criteria live only in `src/utils/setup.ts`; do not copy them elsewhere.

## Never without the owner's yes, each time

A push to `main` or `stable`, merge, deploy, workflow dispatch, a scan, a Telegram send, any D1 or Cloudflare command, TradingView sync, a write to the Google Sheet. Work branches may be pushed and pull requests opened when local tests pass. Never print secrets.
