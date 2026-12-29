// Compares today's type and lint errors, per file, with known-debt.txt. Exit 0: nothing new. Exit 1: more.
// node debt.mjs <tsc exit status>          compare
// node debt.mjs <tsc exit status> --print  print the current counts in the known-debt.txt format
import { readFileSync } from "node:fs";
import { relative } from "node:path";

const [tscStatus, mode] = process.argv.slice(2);
const read = (name) => readFileSync(`${process.env.EVIDENCE}/${name}`, "utf8");
const found = new Map(); // "tool file" -> messages
const add = (tool, file, message) => {
  const key = `${tool} ${file}`;
  found.set(key, [...(found.get(key) ?? []), message]);
};
for (const line of read("tsc.log").split("\n")) {
  const m = /^(.*?)(?:\(\d+,\d+\))?: error TS\d+|^error TS\d+/.exec(line);
  if (m) add("tsc", m[1] ?? "-", line);
}
for (const result of JSON.parse(read("eslint.json"))) {
  const file = relative(process.cwd(), result.filePath);
  for (const e of result.messages) if (e.severity === 2) add("lint", file, `${file}:${e.line} ${e.ruleId ?? ""} ${e.message}`);
}

if (mode === "--print") {
  for (const [key, list] of [...found].sort()) console.log(`${list.length} ${key}`);
  process.exit(0);
}
const known = new Map();
for (const line of readFileSync(new URL("known-debt.txt", import.meta.url), "utf8").split("\n")) {
  const m = /^(\d+) (\S+ \S+)$/.exec(line);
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
const total = (tool) => [...found].filter(([k]) => k.startsWith(`${tool} `)).reduce((n, [, l]) => n + l.length, 0);
console.log(`typecheck: ${total("tsc")} old errors, lint src+scripts+tests: ${total("lint")} old errors${failed ? "" : ", none new"}`);
process.exit(failed ? 1 : 0);
