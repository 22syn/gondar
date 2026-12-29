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
A run that would pass ends **2** and names the files when anything changed since the merge base with `origin/main` (local `main` without it), including uncommitted and untracked files, is outside the covered paths. `docs/`, `.claude/skills/`, Markdown in the root and in `.claude/`, `README.md`, `CLAUDE.md`, `AGENTS.md` and `.gitignore` do not count. New files are uncovered until added to `COVERED` in `run.sh`; add one only when the run really executes it and would catch it breaking.

- `.ts` under `src/` and `tests/`
- `mcp-tv-sync/src/buildArgs.js`, `radarData.js`, and `mcp-tv-sync/test/`

Coverage of `src/` is build, lint and whatever Jest imports: a branch with no test can break and still pass.

## What it does
- **Launch:** copies `git ls-files -co --exclude-standard` to a temp folder, without symlinks or names that look like env or credential files (list in `copied-files.txt`), plus both `node_modules`. Runs under `env -i`, `TZ=UTC`.
- **Sandbox, macOS:** no network at all. No file contents from `/Users`, `/Volumes` or the temp folders, except this run's copy, the node binary and npm. Writes only to the copy.
- **Sandbox, Linux (`jail.sh`):** new namespaces with an empty root. Only `/usr`, a few files of `/etc`, node, npm and the temp copy are mounted. `/proc` is private and read-only. The network is a private loopback. No capabilities.
- **Doctor:** these must fail with the exact error the sandbox gives: reading a dummy secret in the home folder (path and symlink), writing outside the copy, opening a kernel setting for writing (Linux), connecting to `1.1.1.1:443`, to local ports 9 and 54321 and to a live server started outside the sandbox. `http://example.com` must be unreachable.
- **Checks:** Jest and the MCP tests, each with a minimum count (in `inner.sh`; it goes up when tests are added, down only for a deliberate removal), `npm run build`, `npm run lint`, then typecheck and lint of `src`, `scripts` and `tests` against `known-debt.txt` (per file; a file not listed may have no error). After fixing old errors, lower the numbers there.
- **Branch drift:** a changed file listed in `config/shared-files.txt` is named in a NOTE. It does not change the exit code; the Branch Drift workflow will fail the pull request.
- **Evidence:** `~/.cache/verify/gondar/<stamp>-<pid>/` (`run.log`, `build.log`, `tsc.log`, `eslint.json`).

## Not covered
- A real scan, market data, Telegram, D1, TradingView, Google Sheets, any LLM.
- `scripts/`: type and lint errors only, never run.
- The Python base scan and its tests, `mcp-tv-sync/index.js` and `tools.js`, workflows.
- The `stable` branch (Lean Radar, dashboard).
- Sandbox limits on macOS: the profile allows by default. File names and sizes, folders outside those above and most macOS system services stay reachable. This limits accidents; it does not contain hostile code.

Never add real keys to make a step pass, and never raise a number in `known-debt.txt` to get a 0.
