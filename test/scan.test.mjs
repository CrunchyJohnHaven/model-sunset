import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { refKind, buildMatcher, classify, scan, exitCode, formatText, loadData, daysBetween } from "../src/scan.mjs";

const data = loadData();

test("retirement data is well formed", () => {
  const ids = new Set();
  for (const m of data.models) {
    assert.ok(m.id && m.provider && m.source && m.replacement, JSON.stringify(m));
    assert.ok(m.shutdown === null || /^\d{4}-\d{2}-\d{2}$/.test(m.shutdown), m.id);
    assert.ok(!ids.has(m.id), `duplicate ${m.id}`);
    ids.add(m.id);
  }
});

test("matcher respects ID boundaries and prefers the longest ID", () => {
  const match = buildMatcher(data.models);
  const ids = (s) => match(s).map((h) => h.model.id);
  assert.deepEqual(ids('model="gpt-4o-mini"'), ["gpt-4o-mini"]);
  assert.deepEqual(ids("model: gpt-4o"), ["gpt-4o"]);
  assert.deepEqual(ids("gpt-4o-2024-08-06"), ["gpt-4o-2024-08-06"]);
  assert.deepEqual(ids("We used gpt-4o."), ["gpt-4o"]);
  assert.deepEqual(ids("gpt-4o-mini-tts"), ["gpt-4o-mini-tts"]);
  // Not in the table: must not fire on a prefix.
  assert.deepEqual(ids("gpt-4o-mini-search-preview-2025-03-11"), []);
  assert.deepEqual(ids("my-gpt-4o"), []);
  assert.deepEqual(ids("claude-opus-4-5-20251101 and o3"), ["claude-opus-4-5-20251101", "o3"]);
  assert.deepEqual(ids("audio3"), []);
});

test("classify computes days to shutdown", () => {
  const m = { shutdown: "2027-01-14" };
  assert.deepEqual(classify(m, "2026-12-14"), { status: "retiring", days: 31 });
  assert.deepEqual(classify(m, "2027-01-14"), { status: "retired", days: 0 });
  assert.equal(classify({ shutdown: null }, "2026-12-14").status, "deprecated");
  assert.equal(daysBetween("2026-12-14", "2026-12-11"), -3);
});

test("scan finds references, skips vendored dirs, and sets exit codes", () => {
  const root = mkdtempSync(join(tmpdir(), "sunset-"));
  writeFileSync(join(root, "app.py"), 'client.chat(model="gpt-4o-mini")\nOTHER = "o3"\n');
  mkdirSync(join(root, "node_modules"));
  writeFileSync(join(root, "node_modules", "x.js"), 'm="gpt-4.1"');
  writeFileSync(join(root, "image.png"), "gpt-4.1");
  const r = scan(root, { data, today: "2026-12-14" });
  assert.equal(r.filesScanned, 1);
  assert.deepEqual(r.findings.map((f) => f.model.id), ["o3", "gpt-4o-mini"]);
  assert.deepEqual(r.findings[1].refs, [{ file: "app.py", line: 1, col: 20, kind: "code" }]);
  assert.equal(exitCode(r, 30), 2);
  const onlyMini = { ...r, findings: r.findings.slice(1) };
  assert.equal(exitCode(onlyMini, 30), 0);
  assert.equal(exitCode(onlyMini, 31), 1);
  assert.match(formatText(r), /RETIRED 2026-12-11/);
});

test("clean repo reports nothing", () => {
  const root = mkdtempSync(join(tmpdir(), "sunset-"));
  writeFileSync(join(root, "a.ts"), 'const m = "claude-sonnet-5-5";');
  const r = scan(root, { data, today: "2026-12-14" });
  assert.equal(r.findings.length, 0);
  assert.equal(exitCode(r, 365), 0);
});

test("docs references are reported but never fail the build", () => {
  assert.equal(refKind("docs/changelog.md"), "docs");
  assert.equal(refKind("CHANGELOG.txt"), "docs");
  assert.equal(refKind("src/app.py"), "code");
  assert.equal(refKind("tests/llms/test_openai.py"), "test");
  assert.equal(refKind("pkg/test_utils.py"), "test");
  assert.equal(refKind("web/src/chat.spec.ts"), "test");
  assert.equal(refKind("deep_agents/benchmark_results/run.json"), "test");
  assert.equal(refKind("src/contest.py"), "code");
  const root = mkdtempSync(join(tmpdir(), "sunset-"));
  writeFileSync(join(root, "README.md"), "We moved off gpt-4 last year.");
  const r = scan(root, { data, today: "2026-12-14" });
  assert.equal(r.findings[0].codeRefs, 0);
  assert.equal(exitCode(r, 30), 0);
});
