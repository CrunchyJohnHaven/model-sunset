#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadSuite, runArm, summarize, formatReport, openaiCaller, buildRequest } from "../src/migrate.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const USAGE = `Usage: model-migrate --suite FILE [--suite FILE ...] --arms ARMS [--max-usd N] [--out DIR] [--concurrency N] [--dry-run]

ARMS is a comma list of model:mode[:effort], mode = as-is | adapted.
  as-is    sends the app's request unchanged with only the model name swapped
  adapted  drops sampling params, uses max_completion_tokens, sets reasoning_effort if given
Example: --arms gpt-4o-mini:as-is,gpt-6-luna:as-is,gpt-6-luna:adapted:low
Needs OPENAI_API_KEY. Stops making calls once --max-usd (default 5) is spent.`;

const args = process.argv.slice(2);
const opts = { suites: [], arms: null, maxUsd: 5, out: "migrate-results", concurrency: 4, dryRun: false };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "-h" || a === "--help") { console.log(USAGE); process.exit(0); }
  else if (a === "--suite") opts.suites.push(args[++i]);
  else if (a === "--arms") opts.arms = args[++i];
  else if (a === "--max-usd") opts.maxUsd = Number(args[++i]);
  else if (a === "--out") opts.out = args[++i];
  else if (a === "--concurrency") opts.concurrency = Number(args[++i]);
  else if (a === "--dry-run") opts.dryRun = true;
  else { console.error(`unknown argument ${a}\n${USAGE}`); process.exit(64); }
}
if (!opts.suites.length || !opts.arms) { console.error(USAGE); process.exit(64); }

const arms = opts.arms.split(",").map((s) => {
  const [model, mode = "as-is", effort] = s.split(":");
  if (!["as-is", "adapted"].includes(mode)) throw new Error(`bad mode in ${s}`);
  return { model, mode, adapt: effort ? { reasoning_effort: effort } : {}, label: s };
});
const prices = JSON.parse(readFileSync(join(HERE, "..", "data", "prices.json"), "utf8")).models;

async function openDb(suite) {
  if (!suite.db) return null;
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(resolve(suite.dir, suite.db), "utf8"));
  return db;
}

const budget = { spent: 0, max: opts.maxUsd };
const call = opts.dryRun ? null : openaiCaller();
mkdirSync(opts.out, { recursive: true });
const report = [`# Model migration run`, "", `Run at ${new Date().toISOString()}. Budget cap $${opts.maxUsd}.`, ""];
for (const path of opts.suites) {
  const suite = loadSuite(path);
  if (opts.dryRun) {
    for (const arm of arms) console.log(JSON.stringify(buildRequest(suite, arm.model, suite.inputs[0], arm.mode, arm.adapt)).slice(0, 400));
    console.log(`${suite.name}: ${suite.inputs.length} inputs x ${arms.length} arms`);
    continue;
  }
  const ctx = { db: await openDb(suite) };
  const done = [];
  for (const arm of arms) {
    const results = await runArm(suite, arm, { call, prices, ctx, concurrency: opts.concurrency, budget });
    done.push({ ...arm, results, summary: summarize(results) });
    console.error(`${suite.name} ${arm.label}: ${JSON.stringify(done.at(-1).summary)}  spent so far $${budget.spent.toFixed(4)}`);
  }
  const slug = suite.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  writeFileSync(join(opts.out, `${slug}.json`), JSON.stringify({ suite: suite.name, arms: done }, null, 2));
  report.push(formatReport(suite, done), "");
}
if (!opts.dryRun) {
  report.push(`Total spend: $${budget.spent.toFixed(4)}`);
  writeFileSync(join(opts.out, "REPORT.md"), report.join("\n"));
  console.log(report.join("\n"));
}
