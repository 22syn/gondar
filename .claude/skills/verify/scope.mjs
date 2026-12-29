// After jest and the build, inside the sandbox: names what this run did not execute.
// scope.mjs <jest.json> <coverage-final.json> <changed files, one per line> <out file, appended>
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const [jestFile, coverageFile, changedFile, out] = process.argv.slice(2);
const local = (p) => relative(process.cwd(), p);
const ran = new Set(JSON.parse(readFileSync(jestFile, "utf8")).testResults.map((r) => local(r.name)));
const coverage = new Map(Object.entries(JSON.parse(readFileSync(coverageFile, "utf8"))).map(([f, v]) => [local(f), v]));
const skip = (name) => ["node_modules", "dist", ".git"].includes(name);
const files = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    skip(e.name) ? [] : e.isDirectory() ? files(join(dir, e.name)) : [local(join(dir, e.name))],
  );

// node --test runs mcp-tv-sync/test/ and *.test.js under it.
const byNode = (f) => /^mcp-tv-sync\/(test\/.*|.*[._-]test)\.[cm]?js$/.test(f);
const notRun = files(".")
  .filter((f) => /[._-](test|spec)\.[cm]?[jt]sx?$/.test(f) && !ran.has(f) && !byNode(f))
  .map((f) => `${f} (a test file that was not run)`);

// A file with no runtime code is fully decided by tsc.
const typeOnly = (f) => {
  const js = join("dist", relative("src", f)).replace(/\.ts$/, ".js");
  return existsSync(js) && readFileSync(js, "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "").trim() === "export {};";
};
// Loading a module runs its top-level lines, so a file with functions counts only when a test calls one.
const exercised = (file) => {
  const calls = Object.values(file.f);
  return (calls.length ? calls : Object.values(file.s)).some((n) => n > 0);
};
for (const f of readFileSync(changedFile, "utf8").split("\n")) {
  if (!/^src\/.*\.ts$/.test(f) || !existsSync(f) || typeOnly(f)) continue;
  const file = coverage.get(f);
  if (!file || !exercised(file)) notRun.push(`${f} (no test runs its code)`);
}
if (notRun.length) appendFileSync(out, `${notRun.join("\n")}\n`);
