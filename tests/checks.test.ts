import { describe, it, expect } from "vitest";
import { check, rate, type Ticket } from "../evals/checks.js";
import type { RunResult } from "../src/agent/types.js";
import type { Answer } from "../src/agent/schema.js";

const ticket: Ticket = {
  id: "T99", lang: "en", split: "dev", text: "t", key_facts: [], needs_db: true,
  gold_docs: ["finance-how-update-currencies.md"], gold_kb: ["KB-0029"], stale_kb: ["KB-0015"],
};
const answer = (over: Partial<Answer> = {}): Answer => ({
  language: "en", summary: "s", solution: "s", sources: [], db_checks: [], conflicts: [], confidence: "high", escalate: false, ...over,
});
const run = (a: Answer | null, trace: RunResult["trace"] = []): RunResult => ({
  backend: "local", model: "m", tools: true, answer: a, trace, turns: 1, latencyMs: 1, usage: { inputTokens: 0, outputTokens: 0 },
});
const searched = (...docIds: string[]) => ({ tool: "search_docs", args: {}, ms: 1, docIds });

describe("check", () => {
  it("passes a good answer: gold cited, grounded, DB used, stale flagged in conflicts", () => {
    const a = answer({
      sources: [{ doc_id: "finance-how-update-currencies", source: "docs", why: "" }, { doc_id: "KB-0029", source: "kb", why: "" }, { doc_id: "KB-0015", source: "kb", why: "" }],
      conflicts: [{ entries: ["KB-0015", "KB-0029"], resolution: "newer wins" }],
    });
    const c = check(ticket, run(a, [searched("finance-how-update-currencies", "KB-0029", "KB-0015"), { tool: "query_db", args: {}, ms: 1 }]));
    expect(c).toMatchObject({ valid: true, gold_doc_cited: true, gold_kb_cited: true, grounded: true, used_db: true, stale_followed: false });
  });

  it("flags a citation never returned by a tool, a stale source not flagged, and no DB use", () => {
    const a = answer({ sources: [{ doc_id: "KB-0015", source: "kb", why: "" }, { doc_id: "made-up-page", source: "docs", why: "" }] });
    const c = check(ticket, run(a, [searched("KB-0015"), { tool: "query_db", args: {}, ms: 1, error: "{\"error\":\"x\"}" }]));
    expect(c).toMatchObject({ grounded: false, stale_followed: true, used_db: false, gold_doc_cited: false, tool_errors: 1 });
  });

  it("flags db_checks claimed without any successful query_db", () => {
    const a = answer({ db_checks: [{ check: "SELECT blocked FROM customer WHERE no = '30000'", finding: "Ship" }] });
    expect(check(ticket, run(a, [{ tool: "describe_table", args: {}, ms: 1 }])).db_checks_grounded).toBe(false);
    expect(check(ticket, run(a, [{ tool: "query_db", args: {}, ms: 1 }])).db_checks_grounded).toBe(true);
    expect(check(ticket, run(answer())).db_checks_grounded).toBe(null);
  });

  it("marks checks that don't apply as null, and a missing answer as failed", () => {
    const plain: Ticket = { ...ticket, gold_kb: [], stale_kb: undefined, needs_db: false };
    expect(check(plain, run(answer()))).toMatchObject({ gold_kb_cited: null, stale_followed: null, used_db: null, escalated_when_expected: null });
    expect(check(ticket, run(null))).toMatchObject({ valid: false, gold_doc_cited: false, gold_kb_cited: false, grounded: null });
  });

  it("escalation: expected vs unexpected", () => {
    const esc: Ticket = { ...ticket, expect_escalation: true };
    expect(check(esc, run(answer({ escalate: true }))).escalated_when_expected).toBe(true);
    expect(check(ticket, run(answer({ escalate: true }))).escalated_unexpected).toBe(true);
  });
});

describe("rate", () => {
  it("ignores non-applicable values and reports n", () => {
    expect(rate([true, false, null, true])).toEqual({ pct: 67, n: 3 });
    expect(rate([null])).toEqual({ pct: null, n: 0 });
  });
});
