#!/usr/bin/env node
import { scan, formatText, exitCode, loadData, DEFAULT_DATA } from "../src/scan.mjs";

const USAGE = `Usage: model-sunset [path] [--json] [--fail-within DAYS] [--today YYYY-MM-DD] [--data FILE]

Finds LLM model IDs in a codebase that are retired or scheduled to shut down.
Exit codes: 0 ok, 1 something shuts down within --fail-within days, 2 something is already retired.`;

const args = process.argv.slice(2);
const opts = { path: ".", json: false, failWithin: null, today: undefined, data: DEFAULT_DATA };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "-h" || a === "--help") { console.log(USAGE); process.exit(0); }
  else if (a === "--json") opts.json = true;
  else if (a === "--fail-within") opts.failWithin = Number(args[++i]);
  else if (a === "--today") opts.today = args[++i];
  else if (a === "--data") opts.data = args[++i];
  else if (a.startsWith("-")) { console.error(`unknown option ${a}\n${USAGE}`); process.exit(64); }
  else opts.path = a;
}
if (opts.failWithin != null && !Number.isFinite(opts.failWithin)) {
  console.error("--fail-within needs a number of days"); process.exit(64);
}

const result = scan(opts.path, { data: loadData(opts.data), today: opts.today });
console.log(opts.json ? JSON.stringify(result, null, 2) : formatText(result));
// exitCode, not exit(): exit() can cut off piped stdout past 64 KB.
process.exitCode = exitCode(result, opts.failWithin);
