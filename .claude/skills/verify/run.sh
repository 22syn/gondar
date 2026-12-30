#!/bin/bash
# Verifies what can run with no network and no keys, in an isolated copy.
# Exit 0 VERIFIED (that scope only), 1 NOT VERIFIED, 2 INCONCLUSIVE (blocker printed).
set -uo pipefail

inconclusive() { echo "INCONCLUSIVE: $*"; exit 2; }

ROOT="$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)" || inconclusive "not a git checkout"
NODE="$(command -v node)" || inconclusive "node is not installed"
NODE_REAL="$("$NODE" -p 'require("fs").realpathSync(process.execPath)')" || inconclusive "node does not run"
OS="$(uname -s)"
case "$OS" in
  Darwin)
    command -v sandbox-exec >/dev/null || inconclusive "sandbox-exec is missing; no proven network block"
    TMP_BASE=/private/tmp
    CLONE=(cp -Rc)
    ;;
  Linux)
    export PATH="$PATH:/usr/sbin:/sbin"
    for t in unshare setpriv mount findmnt pivot_root; do
      command -v "$t" >/dev/null || inconclusive "$t is missing (util-linux); no proven network block"
    done
    # Without a user namespace this needs real root. Neither available: no block, so no verdict.
    NS=(--net --mount --pid --ipc --uts --fork --kill-child)
    if unshare --user --map-root-user "${NS[@]}" mount -t proc proc /proc 2>/dev/null; then
      NS=(--user --map-root-user "${NS[@]}")
    elif ! unshare "${NS[@]}" mount -t proc proc /proc 2>/dev/null; then
      inconclusive "this machine does not allow namespaces with a private /proc; no proven network block"
    fi
    TMP_BASE=/tmp
    CLONE=(cp -R --reflink=auto)
    ;;
  *) inconclusive "no sandbox for $OS" ;;
esac
for p in "$ROOT" "$ROOT/mcp-tv-sync"; do
  [ -d "$p/node_modules" ] || inconclusive "node_modules is missing; run npm ci in $p"
  (cd "$p" && npm ls --all >/dev/null 2>&1) ||
    inconclusive "node_modules does not match package.json; run npm ci in $p"
done
EVIDENCE="$HOME/.cache/verify/gondar/$(date +%Y-%m-%d-%H%M%S)-$$"

# Short path on purpose: tsx puts a unix socket under TMPDIR (104-character limit).
WORK="$(mktemp -d "$TMP_BASE/vf.XXXXXX")" || inconclusive "cannot create a temp folder"
cleanup() { rm -rf "${WORK:?}"; }
DUMMY="$EVIDENCE/dummy-secret.txt"
trap 'cleanup; rm -f "$DUMMY"' EXIT
trap 'exit 2' INT TERM
mkdir -p "$WORK/app" "$WORK/home" "$WORK/tmp" "$WORK/evidence" "$EVIDENCE" || inconclusive "cannot create folders"

# A pass says nothing about code the run never executes: a change there is never VERIFIED (see SKILL.md).
COVERED='^(src/.*\.ts|tests/.*\.test\.ts|mcp-tv-sync/(src/(buildArgs|radarData)\.js|test/.*\.js))$'
# .gitignore only decides what is copied: a file the run needs and no longer gets makes it fail.
NOT_CODE='^(docs/.*\.(md|json|csv|txt|html|pdf|png|jpg|svg)$|\.claude/skills/|\.gitignore$)|^\.claude/.*\.md$|^[^/]+\.md$|(^|/)(README|CLAUDE|AGENTS)\.md$'
# Changed since the merge base, plus uncommitted and untracked files, taken now so it matches the copy below.
uncovered_changes() {
  local ref=origin/main base changed
  git -C "$ROOT" rev-parse -q --verify "$ref" >/dev/null || ref=main
  base="$(git -C "$ROOT" merge-base HEAD "$ref")" || return 1
  changed="$(git -C "$ROOT" -c core.quotepath=false diff --no-renames --name-only "$base" &&
    git -C "$ROOT" -c core.quotepath=false ls-files -o --exclude-standard)" || return 1
  printf '%s\n' "$changed" >"$WORK/tmp/changed.txt"
  printf '%s\n' "$changed" | grep . | grep -Ev "$NOT_CODE" | grep -Ev "$COVERED"
  return 0
}
UNCOVERED="$(uncovered_changes)" || UNCOVERED="(no merge base with origin/main or main, so the changed files are unknown. In a shallow or single-branch clone: git fetch --unshallow origin; git fetch origin main:refs/remotes/origin/main)"
# Files git was told not to look at would be copied and run without being reported.
# Captured first: under pipefail `git ... | grep -q` fails when grep closes the pipe early, and the match is lost.
FLAGS="$(git -C "$ROOT" ls-files -v)" || inconclusive "git ls-files failed"
if grep -qE '^([a-z]|S) ' <<<"$FLAGS"; then UNCOVERED="(git ignores changes in some files: see git ls-files -v)"; fi

# What this run is judged against. A change to it is printed with the result, so a lowered bar is seen.
baseline_changes() {
  local ref=origin/main base
  git -C "$ROOT" rev-parse -q --verify "$ref" >/dev/null || ref=main
  base="$(git -C "$ROOT" merge-base HEAD "$ref" 2>/dev/null)" || return 0
  for f in .claude/skills/verify/known-debt.txt .claude/skills/verify/expected-counts.txt; do
    if ! git -C "$ROOT" cat-file -e "$base:$f" 2>/dev/null; then
      echo "$f is new on this branch ($(grep -cvE '^(#|$)' "$ROOT/$f" 2>/dev/null) entries)"
    elif ! git -C "$ROOT" diff --quiet "$base" -- "$f"; then
      echo "$f changed:"
      git -C "$ROOT" diff -U0 "$base" -- "$f" | grep -E '^[-+][^-+]' | head -30 | sed 's/^/  /'
    fi
  done
}
BASELINE="$(baseline_changes)"

# Files the Branch Drift workflow compares with stable. A note only: stable may not be fetched here.
SHARED="$({ git -C "$ROOT" diff --name-only "$(git -C "$ROOT" merge-base HEAD origin/main 2>/dev/null || echo HEAD)"; } 2>/dev/null |
  grep -Fxf <(grep -vE '^(#|$)' "$ROOT/config/shared-files.txt" 2>/dev/null))"

# Env and credential names, matched on every part of the path, in any letter case.
secret_like() {
  local part rest="$1/" found=1
  shopt -s nocasematch
  while [ -n "$rest" ]; do
    part="${rest%%/*}"
    rest="${rest#*/}"
    case "$part" in
      .env*|*.env|*.env.*|env|.dev.vars*|.infisical-token*|.netrc|.npmrc|*.pem|*.key|*.p12|id_rsa*|id_ed25519*|*service[-_]account*.json|*serviceaccount.json|watchlist-sources.json|*cookies*.json|*session.json|*.local.json) found=0 ;;
    esac
  done
  shopt -u nocasematch
  return $found
}
note_uncovered() { UNCOVERED="${UNCOVERED:+$UNCOVERED
}$1"; }
# Tracked and untracked-but-not-ignored regular files only: no symlinks, nothing that looks like a secret.
(cd "$ROOT" && git ls-files -co --exclude-standard -z | while IFS= read -r -d '' f; do
  if [ -f "$f" ] && [ ! -L "$f" ] && ! secret_like "$f"; then printf '%s\0' "$f"; fi
done | COPYFILE_DISABLE=1 tar --null -T - -cf - | tar -xf - -C "$WORK/app") || inconclusive "copy to temp folder failed"
(cd "$WORK/app" && find . ! -type d -print | sort) >"$EVIDENCE/copied-files.txt"
[ -z "$(find "$WORK/app" -type l -print)" ] || inconclusive "the copy contains a symlink"
# A changed file that did not reach the copy (deleted, a symlink, a name that looks secret) is not checked.
# A test file left out that way is named even when unchanged.
touch "$WORK/tmp/changed.txt"
while IFS= read -r f; do
  if [ -n "$f" ] && [ ! -f "$WORK/app/$f" ] && ! grep -qE "$NOT_CODE" <<<"$f"; then note_uncovered "$f (not in the copy)"; fi
done <"$WORK/tmp/changed.txt"
while IFS= read -r f; do
  if grep -qE '(^tests/|[._-](test|spec)\.)' <<<"$f" && secret_like "$f"; then note_uncovered "$f (a test left out of the copy by its name)"; fi
done <<<"$(git -C "$ROOT" -c core.quotepath=false ls-files -co --exclude-standard)"
# Installed packages, for the root and for the MCP sub-package.
for d in "$ROOT/node_modules" "$ROOT/mcp-tv-sync/node_modules"; do
  [ -d "$d" ] || continue
  to="$WORK/app/${d#"$ROOT"/}"
  mkdir -p "$to" && { "${CLONE[@]}" "$d/." "$to/" 2>/dev/null || cp -R "$d/." "$to/"; } || inconclusive "cannot copy $d"
done

# A made-up secret in the home folder. It is readable here, so a refusal inside is the sandbox.
echo "dummy, not a real secret" >"$DUMMY" && grep -q dummy "$DUMMY" || inconclusive "cannot write the dummy secret"
ln -s "$DUMMY" "$WORK/tmp/dummy-link" || inconclusive "cannot create the dummy symlink"

# A live server outside the sandbox: reachable here, so a refusal inside is the sandbox and not an offline machine.
# It ends by itself when this script ends.
"$NODE" -e '
const parent = process.ppid;
setInterval(() => { if (process.ppid !== parent) process.exit(); }, 300);
const s = require("node:net").createServer((c) => c.end()).listen(0, "127.0.0.1", () => console.log(s.address().port));
' >"$WORK/listener" &
OUTSIDE_PID=$!
for _ in $(seq 1 50); do
  [ -s "$WORK/listener" ] && break
  sleep 0.1
done
OUTSIDE_PORT="$(cat "$WORK/listener")"
"$NODE" -e '
require("node:net").connect(Number(process.argv[1]), "127.0.0.1").on("connect", () => process.exit(0)).on("error", () => process.exit(1));
' "$OUTSIDE_PORT" || inconclusive "the test server outside the sandbox is not reachable"

# macOS. Later rules win.
PROFILE="(version 1)
(allow default)
(deny network-outbound)
(deny network-bind)
(allow network-outbound network-bind (subpath \"$WORK\"))
(deny file-read-data (subpath \"/Users\") (subpath \"/Volumes\") (subpath \"/private/tmp\") (subpath \"/private/var/folders\"))
(deny file-write*)
(allow file-read-data (literal \"$NODE_REAL\") (subpath \"${NODE_REAL%/bin/*}/lib/node_modules/npm\"))
(allow file-read-data file-write* (subpath \"$WORK\"))
(allow file-write* (subpath \"/dev\"))
(deny mach-lookup (global-name \"com.apple.SecurityServer\") (global-name \"com.apple.securityd.xpc\") (global-name \"com.apple.pasteboard.1\"))
(deny signal)
(allow signal (target same-sandbox))
(deny lsopen)
(deny appleevent-send)
(deny process-exec (literal \"/bin/launchctl\"))"

# Started from the temp folder: the caller's folder is unreadable inside.
if [ "$OS" = Darwin ]; then
  BOX=(sandbox-exec -p "$PROFILE")
else
  # Node outside /usr (nvm, /opt): only the binary and npm, because the folder above can hold anything (~/.local).
  FOLDERS=()
  case "$NODE_REAL" in
    /usr/*) ;;
    /*/bin/node)
      NPM="${NODE_REAL%/bin/node}/lib/node_modules/npm"
      [ -d "$NPM" ] || inconclusive "npm is not next to node: $NPM"
      FOLDERS+=("$NODE_REAL" "$NPM")
      ;;
    *) inconclusive "node is in an unsupported place: $NODE_REAL" ;;
  esac
  BOX=(unshare "${NS[@]}" /bin/bash "$ROOT/.claude/skills/verify/jail.sh" "$WORK" ${FOLDERS[@]+"${FOLDERS[@]}"} --)
fi
(cd "$WORK/app" && "${BOX[@]}" env -i \
  PATH="$(dirname "$NODE"):$(dirname "$NODE_REAL"):/usr/bin:/bin" HOME="$WORK/home" TMPDIR="$WORK/tmp" TZ=UTC LANG=en_US.UTF-8 \
  EVIDENCE="$WORK/evidence" NO_COLOR=1 CI=true \
  OUTSIDE_PORT="$OUTSIDE_PORT" OUTSIDE_PID="$OUTSIDE_PID" OUTSIDE_FILE="$EVIDENCE/write-probe" DUMMY="$DUMMY" DUMMY_LINK="$WORK/tmp/dummy-link" \
  HTTP_PROXY=http://127.0.0.1:9 HTTPS_PROXY=http://127.0.0.1:9 NO_PROXY=localhost,127.0.0.1 \
  /bin/bash "$WORK/app/.claude/skills/verify/inner.sh") 2>&1 </dev/null | tee "$EVIDENCE/run.log"
code=${PIPESTATUS[0]}

# Exit 0 alone proves nothing: inner.sh prints this line only after its last check.
if [ "$code" = 0 ] && ! grep -qx "all checks finished" "$EVIDENCE/run.log"; then
  echo "exit 0 without reaching the last check"
  code=3
fi
for f in build.log tsc.log eslint.json not-run.txt notes.txt jest.json; do
  if [ -f "$WORK/evidence/$f" ] && [ ! -L "$WORK/evidence/$f" ]; then cp "$WORK/evidence/$f" "$EVIDENCE/"; fi
done
if [ -n "$SHARED" ]; then
  echo "NOTE: also kept on the stable branch (config/shared-files.txt); a pull request fails Branch Drift until ported there:"
  printf '%s\n' "$SHARED"
fi
if [ -f "$EVIDENCE/not-run.txt" ]; then
  while IFS= read -r f; do [ -z "$f" ] || note_uncovered "$f"; done <"$EVIDENCE/not-run.txt"
elif [ "$code" = 0 ]; then
  echo "the list of what was not run is missing"
  code=3
fi
if [ -n "$BASELINE" ]; then
  echo "BASELINE CHANGED on this branch. Read these lines before trusting the result:"
  printf '%s\n' "$BASELINE"
fi
if [ -s "$EVIDENCE/notes.txt" ]; then cat "$EVIDENCE/notes.txt"; fi
if [ "$code" = 0 ] && [ -n "$UNCOVERED" ]; then
  UNCOVERED="$(printf '%s\n' "$UNCOVERED" | sort -u)"
  echo "not covered by this run ($(printf '%s\n' "$UNCOVERED" | wc -l | tr -d ' ')):"
  printf '%s\n' "$UNCOVERED" | head -20
  code=3
fi
case "$code" in
  0) verdict="VERIFIED (only what runs with no network and no keys)${BASELINE:+, against a baseline changed on this branch}"
     echo "INCONCLUSIVE, not run: the scan, Telegram, D1, TradingView sync, Google Sheets, scripts/ (type and lint only) and the Python base scan."
     echo "Blocker: they need the network and real keys." ;;
  1) verdict="NOT VERIFIED" ;;
  *) verdict="INCONCLUSIVE: exit $code (see the lines above)"; code=2 ;;
esac
echo "evidence: $EVIDENCE"
echo "$verdict"
exit "$code"
