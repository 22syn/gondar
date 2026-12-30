---
name: verify
description: Prove the radar still behaves (Jest, MCP server tests, build, lint, no new type or lint errors) in an isolated copy with the network blocked and no keys. Use after changing src/, tests/ or mcp-tv-sync/, and before saying it works. Does not run a scan, a send or anything live.
---

# Verify

```bash
bash .claude/skills/verify/run.sh
```

| Exit | Meaning |
|---|---|
| 0 | VERIFIED, for what runs with no network and no keys. The rest is printed as not run |
| 1 | NOT VERIFIED: the `FAIL` line names what is wrong |
| 2 | INCONCLUSIVE: the blocker is printed. Not a pass |

A fault of the machine ends 2 and not 1: `node_modules` that does not match `package.json` (`npm ls --all`, both packages), a step killed by a signal, a Jest worker that died with no failed test, a test past its time limit (some tests sleep for real; a loaded machine does this), a full disk or a log that cannot be written.

Needs `npm ci` and `npm --prefix mcp-tv-sync ci`, on macOS (`sandbox-exec`) or Linux (util-linux, `ip` or `python3`, and either user namespaces or root). A machine that allows neither ends 2. The clone needs a merge base with `origin/main`: a shallow clone ends 2 and prints the fetch commands.

## Covered paths
A run that would pass ends **2** and names the files when anything changed since the merge base with `origin/main` (local `main` without it), including uncommitted and untracked files, is outside the covered paths. data and text files under `docs/` (code there counts), `.claude/skills/`, Markdown in the root and in `.claude/`, `README.md`, `CLAUDE.md`, `AGENTS.md` and `.gitignore` do not count. New files are uncovered until added to `COVERED` in `run.sh`; add one only when the run really executes it and would catch it breaking.

- `.ts` under `src/`, only when a test runs one of the file's functions (from Jest coverage) or the file is types only
- `tests/**/*.test.ts`
- `mcp-tv-sync/src/buildArgs.js`, `radarData.js`, and `mcp-tv-sync/test/`

Also named and ending **2**: a test file that was not run, a changed file that did not reach the copy (deleted, a symlink, a name that looks like a secret), and more passing tests than `expected-counts.txt` records.

Coverage is per file: a function or branch no test reaches, in a file where another is tested, can break and still pass.

## What it does
- **Launch:** copies `git ls-files -co --exclude-standard` to a temp folder, without symlinks or names that look like env or credential files (list in `copied-files.txt`), plus both `node_modules`. Runs under `env -i`, `TZ=UTC`.
- **Sandbox, macOS:** no network at all. No file contents from `/Users`, `/Volumes` or the temp folders, except this run's copy, the node binary and npm. Writes only to the copy. No signals to processes outside the sandbox, no opening apps, no Apple Events, no `launchctl`.
- **Sandbox, Linux (`jail.sh`):** new namespaces with an empty root. Only `/usr`, a few files of `/etc`, node, npm and the temp copy are mounted. `/proc` is private and read-only. The network is a private loopback. No capabilities.
- **Doctor:** these must fail with the exact error the sandbox gives: reading a dummy secret in the home folder (path and symlink), writing outside the copy, opening a kernel setting for writing (Linux), connecting to `1.1.1.1:443`, to local ports 9 and 54321 and to a live server started outside the sandbox. `http://example.com` must be unreachable. On macOS, a signal to that live server and a run of `/bin/launchctl` must be refused too.
- **Checks:** Jest and the MCP tests with exact counts from JSON reports (`expected-counts.txt`; fewer ends 1, more ends 2) and no skip or todo; `npm run build`; `npm run lint`; then typecheck and lint of `src`, `scripts` and `tests` against `known-debt.txt`, matched by file, error code and message. A line `lower the number in known-debt.txt` means an old error was fixed: lower it.
- **Baseline notice:** when `known-debt.txt` or `expected-counts.txt` differs from the merge base, the lines are printed and the verdict says so. It does not change the exit code: read them.
- **Branch drift:** a changed file listed in `config/shared-files.txt` is named in a NOTE. It does not change the exit code; the Branch Drift workflow will fail the pull request.
- **Evidence:** `~/.cache/verify/gondar/<stamp>-<pid>/` (`run.log`, `build.log`, `tsc.log`, `eslint.json`).

## Not covered
- A real scan, market data, Telegram, D1, TradingView, Google Sheets, any LLM.
- `scripts/`: type and lint errors only, never run.
- The Python base scan and its tests, `mcp-tv-sync/index.js` and `tools.js`, workflows.
- The `stable` branch (Lean Radar, dashboard).
- Sandbox limits on macOS: the profile allows by default. File names and sizes, folders outside those above and most macOS system services stay reachable. Preferences and other processes' environment stay readable. This limits accidents; it does not contain hostile code.

Never add real keys to make a step pass, and never raise a number in `known-debt.txt` or lower one in `expected-counts.txt` to get a 0.
