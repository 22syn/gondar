// Compares today's type and lint errors with known-debt.txt, by file, error code and message.
// Exit 0: nothing new. Exit 10: new errors. Any other exit: the comparison itself failed.
// node debt.mjs <tsc exit status>          compare
// node debt.mjs <tsc exit status> --print  print the current errors in the known-debt.txt format
import { readFileSync } from "node:fs";
import { relative } from "node:path";

const [tscStatus, mode] = process.argv.slice(2);
const read = (name) => readFileSync(`${process.env.EVIDENCE}/${name}`, "utf8");
const found = new Map(); // "tool file code message" -> where
// The copy's folder differs every run, so it never belongs in a key.
const add = (tool, file, code, message, where) => {
  const key = `${tool} ${file} ${code} ${message.replaceAll(process.cwd(), ".").trim()}`;
  found.set(key, [...(found.get(key) ?? []), where]);
};
for (const line of read("tsc.log").split("\n")) {
  const m = /^(?:(.*?)(?:\((\d+),\d+\))?: )?error (TS\d+): (.*)$/.exec(line);
  if (m) add("tsc", m[1] ?? "-", m[3], m[4], `${m[1] ?? "-"}:${m[2] ?? ""}`);
}
for (const result of JSON.parse(read("eslint.json"))) {
  const file = relative(process.cwd(), result.filePath);
  for (const e of result.messages)
    if (e.severity === 2) add("lint", file, e.ruleId ?? "parse", e.message.split("\n")[0], `${file}:${e.line}`);
}

if (mode === "--print") {
  for (const [key, list] of [...found].sort()) console.log(`${list.length} ${key}`);
  process.exit(0);
}
const known = new Map();
for (const line of readFileSync(new URL("known-debt.txt", import.meta.url), "utf8").split("\n")) {
  const m = /^(\d+) (\S+ \S+ \S+ .*)$/.exec(line);
  if (m) known.set(m[2], Number(m[1]));
}
let failed = false;
if (tscStatus !== "0" && ![...found.keys()].some((k) => k.startsWith("tsc "))) {
  console.log("FAIL typecheck failed with no error line");
  failed = true;
}
for (const [key, list] of found) {
  const allowed = known.get(key) ?? 0;
  if (list.length > allowed) {
    failed = true;
    console.log(`FAIL ${key}: ${list.length} errors, ${allowed} known\n  ${list.join("\n  ")}`);
  }
}
for (const [key, allowed] of known) {
  const now = found.get(key)?.length ?? 0;
  if (now < allowed) console.log(`lower the number in known-debt.txt: ${allowed} -> ${now}: ${key}`);
}
const total = (tool) => [...found].filter(([k]) => k.startsWith(`${tool} `)).reduce((n, [, l]) => n + l.length, 0);
console.log(`typecheck: ${total("tsc")} old errors, lint src+scripts+tests: ${total("lint")} old errors${failed ? "" : ", none new"}`);
process.exit(failed ? 10 : 0);
