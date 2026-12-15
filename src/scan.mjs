// model-sunset: find LLM model IDs in a codebase that are retired or about to be.
// Zero dependencies. Data: ../data/retirements.json (hand-built from official provider pages).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DATA = join(HERE, "..", "data", "retirements.json");

const SKIP_DIRS = new Set([
  ".git", "node_modules", ".venv", "venv", "env", "__pycache__", "dist", "build",
  ".next", ".nuxt", "out", "target", "vendor", ".tox", ".mypy_cache", ".pytest_cache",
  "coverage", ".cache", "site-packages",
]);
const TEXT_EXT = new Set([
  ".py", ".ipynb", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".go", ".rb", ".java",
  ".kt", ".cs", ".php", ".rs", ".swift", ".scala", ".ex", ".exs", ".sh", ".yaml", ".yml",
  ".json", ".toml", ".ini", ".cfg", ".env", ".md", ".txt", ".sql", ".tf", ".vue", ".svelte",
]);
const MAX_BYTES = 2_000_000;
const DOC_EXT = new Set([".md", ".txt"]);

// Docs, changelogs, tests and recorded results mention old models without breaking production;
// code and config are what fail at shutdown.
export function refKind(file) {
  if (DOC_EXT.has(extname(file).toLowerCase()) || /(^|\/)(docs?|changelog)/i.test(file)) return "docs";
  if (/(^|\/)(tests?|__tests__|spec|evals?|benchmarks?|benchmark_results|fixtures)\//i.test(file) ||
      /(^|\/)test_[^/]*$|[._-](test|spec)\.[a-z]+$/i.test(file)) return "test";
  return "code";
}
// Characters that can be part of a model ID. A match must not touch one on either side,
// so "gpt-4o" does not fire inside "gpt-4o-mini" or "gpt-4o-2024-08-06".
const ID_CHAR = /[A-Za-z0-9._-]/;

export function loadData(path = DEFAULT_DATA) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// One regex with longest IDs first; boundaries checked by hand (no lookbehind portability issues).
export function buildMatcher(models) {
  const ids = [...new Set(models.map((m) => m.id))].sort((a, b) => b.length - a.length);
  const byId = new Map(models.map((m) => [m.id, m]));
  const re = new RegExp(ids.map(escapeRe).join("|"), "g");
  return (line) => {
    const hits = [];
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(line))) {
      const before = line[m.index - 1];
      const after = line[m.index + m[0].length];
      const okBefore = before === undefined || !ID_CHAR.test(before);
      // Allow a trailing "." only when it ends a sentence (not followed by an ID char).
      const okAfter =
        after === undefined || !ID_CHAR.test(after) ||
        (after === "." && !ID_CHAR.test(line[m.index + m[0].length + 1] ?? " "));
      if (okBefore && okAfter) hits.push({ model: byId.get(m[0]), col: m.index + 1 });
      else re.lastIndex = m.index + 1; // retry from next char so a longer/shorter ID can still match
    }
    return hits;
  };
}

function* walk(root, dir = root) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) yield* walk(root, p);
    } else if (e.isFile()) {
      const ext = extname(e.name).toLowerCase();
      if (TEXT_EXT.has(ext) || e.name === "Dockerfile" || e.name.startsWith(".env")) yield p;
    }
  }
}

export function daysBetween(fromIso, toIso) {
  return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 86_400_000);
}

export function classify(model, today) {
  if (!model.shutdown) return { status: "deprecated", days: null };
  const days = daysBetween(today, model.shutdown);
  return { status: days <= 0 ? "retired" : "retiring", days };
}

export function scan(root, { data = loadData(), today = new Date().toISOString().slice(0, 10) } = {}) {
  const match = buildMatcher(data.models);
  const found = new Map(); // id -> { model, status, days, refs: [] }
  let files = 0;
  for (const file of walk(root)) {
    let st;
    try {
      st = statSync(file);
    } catch {
      continue;
    }
    if (st.size > MAX_BYTES) continue;
    files++;
    const lines = readFileSync(file, "utf8").split(/\r?\n/);
    lines.forEach((line, i) => {
      for (const h of match(line)) {
        const key = h.model.id;
        if (!found.has(key)) found.set(key, { model: h.model, ...classify(h.model, today), refs: [] });
        const rel = relative(root, file);
        found.get(key).refs.push({ file: rel, line: i + 1, col: h.col, kind: refKind(rel) });
      }
    });
  }
  for (const f of found.values()) {
    const rank = { code: 0, test: 1, docs: 2 };
    f.refs.sort((a, b) => rank[a.kind] - rank[b.kind]);
    f.codeRefs = f.refs.filter((r) => r.kind === "code").length;
  }
  const findings = [...found.values()].sort(
    (a, b) => (a.days ?? 1e9) - (b.days ?? 1e9) || a.model.id.localeCompare(b.model.id),
  );
  return { root, today, dataRetrieved: data.retrieved, filesScanned: files, findings };
}

export function formatText(result, { maxRefs = 5 } = {}) {
  const out = [];
  out.push(`model-sunset: scanned ${result.filesScanned} files (retirement data as of ${result.dataRetrieved})`);
  if (!result.findings.length) {
    out.push("No retired or retiring model IDs found.");
    return out.join("\n");
  }
  for (const f of result.findings) {
    const when =
      f.status === "retired" ? `RETIRED ${f.model.shutdown} (${-f.days} days ago)`
      : f.status === "retiring" ? `shuts down ${f.model.shutdown} (in ${f.days} days)`
      : "deprecated, no shutdown date yet";
    out.push("");
    out.push(`${f.model.id} [${f.model.provider}] ${when}; ${f.codeRefs} code refs, ${f.refs.length - f.codeRefs} test/docs refs`);
    out.push(`  replacement: ${f.model.replacement}`);
    out.push(`  source: ${f.model.source}`);
    for (const r of f.refs.slice(0, maxRefs)) out.push(`  ${r.file}:${r.line}${r.kind === "code" ? "" : ` (${r.kind})`}`);
    if (f.refs.length > maxRefs) out.push(`  ... and ${f.refs.length - maxRefs} more`);
  }
  return out.join("\n");
}

// Only code refs affect the exit code, so a changelog that names gpt-4 never fails CI.
export function exitCode(result, failWithin) {
  const live = result.findings.filter((f) => f.codeRefs > 0);
  if (live.some((f) => f.status === "retired")) return 2;
  if (failWithin != null && live.some((f) => f.status === "retiring" && f.days <= failWithin)) return 1;
  return 0;
}
