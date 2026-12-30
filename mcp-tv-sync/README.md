# svr-tv-sync MCP

Local stdio MCP server wrapping the repo's TradingView sync. Every tool runs
`npm run tv-sync -- <flags>` in the repo root — identical behavior to a manual
run, using the persistent Chromium profile at
`~/.cache/svr-tv-sync/chromium-profile`. It re-implements no sync logic.

## Tools
| Tool | What it does | Writes to TradingView |
|------|--------------|-----------------------|
| `tv_sync` | Sync the lists (see parameters below) | yes, unless `dryRun` |
| `tv_read_watchlist` | Read the symbols in one list | no |
| `tv_add_symbols` | Add symbols to one list, creating it if missing | yes |
| `tv_remove_symbols` | Remove symbols from one list | yes |
| `tv_screenshot` | Chart image of a symbol, up to 4 timeframes | no |
| `tv_deep_dive` | Chart image plus the symbol's radar state from the repo's result files | no |
| `tv_session_status` | Is the saved TradingView session still logged in | no |

## Prerequisites
- `npm install` in this folder (installs `@modelcontextprotocol/sdk`).
- A logged-in TradingView profile (one-time, from the repo root:
  `npm run tv-sync -- --login`).
- `npm` and `node` must be on the `PATH` of the process that launches this MCP
  server. Note: GUI-launched Claude clients (e.g. Claude Desktop) may not inherit
  your shell `PATH` under nvm/fnm — if `tv_sync` returns a spawn/ENOENT error,
  that's the cause. The Claude Code CLI launched from a normal shell is fine.

## tv_sync parameters
| Param | Maps to | Default |
|-------|---------|---------|
| `dryRun` | `--dry-run` (preview diff, no writes) | false |
| `replace` | `--replace` (remove non-target symbols) | false |
| `headed` | `--headed` (visible browser) | false |
| `watchlist` | `--watchlist "NAME"` (one of the three lists) | all |
| `file` | `--file PATH` (custom symbol file; use with `watchlist`) | — |
| `pruneAfterDays` | `--prune-after-days N` (`0` = off) | 14 |

Watchlist names: `Lean Radar - Breakouts`, `Lean Radar - Near`, `Lean Radar - Creep`.

Outer timeout: `TV_SYNC_TIMEOUT_MS` env (default 35 min). On timeout the child
process is killed (SIGKILL) and the tool returns a clear error instead of hanging.

## Register with Claude Code
The server path must be absolute so it resolves regardless of which directory
you launch Claude from. Run this in the repo root:

```bash
claude mcp add svr-tv-sync --scope project -- \
  node "$(pwd)/mcp-tv-sync/index.js"
```

`--scope project` writes a `.mcp.json` entry scoped to the current project.
Use `--scope user` instead to make it available in every project. Reload Claude
Code after registering so it picks up the new server, then call `tv_sync`.

## Verify (no writes)
Call `tv_sync({ "dryRun": true })` — it reads TradingView and prints the
add/remove diff without changing anything. This should match running
`npm run tv-sync -- --dry-run` by hand.
