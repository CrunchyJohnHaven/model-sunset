import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { loadSuite, buildRequest, grade, stripFences, costUsd, runArm, summarize, formatReport, render } from "../src/migrate.mjs";

const mem0 = loadSuite("suites/mem0-facts.json");
const routing = loadSuite("suites/support-routing.json");
const sql = loadSuite("suites/text-to-sql.json");
const db = new DatabaseSync(":memory:");
db.exec(readFileSync("suites/store.sql", "utf8"));
const prices = JSON.parse(readFileSync("data/prices.json", "utf8")).models;

test("render fills variables and rejects missing ones", () => {
  assert.equal(render("a {{x}} b", { x: 1 }), "a 1 b");
  assert.throws(() => render("{{y}}", {}), /y missing/);
});

test("as-is swaps only the model; adapted drops sampling params and renames max_tokens", () => {
  const input = mem0.inputs[0];
  const asIs = buildRequest(mem0, "gpt-6-luna", input, "as-is");
  assert.equal(asIs.model, "gpt-6-luna");
  assert.equal(asIs.temperature, 0.1);
  assert.equal(asIs.max_tokens, 2000);
  const adapted = buildRequest(mem0, "gpt-6-luna", input, "adapted", { reasoning_effort: "none" });
  assert.equal(adapted.temperature, undefined);
  assert.equal(adapted.top_p, undefined);
  assert.equal(adapted.max_tokens, undefined);
  assert.equal(adapted.max_completion_tokens, 2000);
  assert.equal(adapted.reasoning_effort, "none");
  assert.deepEqual(adapted.response_format, { type: "json_object" });
  assert.equal(mem0.params.temperature, 0.1, "suite params must not be mutated");
});

test("mem0 system prompt is the real one with a fixed date", () => {
  assert.match(mem0.system, /Personal Information Organizer/);
  assert.match(mem0.system, /Today's date is 2026-12-15/);
  assert.match(mem0.system, /\{"facts" : \[\]\}/);
});

test("json grading: parse, fences, coverage and exclusions", () => {
  const veg = mem0.inputs.find((i) => i.id === "vegetarian");
  assert.equal(grade(mem0, veg, '{"facts": ["Is vegetarian", "Allergic to peanuts"]}').pass, true);
  assert.equal(grade(mem0, veg, '```json\n{"facts": ["Is vegetarian", "Allergic to peanuts"]}\n```').pass, true);
  const miss = grade(mem0, veg, '{"facts": ["Is vegetarian"]}');
  assert.equal(miss.pass, false);
  assert.match(miss.failures.join(), /missing: peanut/);
  const bad = grade(mem0, veg, "Sure! Here are the facts");
  assert.equal(bad.pass, false);
  assert.equal(bad.failures.length, 1, "only the parse failure is reported");
  const leak = mem0.inputs.find((i) => i.id === "assistant-only-info");
  assert.equal(grade(mem0, leak, '{"facts": ["Likes Inception"]}').pass, false);
  assert.equal(grade(mem0, leak, '{"facts": ["Looking for a movie for tonight"]}').pass, true);
  assert.equal(stripFences("```\nx\n```"), "x");
});

test("label grading is exact after trimming and lowercasing", () => {
  const t = routing.inputs[0];
  assert.equal(grade(routing, t, " Billing\n").pass, true);
  assert.equal(grade(routing, t, "billing.").pass, false);
  assert.equal(grade(routing, t, "").pass, false);
});

test("sql grading runs both queries and compares rows, ignoring column names and order", () => {
  const q9 = sql.inputs.find((i) => i.id === "q09");
  const ctx = { db };
  assert.equal(grade(sql, q9, "SELECT COUNT(o.id) AS n, c.name FROM orders o JOIN customers c ON c.id=o.customer_id GROUP BY c.name", ctx).pass, true);
  assert.equal(grade(sql, q9, "```sql\nSELECT c.name, COUNT(*) FROM customers c JOIN orders o ON o.customer_id=c.id GROUP BY c.id;\n```", ctx).pass, true);
  assert.equal(grade(sql, q9, "SELECT name, 1 FROM customers", ctx).pass, false);
  assert.match(grade(sql, q9, "SELEC nonsense", ctx).failures.join(), /SQL error/);
});

test("every reference answer passes its own suite", () => {
  for (const i of sql.inputs) assert.equal(grade(sql, i, i.checks[0].gold, { db }).pass, true, i.id);
  for (const i of routing.inputs) assert.equal(grade(routing, i, i.checks[0].value).pass, true, i.id);
});

test("cost uses cached and reasoning-inclusive completion tokens", () => {
  const usage = { prompt_tokens: 1000, completion_tokens: 500, prompt_tokens_details: { cached_tokens: 200 } };
  assert.equal(costUsd(prices, "gpt-6-luna", usage), (800 * 0.1 + 200 * 0.01 + 500 * 0.5) / 1e6);
  assert.equal(costUsd(prices, "unknown-model", usage), null);
});

test("runArm grades outputs, records API errors, and stops at the budget", async () => {
  const labels = Object.fromEntries(routing.inputs.map((i) => [i.vars.ticket, i.checks[0].value]));
  const call = async (body) => {
    if ("temperature" in body && body.model === "gpt-6-luna") return { ok: false, status: 400, ms: 5, error: "Unsupported parameter: temperature" };
    return { ok: true, ms: 10, text: labels[body.messages[1].content], usage: { prompt_tokens: 100, completion_tokens: 2 } };
  };
  const old = await runArm(routing, { model: "gpt-4o-mini", mode: "as-is" }, { call, prices });
  assert.equal(summarize(old).passed, 24);
  const swapped = summarize(await runArm(routing, { model: "gpt-6-luna", mode: "as-is" }, { call, prices }));
  assert.equal(swapped.apiErrors, 24);
  assert.match(swapped.firstApiError, /temperature/);
  const budget = { spent: 0, max: 0.00005 };
  const capped = await runArm(routing, { model: "gpt-4o-mini", mode: "as-is" }, { call, prices, budget, concurrency: 1 });
  assert.ok(capped.some((r) => r.skipped === "budget"));
  assert.ok(budget.spent < 0.0001);
  const md = formatReport(routing, [{ model: "gpt-6-luna", mode: "as-is", results: [], summary: swapped }]);
  assert.match(md, /First API error for gpt-6-luna:as-is/);
  const two = formatReport(routing, [
    { model: "gpt-6-luna", mode: "adapted", adapt: {}, results: [], summary: swapped },
    { model: "gpt-6-luna", mode: "adapted", adapt: { reasoning_effort: "none" }, results: [], summary: swapped },
  ]);
  assert.match(two, /\| gpt-6-luna:adapted \|/);
  assert.match(two, /\| gpt-6-luna:adapted:none \|/);
});
