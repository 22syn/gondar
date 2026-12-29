// node --test reporter: prints {"passed":n,"skipped":n} (todo counts as skipped). Failures print their name.
export default async function* report(source) {
  let passed = 0;
  let skipped = 0;
  for await (const { type, data } of source) {
    if (type === "test:fail") yield `not ok ${data.name}: ${data.details?.error?.message}\n`;
    if (type !== "test:pass" || data.details?.type === "suite") continue;
    if (data.skip !== undefined || data.todo !== undefined) skipped += 1;
    else passed += 1;
  }
  yield `${JSON.stringify({ passed, skipped })}\n`;
}
