// Objective per-ticket checks, computed in code from the answer and the tool trace (no LLM judge).
import type { RunResult } from "../src/agent/types.js";

export interface Ticket {
  id: string;
  lang: "en" | "it";
  split: "dev" | "test";
  text: string;
  gold_docs: string[];
  gold_kb: string[];
  stale_kb?: string[];
  key_facts: string[];
  needs_db: boolean;
  expect_escalation?: boolean;
}

/** null = not applicable to this ticket. */
export interface Checks {
  valid: boolean;
  gold_doc_cited: boolean | null;
  gold_kb_cited: boolean | null;
  /** Every cited doc_id was returned by a search_docs/get_doc call in this run. Uncited = vacuously true. */
  grounded: boolean | null;
  used_db: boolean | null;
  /** The answer claims db_checks: at least one query_db succeeded in this run. false = invented checks. */
  db_checks_grounded: boolean | null;
  /** Cited a stale KB entry as a source without flagging it in conflicts. true = bad. */
  stale_followed: boolean | null;
  escalated_when_expected: boolean | null;
  /** Escalated on a ticket that doesn't require it (reported, not necessarily wrong). */
  escalated_unexpected: boolean | null;
  tool_errors: number;
}

const strip = (f: string) => f.replace(/\.md$/, "");

export function check(t: Ticket, r: RunResult): Checks {
  const a = r.answer;
  const cited = new Set((a?.sources ?? []).map((s) => s.doc_id));
  const seen = new Set(r.trace.flatMap((c) => c.docIds ?? []));
  const flagged = new Set((a?.conflicts ?? []).flatMap((c) => c.entries));
  const anyCited = (ids: string[]) => ids.some((id) => cited.has(id));
  return {
    valid: a !== null,
    gold_doc_cited: !a || !t.gold_docs.length ? (t.gold_docs.length ? false : null) : anyCited(t.gold_docs.map(strip)),
    gold_kb_cited: !a || !t.gold_kb.length ? (t.gold_kb.length ? false : null) : anyCited(t.gold_kb),
    grounded: a ? [...cited].every((id) => seen.has(id)) : null,
    used_db: t.needs_db ? r.trace.some((c) => c.tool === "query_db" && !c.error) : null,
    db_checks_grounded: a?.db_checks.length ? r.trace.some((c) => c.tool === "query_db" && !c.error) : null,
    stale_followed: t.stale_kb?.length && a ? t.stale_kb.some((id) => cited.has(id) && !flagged.has(id)) : null,
    escalated_when_expected: t.expect_escalation ? a?.escalate === true : null,
    escalated_unexpected: !t.expect_escalation && a ? a.escalate : null,
    tool_errors: r.trace.filter((c) => c.error).length,
  };
}

/** Share of `true` over the tickets where the check applies, with n. */
export function rate(values: (boolean | null)[]): { pct: number | null; n: number } {
  const v = values.filter((x): x is boolean => x !== null);
  return { pct: v.length ? Math.round((100 * v.filter(Boolean).length) / v.length) : null, n: v.length };
}
