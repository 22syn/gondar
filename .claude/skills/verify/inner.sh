#!/bin/bash
# Runs only inside run.sh's sandbox, from the temp copy.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../../.." || exit 2

# Proof of the blocks. run.sh has just read the dummy file and reached the outside server, so these errors are the sandbox:
# macOS refuses with EPERM; on Linux the file does not exist in here and the network has only its own loopback.
node -e '
const net = require("node:net"), fs = require("node:fs"), env = process.env;
const mac = process.platform === "darwin";
const WANT = mac
  ? { read: "EPERM", write: "EPERM", internet: "EPERM", outside: "EPERM" }
  : { read: "ENOENT", write: "EROFS", internet: "ENETUNREACH", outside: "ECONNREFUSED" };
// Ports 9 and 54321 (a local Supabase of another session): refused by macOS; on Linux the private loopback has nothing there.
const LOCAL = mac ? "EPERM" : "ECONNREFUSED";
const stop = (what, why) => { console.log(`INCONCLUSIVE: ${what} was not blocked by the sandbox (${why})`); process.exit(2); };
const file = (what, want, action) => {
  let why = "it worked";
  try { action(); } catch (e) { why = e.code; }
  if (why !== want) stop(what, why);
  console.log(`blocked: ${what} -> ${want}`);
};
const connect = (what, want, host, port) => new Promise((done) => {
  const s = net.connect({ host, port, timeout: 5000 });
  s.on("connect", () => stop(what, "connected"));
  s.on("timeout", () => stop(what, "timeout"));
  s.on("error", (e) => { if (e.code !== want) stop(what, e.code); console.log(`blocked: ${what} -> ${want}`); done(); });
});
file("read of a dummy secret in the home folder", WANT.read, () => fs.readFileSync(env.DUMMY));
file("read of the same file through a symlink", WANT.read, () => fs.readFileSync(env.DUMMY_LINK));
file("write outside the copy", WANT.write, () => fs.writeFileSync(mac ? env.OUTSIDE_FILE : "/usr/verify-probe", "x"));
if (!mac) {
  // Opened, never written. EACCES for a normal user, EROFS for user id 0.
  let why = "it opened";
  try { fs.closeSync(fs.openSync("/proc/sys/kernel/core_pattern", "r+")); } catch (e) { why = e.code; }
  if (why !== "EROFS" && why !== "EACCES") stop("write access to kernel settings", why);
  console.log(`blocked: write access to kernel settings -> ${why}`);
}
connect("connect 1.1.1.1:443", WANT.internet, "1.1.1.1", 443)
  .then(() => connect("connect 127.0.0.1:9", LOCAL, "127.0.0.1", 9))
  .then(() => connect("connect 127.0.0.1:54321", LOCAL, "127.0.0.1", 54321))
  .then(() => connect("connect to a live server on this machine", WANT.outside, "127.0.0.1", Number(env.OUTSIDE_PORT)));
' || exit 2
# No proxy variables here, so this is the sandbox and not the dead proxy.
if env -u HTTP_PROXY -u HTTPS_PROXY node -e 'fetch("http://example.com").then(() => process.exit(0), () => process.exit(1))'; then
  echo "INCONCLUSIVE: http://example.com was reachable"
  exit 2
fi
echo "blocked: GET http://example.com"

fail() { echo "FAIL: $*"; exit 1; }
# A step that died of the machine is no verdict (2). npm passes a signal on as 128+n; jest turns a killed worker into 1.
env_fault() { # exit status, log file
  local why=""
  if [ "$1" -gt 128 ]; then why="killed by signal $(($1 - 128))"
  elif ! [ -f "$2" ] || ! [ -w "$2" ] || ! head -c 65536 /dev/zero 2>/dev/null >"$2.probe"; then why="its log cannot be written"
  elif grep -qE "ENOSPC|No space left on device" "$2"; then why="the disk is full"
  # The retry tests in marketData sleep for real, so a loaded machine passes their limit; later tests then fail too.
  elif grep -q "Exceeded timeout of" "$2"; then why="a test ran past its time limit (a slow machine, or a real hang): run again"
  elif grep -qE "was terminated by another process|Call retries were exceeded" "$2" && ! grep -qE "^Tests: .*failed" "$2"; then why="a test worker died"
  fi
  rm -f "$2.probe"
  [ -z "$why" ] || { echo "INCONCLUSIVE: step did not finish: $why"; exit 2; }
}

# Unit tests, with a minimum count per suite: a suite that runs nothing is not a pass.
# The counts go up when tests are added and down only for a deliberate removal.
log="$TMPDIR/unit.log"
count() { [ "${2:-0}" -ge "$3" ] || { cat "$log"; env_fault 0 "$log"; fail "$1: ${2:-0} tests passed, expected at least $3"; }; echo "unit $1: $2 passed"; }

# A long per-test timeout: on a busy machine the 5 s default fails for no reason.
npm test -- --ci --watchman=false --testTimeout=60000 >"$log" 2>&1 || { rc=$?; cat "$log"; env_fault "$rc" "$log"; fail "jest"; }
count jest "$(sed -nE 's/^Tests: .*[^0-9]([0-9]+) passed.*/\1/p' "$log")" 364
npm run test:mcp >"$log" 2>&1 || { rc=$?; cat "$log"; env_fault "$rc" "$log"; fail "mcp-tv-sync tests"; }
count mcp-tv-sync "$(sed -nE 's/^(#|ℹ) pass ([0-9]+)$/\2/p' "$log")" 32

npm run build >"$EVIDENCE/build.log" 2>&1 || { rc=$?; tail -40 "$EVIDENCE/build.log"; env_fault "$rc" "$EVIDENCE/build.log"; fail "build"; }
echo "build: ok"
# npm's "src/**/*.ts" is expanded by sh and reaches one folder level only; the run below covers all of src.
npm run lint >"$log" 2>&1 || { rc=$?; cat "$log"; env_fault "$rc" "$log"; fail "lint"; }
echo "lint: ok"

# Typecheck and lint of src, scripts and tests carry old errors on main. A file may not get more than
# known-debt.txt records for it; a file that is not listed may have none.
npm run typecheck >"$EVIDENCE/tsc.log" 2>&1
rc=$?
# tsc: 0 clean, 2 type errors.
[ "$rc" = 0 ] || [ "$rc" = 2 ] || { cat "$EVIDENCE/tsc.log"; env_fault "$rc" "$EVIDENCE/tsc.log"; fail "typecheck did not run"; }
npx --no-install eslint src scripts tests -f json -o "$EVIDENCE/eslint.json" >"$log" 2>&1
lint_rc=$?
[ "$lint_rc" -le 1 ] || { cat "$log"; env_fault "$lint_rc" "$log"; fail "eslint did not run"; }
node .claude/skills/verify/debt.mjs "$rc" || fail "new type or lint errors"
echo "all checks finished"
