# Cloud readiness

What a Claude cloud session (Ubuntu, x86_64, root) can do with this repository without any secret.

## Set up and verify

```bash
npm ci && npm --prefix mcp-tv-sync ci
bash .claude/skills/verify/run.sh
```

Exit 0 verified, 1 not verified, 2 no verdict. Details: `.claude/skills/verify/SKILL.md`. No browser, `.env` or key is needed. In a shallow clone, run `git fetch --unshallow origin; git fetch origin main:refs/remotes/origin/main` first.

## Works in the cloud

- Jest (364 tests), the MCP server tests (32), `npm run build`, `npm run lint`.
- Typecheck and lint of `src`, `scripts` and `tests`, as "no new errors" against `.claude/skills/verify/known-debt.txt`.

## Stays on the owner's machine or in GitHub Actions, and why

| What | Why |
|---|---|
| Scans, `tv-sync`, watchlist sync, Telegram sends | Live systems and real keys; TradingView also needs signed-in cookies |
| D1 and Cloudflare commands, dashboard deploy, snapshot and restore | Live data and credentials |
| Base scan (Python) | Its run needs market data and a Google Sheet. Its unit tests are not part of verify (they need the Python packages) |
| Lean Radar and dashboard | On the `stable` branch, which has no verify skill |

## What starts on GitHub

The repository is public, so runner minutes are free. A commit message with `[skip ci]` starts none of the push or pull request workflows.

| Event | Workflows | Writes, sends or deploys |
|---|---|---|
| Push of a work branch | none | nothing |
| Pull request to `main` | CI (lint, build, tests, non-blocking typecheck, lint and audit; secrets scan and actionlint from `22syn/ci-templates`), Branch Drift | nothing outside the run |
| Same, head branch `fix/daily-scan*` or `chore/standards*` | also Jules PR Labels | adds labels to the pull request |

Push to `main` or `stable` also runs Branch Drift, and CI for `main`. Deploy, scans, syncs, backfills and restores run by schedule, by a finished Lean run or by manual dispatch, never by a branch push or a pull request. Whether a GitHub App outside this repository (for example Jules) acts on pull requests cannot be seen from the files.

## Tested

The last run of each, and the commit it ran on, are recorded in the pull request or hand-off that introduced this file. Both used the same scripts:

- macOS (arm64, Node 24).
- Linux: a local container, Node 22, `--privileged`, not the real cloud VM.

Not tested: the real cloud VM, Node 20 (the version CI uses), a shallow clone.
