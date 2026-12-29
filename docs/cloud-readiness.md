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
- Typecheck and lint of `src`, `scripts` and `tests`, as "no new errors" against `.claude/skills/verify/known-debt.txt`; exact test counts from `expected-counts.txt`.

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

On commit `461fc37` (later commits change documentation only):

| Where | Result |
|---|---|
| macOS (arm64, Node 24) | Full run, exit 0 |
| Linux: own container, Ubuntu 24.04, arm64, Node 22, `--privileged` | **No full pass.** The sandbox checks, Jest (364) and the MCP tests (32) passed; `tsc` in the build step was killed by the Docker VM's out-of-memory killer (other containers filled it), and the run ended 2. Build, lint, the list of code no test ran and the debt comparison have not run on Linux |

`tsc` alone needs about 1.5 GB here, so a Linux machine needs a few GB free.

Deliberate breaks, on macOS only. Ended 1: a skipped test (Jest, MCP), a lost test, a new type error put in place of a fixed one, a new lint error, a build error, a failing test. Ended 2: changed source that no test runs, more tests than recorded, a new test file that is not run, changed files left out of the copy, code under `docs/`, a test past its time limit, a Jest worker or the debt comparison dying. Ended 0 with a notice: a raised number in `known-debt.txt`.

Known gaps: coverage is judged per file, not per function; a test replaced by another keeps the count; a change to the verify scripts or `.gitignore` is not flagged.

Not tested: the real cloud VM, x86_64, Node 20 (the version CI uses), a shallow clone.
