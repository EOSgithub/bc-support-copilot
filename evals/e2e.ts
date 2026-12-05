// End-to-end eval: the agent answers each ticket; objective checks are computed in code.
// Usage: npm run eval -- [--split dev|test] [--backend local|claude-code] [--no-tools] [--ids T01,T02] [--limit N] [--final]
//        [--rep N]  (repeat a run: N > 0 gets its own cache entries and results file, to measure run-to-run noise)
//        [--skill-eval on|off]  (claude-code: generic agent + MCP tools, with or without plugin/'s skill)
// Rules: iterate on dev with the local model. The test split needs --final (frozen code, run once).
// Results are cached per ticket + prompt + schema + index version + backend + model + tools: reruns skip done calls.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
import { runTicket } from "../src/agent/run.js";
import { LOOP_VERSION } from "../src/agent/local.js";
import { McpTools } from "../src/agent/mcp-client.js";
import { MINIMAL_PROMPT, systemPrompt } from "../src/agent/prompt.js";
import { answerJsonSchema } from "../src/agent/schema.js";
import type { Backend, RunResult } from "../src/agent/types.js";
import { check, rate, type Ticket, type Checks } from "./checks.js";

const SKILL_FILE = "plugin/skills/bc-support-ticket/SKILL.md";

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const split = opt("--split") ?? "dev";
const backend = (opt("--backend") ?? "local") as Backend;
const tools = !args.includes("--no-tools");
const ids = opt("--ids")?.split(",");
const limit = opt("--limit") ? Number(opt("--limit")) : undefined;
if (!["dev", "test"].includes(split)) throw new Error(`--split must be dev or test, got ${split}`);
if (split === "test" && !args.includes("--final")) throw new Error("The test split is for the final run only: add --final");
const rep = Number(opt("--rep") ?? 0);
if (!Number.isInteger(rep) || rep < 0) throw new Error(`--rep must be a whole number >= 0, got ${opt("--rep")}`);
const skillArg = opt("--skill-eval");
if (skillArg && !["on", "off"].includes(skillArg)) throw new Error(`--skill-eval must be on or off, got ${skillArg}`);
if (skillArg && (backend !== "claude-code" || !tools)) throw new Error("--skill-eval needs --backend claude-code with tools");
const skillEval = skillArg ? { withSkill: skillArg === "on" } : undefined;
const model = opt("--model") ?? (backend === "local" ? process.env.LOCAL_MODEL ?? "gpt-oss:20b" : process.env.CLAUDE_MODEL ?? "sonnet");

let tickets = readFileSync("evals/tickets.jsonl", "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as Ticket)
  .filter((t) => t.split === split && (!ids || ids.includes(t.id)));
if (limit) tickets = tickets.slice(0, limit);
if (!tickets.length) throw new Error("No tickets selected");

// Cache key parts that change the answer.
const db = new pg.Client({ connectionString: process.env.DATABASE_URL ?? "postgres://copilot:copilot-dev@127.0.0.1:5432/copilot" });
await db.connect();
const indexVersion = (await db.query("SELECT value FROM index_meta WHERE key = 'index_version'")).rows[0]?.value ?? "none";
await db.end();
const promptHash = createHash("sha256")
  .update(skillEval ? MINIMAL_PROMPT + (skillEval.withSkill ? readFileSync(SKILL_FILE, "utf8") : "") : systemPrompt({ tools, finalTool: backend === "local" }))
  .update(JSON.stringify(answerJsonSchema)).digest("hex").slice(0, 10);
const runKey = `${backend}-${model.replace(/[^\w.-]/g, "_")}-${tools ? "tools" : "notools"}${skillEval ? (skillEval.withSkill ? "-skill" : "-noskill") : ""}`;
const CACHE = "evals/results/cache";
mkdirSync(CACHE, { recursive: true });
const cacheFile = (t: Ticket) => `${CACHE}/${t.id}-${createHash("sha256").update([t.text, promptHash, indexVersion, runKey, LOOP_VERSION, ...(rep ? [`rep${rep}`] : [])].join("|")).digest("hex").slice(0, 12)}.json`;

console.log(`split=${split} backend=${backend} model=${model} tools=${tools} tickets=${tickets.length} index=${indexVersion} prompt=${promptHash}\n`);
const mcp = backend === "local" && tools ? await McpTools.connect() : undefined;
const rows: { ticket: Ticket; result: RunResult; checks: Checks; cached: boolean }[] = [];
try {
  for (const t of tickets) {
    const file = cacheFile(t);
    const cached = existsSync(file);
    let result: RunResult;
    if (cached) result = JSON.parse(readFileSync(file, "utf8"));
    else {
      const t0 = Date.now();
      // One failing ticket must not stop the run: record it as a failure.
      result = await runTicket(t.text, { backend, tools, model, mcp, skillEval }).catch((e: Error) => ({
        backend, model, tools, answer: null, error: `run failed: ${e.message}`, trace: [], turns: 0, latencyMs: Date.now() - t0, usage: { inputTokens: 0, outputTokens: 0 },
      }));
    }
    if (!cached && result.answer) writeFileSync(file, JSON.stringify(result, null, 1)); // failures are retried next run
    const checks = check(t, result);
    rows.push({ ticket: t, result, checks, cached });
    const mark = (v: boolean | null, bad = false) => (v === null ? "-" : v !== bad ? "✓" : "✗");
    console.log(
      `${t.id} ${cached ? "(cache)" : `${(result.latencyMs / 1000).toFixed(1)}s`.padStart(7)} valid ${mark(checks.valid)} doc ${mark(checks.gold_doc_cited)} kb ${mark(checks.gold_kb_cited)} ` +
        `grounded ${mark(checks.grounded)} db ${mark(checks.used_db)} stale ${mark(checks.stale_followed, true)} esc ${mark(checks.escalated_when_expected)}` +
        `${checks.tool_errors ? ` tool_errors ${checks.tool_errors}` : ""}${result.error ? ` ERROR ${result.error.slice(0, 100)}` : ""}`,
    );
  }
} finally {
  await mcp?.close();
}

const col = <K extends keyof Checks>(k: K) => rows.map((r) => r.checks[k] as boolean | null);
const fmt = ({ pct, n }: { pct: number | null; n: number }) => (pct === null ? "n/a" : `${pct}% (n=${n})`);
const fresh = rows.filter((r) => !r.cached).map((r) => r.result);
const all = rows.map((r) => r.result);
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]! : 0);
const summary = {
  valid_answer: rate(col("valid")),
  gold_doc_cited: rate(col("gold_doc_cited")),
  gold_kb_cited: rate(col("gold_kb_cited")),
  grounded_citations: rate(col("grounded")),
  used_db_when_needed: rate(col("used_db")),
  db_checks_grounded: rate(col("db_checks_grounded")),
  stale_followed: rate(col("stale_followed")),
  escalated_when_expected: rate(col("escalated_when_expected")),
  escalated_unexpected: rate(col("escalated_unexpected")),
  tool_errors: rows.reduce((s, r) => s + r.checks.tool_errors, 0),
  median_latency_s: Number((median(all.map((r) => r.latencyMs)) / 1000).toFixed(1)),
  median_turns: median(all.map((r) => r.turns)),
  median_input_tokens: median(all.map((r) => r.usage.inputTokens)),
  cost_usd_this_run: Number(fresh.reduce((s, r) => s + (r.usage.costUsd ?? 0), 0).toFixed(3)),
};
console.log(`
valid answer             ${fmt(summary.valid_answer)}
gold doc cited           ${fmt(summary.gold_doc_cited)}
gold KB cited            ${fmt(summary.gold_kb_cited)}
citations grounded       ${fmt(summary.grounded_citations)}
used DB when needed      ${fmt(summary.used_db_when_needed)}
DB checks really run     ${fmt(summary.db_checks_grounded)}
stale KB followed (bad)  ${fmt(summary.stale_followed)}
escalated when expected  ${fmt(summary.escalated_when_expected)}
escalated, not expected  ${fmt(summary.escalated_unexpected)}
tool errors              ${summary.tool_errors}
median latency / turns   ${summary.median_latency_s} s / ${summary.median_turns}
median input tokens      ${summary.median_input_tokens}
cost of this run         $${summary.cost_usd_this_run}`);

const out = `evals/results/${new Date().toISOString().slice(0, 10)}-${split}-${runKey}${rep ? `-rep${rep}` : ""}.json`;
writeFileSync(out, JSON.stringify({ split, backend, model, tools, skillEval: skillEval ?? null, indexVersion, promptHash, summary, tickets: rows.map((r) => ({ id: r.ticket.id, checks: r.checks, result: r.result })) }, null, 1));
console.log(`\nsaved ${out}`);
