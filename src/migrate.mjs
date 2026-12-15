// model-migrate: run the same workload on an old and a new model and check every output
// against deterministic acceptance checks. The verdict comes from the checks, never from a model.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

export function loadSuite(path) {
  const suite = JSON.parse(readFileSync(path, "utf8"));
  suite.dir = dirname(resolve(path));
  if (!suite.name || !Array.isArray(suite.inputs) || !suite.inputs.length) {
    throw new Error(`${path}: a suite needs a name and a non-empty inputs list`);
  }
  return suite;
}

export function render(template, vars) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, k) => {
    if (!(k in vars)) throw new Error(`template variable ${k} missing`);
    return String(vars[k]);
  });
}

export function buildMessages(suite, input) {
  const msgs = [];
  if (suite.system) msgs.push({ role: "system", content: render(suite.system, input.vars ?? {}) });
  msgs.push({ role: "user", content: render(suite.user, input.vars ?? {}) });
  return msgs;
}

const SAMPLING = ["temperature", "top_p", "presence_penalty", "frequency_penalty", "logprobs", "top_logprobs"];

// "as-is" sends exactly what the app sends today: what a one-line model swap does.
// "adapted" applies the documented changes for reasoning-family models.
export function buildRequest(suite, model, input, mode = "as-is", adapt = {}) {
  const body = { model, messages: buildMessages(suite, input), ...(suite.params ?? {}) };
  if (mode === "adapted") {
    for (const k of SAMPLING) delete body[k];
    if ("max_tokens" in body) {
      body.max_completion_tokens = body.max_tokens;
      delete body.max_tokens;
    }
    Object.assign(body, adapt);
  }
  return body;
}

export function stripFences(s) {
  const m = /^\s*```[A-Za-z0-9_-]*\s*\n?([\s\S]*?)\n?```\s*$/.exec(s);
  return m ? m[1] : s;
}

function getPath(obj, path) {
  if (!path) return obj;
  return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

const lc = (s) => String(s).toLowerCase();
// "a|b" means either term satisfies the requirement.
const termIn = (term, text) => term.split("|").some((t) => lc(text).includes(lc(t)));

// Each check returns null when it passes or a short reason when it fails.
export const CHECKS = {
  json_valid: (c, out) => (out.json === undefined ? `not valid JSON: ${out.parseError}` : null),
  array_of_strings: (c, out) => {
    const v = getPath(out.json, c.path);
    return Array.isArray(v) && v.every((x) => typeof x === "string") ? null : `${c.path} is not a list of strings`;
  },
  array_len: (c, out) => {
    const v = getPath(out.json, c.path);
    if (!Array.isArray(v)) return `${c.path} is not a list`;
    if (c.eq != null && v.length !== c.eq) return `${c.path} has ${v.length} items, expected ${c.eq}`;
    if (c.min != null && v.length < c.min) return `${c.path} has ${v.length} items, expected at least ${c.min}`;
    if (c.max != null && v.length > c.max) return `${c.path} has ${v.length} items, expected at most ${c.max}`;
    return null;
  },
  covers: (c, out) => {
    const v = getPath(out.json, c.path);
    const text = Array.isArray(v) ? v.join(" \n ") : String(v ?? "");
    const missing = c.terms.filter((t) => !termIn(t, text));
    return missing.length ? `missing: ${missing.join(", ")}` : null;
  },
  excludes: (c, out) => {
    const v = c.path ? getPath(out.json, c.path) : out.text;
    const text = Array.isArray(v) ? v.join(" \n ") : String(v ?? "");
    const found = c.terms.filter((t) => termIn(t, text));
    return found.length ? `should not contain: ${found.join(", ")}` : null;
  },
  equals: (c, out) => {
    const got = c.caseInsensitive === false ? out.text.trim() : lc(out.text.trim());
    const want = c.caseInsensitive === false ? c.value : lc(c.value);
    return got === want ? null : `expected "${c.value}", got "${out.text.trim().slice(0, 60)}"`;
  },
  max_chars: (c, out) => (out.text.length <= c.max ? null : `${out.text.length} chars, limit ${c.max}`),
  sql_result: (c, out, ctx) => {
    if (!ctx.db) return "no database configured for sql_result";
    const sql = out.text.trim().replace(/;\s*$/, "");
    let got;
    try {
      got = ctx.db.prepare(sql).all();
    } catch (e) {
      return `SQL error: ${e.message}`;
    }
    const want = ctx.db.prepare(c.gold).all();
    const norm = (rows) =>
      // Column names and order are the model's choice, so compare each row as a sorted bag of values.
      rows.map((r) => JSON.stringify(Object.values(r).map((v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v)).map(String).sort())).sort();
    const a = norm(got), b = norm(want);
    return a.length === b.length && a.every((x, i) => x === b[i]) ? null : `result differs (${a.length} rows vs ${b.length} expected)`;
  },
};

export function grade(suite, input, text, ctx = {}) {
  const out = { text };
  if (suite.output === "json") {
    try {
      out.json = JSON.parse(suite.stripFences ? stripFences(text) : text);
    } catch (e) {
      out.parseError = e.message;
    }
  }
  if (suite.output === "sql" && suite.stripFences) out.text = stripFences(text);
  const checks = [...(suite.checks ?? []), ...(input.checks ?? [])];
  const failures = [];
  for (const c of checks) {
    const fn = CHECKS[c.type];
    if (!fn) throw new Error(`unknown check type ${c.type}`);
    // Once JSON fails to parse, the JSON checks would only repeat that failure.
    if (out.json === undefined && suite.output === "json" && c.type !== "json_valid" && c.type !== "max_chars" && c.type !== "excludes") continue;
    const r = fn(c, out, ctx);
    if (r) failures.push(`${c.type}: ${r}`);
  }
  return { pass: failures.length === 0, failures };
}

export function costUsd(prices, model, usage) {
  const p = prices[model];
  if (!p || !usage) return null;
  const cached = usage.prompt_tokens_details?.cached_tokens ?? 0;
  return ((usage.prompt_tokens - cached) * p.input + cached * (p.cached ?? p.input) + usage.completion_tokens * p.output) / 1e6;
}

export function openaiCaller({ apiKey = process.env.OPENAI_API_KEY, baseUrl = "https://api.openai.com/v1", fetchImpl = fetch } = {}) {
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");
  return async (body) => {
    const t0 = Date.now();
    const res = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
    });
    const ms = Date.now() - t0;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, ms, status: res.status, error: data.error?.message ?? `HTTP ${res.status}` };
    return { ok: true, ms, text: data.choices?.[0]?.message?.content ?? "", usage: data.usage };
  };
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

// Runs one arm (model + mode) over every input. Stops issuing calls once spend reaches maxUsd.
export async function runArm(suite, arm, { call, prices, ctx = {}, concurrency = 4, budget }) {
  return pool(suite.inputs, concurrency, async (input) => {
    if (budget && budget.spent >= budget.max) return { id: input.id, skipped: "budget" };
    const body = buildRequest(suite, arm.model, input, arm.mode, arm.adapt);
    const r = await call(body);
    const cost = r.ok ? costUsd(prices, arm.model, r.usage) : 0;
    if (budget && cost) budget.spent += cost;
    if (!r.ok) return { id: input.id, pass: false, apiError: r.error, status: r.status, ms: r.ms, cost: 0 };
    const g = grade(suite, input, r.text, ctx);
    return {
      id: input.id, pass: g.pass, failures: g.failures, ms: r.ms, cost,
      reasoningTokens: r.usage?.completion_tokens_details?.reasoning_tokens ?? 0,
      completionTokens: r.usage?.completion_tokens ?? 0, text: r.text,
    };
  });
}

function pct(xs, p) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
}

export function summarize(results) {
  const ran = results.filter((r) => !r.skipped);
  const ok = ran.filter((r) => !r.apiError);
  const costs = ok.map((r) => r.cost).filter((c) => c != null);
  return {
    total: results.length,
    ran: ran.length,
    passed: ran.filter((r) => r.pass).length,
    apiErrors: ran.length - ok.length,
    firstApiError: ran.find((r) => r.apiError)?.apiError ?? null,
    p50ms: pct(ok.map((r) => r.ms), 50),
    p90ms: pct(ok.map((r) => r.ms), 90),
    costUsd: costs.length ? costs.reduce((a, b) => a + b, 0) : null,
    meanReasoningTokens: ok.length ? ok.reduce((a, r) => a + r.reasoningTokens, 0) / ok.length : 0,
  };
}

const money = (x) => (x == null ? "n/a" : `$${x.toFixed(4)}`);

export const armLabel = (a) => a.label ?? [a.model, a.mode, a.adapt?.reasoning_effort].filter(Boolean).join(":");

export function formatReport(suite, arms) {
  const lines = [`## ${suite.name}`, "", suite.description ?? "", "", `Source: ${suite.source ?? "n/a"}`, ""];
  lines.push("| Arm | Request | Passed | API errors | p50 latency | p90 latency | Cost for run | Mean reasoning tokens |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const a of arms) {
    const s = a.summary;
    lines.push(
      `| ${armLabel(a)} | ${a.mode} | ${s.passed}/${s.ran} | ${s.apiErrors} | ${s.p50ms ?? "n/a"} ms | ${s.p90ms ?? "n/a"} ms | ${money(s.costUsd)} | ${Math.round(s.meanReasoningTokens)} |`,
    );
  }
  for (const a of arms) {
    if (a.summary.firstApiError) lines.push("", `First API error for ${armLabel(a)}: ${a.summary.firstApiError}`);
    const fails = a.results.filter((r) => !r.pass && !r.skipped && !r.apiError);
    if (fails.length) {
      lines.push("", `Failed cases for ${armLabel(a)}:`);
      for (const f of fails.slice(0, 10)) lines.push(`- ${f.id}: ${f.failures.join("; ")}`);
      if (fails.length > 10) lines.push(`- and ${fails.length - 10} more`);
    }
  }
  return lines.join("\n");
}
