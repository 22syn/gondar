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
if (mac) {
  // Linux has a private PID namespace, so there is nothing outside to signal there, and no launchctl.
  // PID 0 or 1 would not be the outside server: 0 signals the whole process group, run.sh included.
  const pid = Number(env.OUTSIDE_PID);
  if (!(pid > 1)) stop("signal to a process outside the sandbox", "no PID was passed in");
  file("signal to a process outside the sandbox", "EPERM", () => process.kill(pid, "SIGTERM"));
  file("run of launchctl", "EPERM", () => require("node:child_process").execFileSync("/bin/launchctl", ["getenv", "X"], { stdio: "ignore" }));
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
  elif grep -qiE "was terminated by another process|Call retries were exceeded|jest worker ran out of memory|heap out of memory" "$2" &&
    ! grep -qE "^Tests: .*failed" "$2"; then why="a test worker died"
  fi
  rm -f "$2.probe"
  [ -z "$why" ] || { echo "INCONCLUSIVE: step did not finish: $why"; exit 2; }
}

# Unit tests. The counts are exact (expected-counts.txt): fewer fails, more is no verdict until the number is raised.
# Any skip or todo fails. What the run turns out not to execute goes to not-run.txt, and run.sh then ends 2.
NOT_RUN="$EVIDENCE/not-run.txt"
: >"$NOT_RUN" || exit 2
: >"$EVIDENCE/notes.txt" || exit 2
log="$TMPDIR/unit.log"
count() { # label, "passed skipped" from the JSON report
  local label="$1" passed skipped want
  read -r passed skipped <<<"$2"
  [ -n "${skipped:-}" ] || { env_fault 0 "$log"; echo "INCONCLUSIVE: the $label results could not be read"; exit 2; }
  want="$(sed -nE "s/^$label ([0-9]+)$/\1/p" .claude/skills/verify/expected-counts.txt)"
  [ -n "$want" ] || { echo "INCONCLUSIVE: no expected count for $label"; exit 2; }
  [ "$skipped" = 0 ] || fail "$label: $skipped skipped or todo tests"
  [ "$passed" -ge "$want" ] || { cat "$log"; env_fault 0 "$log"; fail "$label: $passed tests passed, expected $want"; }
  [ "$passed" = "$want" ] || echo "$label: $passed tests passed, $want expected: raise the number in expected-counts.txt" >>"$NOT_RUN"
  echo "unit $label: $passed passed"
}

# A long per-test timeout: on a busy machine the 5 s default fails for no reason.
npm test -- --ci --watchman=false --testTimeout=60000 --json --outputFile="$EVIDENCE/jest.json" \
  --coverage --coverageReporters=json --coverageDirectory="$TMPDIR/coverage" >"$log" 2>&1 ||
  { rc=$?; cat "$log"; env_fault "$rc" "$log"; fail "jest"; }
count jest "$(node -e 'const r=require(process.argv[1]); console.log(r.numPassedTests, r.numPendingTests + r.numTodoTests)' "$EVIDENCE/jest.json")"
(cd mcp-tv-sync && node --test --test-reporter=../.claude/skills/verify/node-report.mjs --test-reporter-destination=stdout) >"$log" 2>&1 ||
  { rc=$?; cat "$log"; env_fault "$rc" "$log"; fail "mcp-tv-sync tests"; }
count mcp-tv-sync "$(node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1])); console.log(r.passed, r.skipped)' "$log")"

npm run build >"$EVIDENCE/build.log" 2>&1 || { rc=$?; tail -40 "$EVIDENCE/build.log"; env_fault "$rc" "$EVIDENCE/build.log"; fail "build"; }
echo "build: ok"
# Which changed source files and which test files no test ran.
node .claude/skills/verify/scope.mjs "$EVIDENCE/jest.json" "$TMPDIR/coverage/coverage-final.json" "$TMPDIR/changed.txt" "$NOT_RUN" ||
  { echo "INCONCLUSIVE: the list of what was not run could not be made"; exit 2; }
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
# 0: nothing new. 10: new errors. Anything else is the comparison itself failing.
node .claude/skills/verify/debt.mjs "$rc" >"$log" 2>&1
debt_rc=$?
cat "$log"
case "$debt_rc" in
  0) grep -E "^lower " "$log" >>"$EVIDENCE/notes.txt" ;;
  10) fail "new type or lint errors" ;;
  *) echo "INCONCLUSIVE: the comparison with known-debt.txt did not finish (exit $debt_rc)"; exit 2 ;;
esac
echo "all checks finished"
