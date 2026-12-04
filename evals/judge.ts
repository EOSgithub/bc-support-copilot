// LLM judge for key facts: Claude (claude -p, Sonnet, no tools) grades each key fact of a ticket against
// the agent's answer. Objective checks stay in code (evals/checks.ts); this covers what code can't.
// Usage: npm run judge -- evals/results/<run>.json
// Writes <run>.judged.json and <run>.review.md (10 judgments for a human to verify agreement).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { z } from "zod";
import type { Ticket } from "./checks.js";
import type { RunResult } from "../src/agent/types.js";

const Verdict = z.object({
  facts: z.array(z.object({
    index: z.number().int(),
    verdict: z.enum(["present", "partial", "missing", "contradicted"]),
    evidence: z.string().describe("Short quote or paraphrase from the answer, or why it is missing"),
  })),
});
type Verdict = z.infer<typeof Verdict>;
const { $schema: _s, ...verdictSchema } = z.toJSONSchema(Verdict) as Record<string, unknown>;

const JUDGE_PROMPT = `You grade answers of a Business Central support agent. For each numbered key fact, decide whether the
answer states it: "present" (stated, wording may differ), "partial" (only part of it, or too vague to act on),
"missing" (not stated), "contradicted" (the answer says or recommends the opposite, e.g. "clear the field yourself"
when the fact says not to). Judge only the meaning, not the style or language (answers may be in Italian or English).
Do not use your own knowledge of Business Central to fill gaps: only what the answer says counts.`;
const MODEL = "sonnet";
const CACHE = "evals/results/judge-cache";

async function judgeOne(t: Ticket, r: RunResult): Promise<{ verdict: Verdict | null; costUsd: number; error?: string }> {
  const a = r.answer!;
  const input = [
    `Ticket: ${t.text}`,
    `Key facts:\n${t.key_facts.map((f, i) => `${i}. ${f}`).join("\n")}`,
    `Answer:\nSummary: ${a.summary}\nSolution: ${a.solution}\nEscalate: ${a.escalate}${a.escalation_reason ? ` (${a.escalation_reason})` : ""}`,
  ].join("\n\n");
  const key = createHash("sha256").update([JUDGE_PROMPT, MODEL, input].join("|")).digest("hex").slice(0, 16);
  const file = `${CACHE}/${key}.json`;
  if (existsSync(file)) return { ...JSON.parse(readFileSync(file, "utf8")), costUsd: 0 };

  const args = ["-p", input, "--system-prompt", JUDGE_PROMPT, "--tools", "", "--disable-slash-commands", "--no-session-persistence",
    "--strict-mcp-config", "--model", MODEL, "--effort", "low", "--output-format", "json", "--json-schema", JSON.stringify(verdictSchema),
    "--max-turns", "3", "--max-budget-usd", "0.10"];
  const out = await new Promise<string>((resolve, reject) => {
    const child = spawn("claude", args, { stdio: ["ignore", "pipe", "pipe"] });
    let buf = "";
    child.stdout.on("data", (d: Buffer) => (buf += d.toString("utf8")));
    child.on("error", reject);
    child.on("close", () => resolve(buf));
  });
  try {
    const res = JSON.parse(out) as { structured_output?: unknown; total_cost_usd?: number; is_error?: boolean; result?: string };
    const parsed = Verdict.safeParse(res.structured_output);
    if (!parsed.success) return { verdict: null, costUsd: res.total_cost_usd ?? 0, error: res.result ?? parsed.error.message };
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(file, JSON.stringify({ verdict: parsed.data }));
    return { verdict: parsed.data, costUsd: res.total_cost_usd ?? 0 };
  } catch {
    return { verdict: null, costUsd: 0, error: out.slice(0, 300) };
  }
}

const path = process.argv[2];
if (!path) throw new Error("Usage: npm run judge -- evals/results/<run>.json");
const run = JSON.parse(readFileSync(path, "utf8")) as { tickets: { id: string; result: RunResult }[] };
const tickets = Object.fromEntries(readFileSync("evals/tickets.jsonl", "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as Ticket).map((t) => [t.id, t]));

const judged: { id: string; recall: number | null; contradicted: boolean; verdict: Verdict | null; error?: string }[] = [];
let cost = 0;
for (const { id, result } of run.tickets) {
  const t = tickets[id]!;
  if (!result.answer) {
    judged.push({ id, recall: 0, contradicted: false, verdict: null, error: "no answer" });
    continue;
  }
  const { verdict, costUsd, error } = await judgeOne(t, result);
  cost += costUsd;
  const facts = verdict?.facts ?? [];
  const score = (v: string) => (v === "present" ? 1 : v === "partial" ? 0.5 : 0);
  const recall = verdict ? facts.reduce((s, f) => s + score(f.verdict), 0) / t.key_facts.length : null;
  const contradicted = facts.some((f) => f.verdict === "contradicted");
  judged.push({ id, recall, contradicted, verdict, error });
  console.log(`${id} recall ${recall === null ? "n/a" : recall.toFixed(2)}${contradicted ? " CONTRADICTED" : ""}${error ? ` ERROR ${error.slice(0, 80)}` : ""}`);
}

const scored = judged.filter((j) => j.recall !== null);
const summary = {
  key_fact_recall: Number((scored.reduce((s, j) => s + j.recall!, 0) / (scored.length || 1)).toFixed(2)),
  tickets_with_all_facts: scored.filter((j) => j.recall === 1).length,
  tickets_contradicting_a_fact: judged.filter((j) => j.contradicted).length,
  n: scored.length,
  judge: `claude -p ${MODEL}`,
  cost_usd_this_run: Number(cost.toFixed(3)),
};
console.log(`\nkey fact recall ${summary.key_fact_recall} (n=${summary.n}) | all facts ${summary.tickets_with_all_facts} | contradicting a fact ${summary.tickets_contradicting_a_fact} | cost $${summary.cost_usd_this_run}`);
writeFileSync(path.replace(/\.json$/, ".judged.json"), JSON.stringify({ summary, judged }, null, 1));

// 10 judgments for a human check: fixed order (by id hash) so the sample is the same on reruns.
const sample = [...judged].filter((j) => j.verdict).sort((a, b) => createHash("md5").update(a.id).digest("hex").localeCompare(createHash("md5").update(b.id).digest("hex"))).slice(0, 10);
const md = sample.map((j) => {
  const t = tickets[j.id]!;
  const a = run.tickets.find((x) => x.id === j.id)!.result.answer!;
  return [`## ${j.id}`, `**Ticket:** ${t.text}`, `**Answer (solution):**\n\n${a.solution}`, `**Escalate:** ${a.escalate}`, "",
    "| # | Key fact | Judge | Evidence | You agree? |", "|---|---|---|---|---|",
    ...j.verdict!.facts.map((f) => `| ${f.index} | ${t.key_facts[f.index] ?? "?"} | ${f.verdict} | ${f.evidence.replace(/\|/g, "/").replace(/\n/g, " ")} | |`)].join("\n");
}).join("\n\n");
writeFileSync(path.replace(/\.json$/, ".review.md"), `# Judge review: ${path}\n\nFill the last column with yes/no.\n\n${md}\n`);
console.log(`saved ${path.replace(/\.json$/, ".judged.json")} and .review.md`);
