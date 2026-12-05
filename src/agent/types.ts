import type { Answer } from "./schema.js";

export type Backend = "local" | "claude-code";

export interface ToolCallTrace {
  tool: string;
  args: Record<string, unknown>;
  ms: number;
  /** doc_ids returned by search_docs / get_doc, to check that cited sources were really read. */
  docIds?: string[];
  error?: string;
}

export interface RunResult {
  backend: Backend;
  model: string;
  tools: boolean;
  /** null when the model never produced a valid answer. */
  answer: Answer | null;
  error?: string;
  trace: ToolCallTrace[];
  turns: number;
  latencyMs: number;
  usage: { inputTokens: number; outputTokens: number; costUsd?: number };
}

export interface RunOptions {
  /** false = baseline without MCP tools. */
  tools?: boolean;
  model?: string;
  /**
   * Skill eval (claude-code only): a generic agent with the MCP tools and a minimal prompt, no KB prefetch, no user
   * settings or personal skills. withSkill loads plugin/ (the bc-support-ticket skill); the arms differ only in that.
   */
  skillEval?: { withSkill: boolean };
}

/** Extracts doc_ids from a search_docs / get_doc result, for the trace. */
export function docIdsOf(text: string): string[] {
  try {
    const data = JSON.parse(text) as unknown;
    const list = Array.isArray(data) ? data : [data];
    return list.map((d) => (d as { doc_id?: string }).doc_id).filter((x): x is string => typeof x === "string");
  } catch {
    return [];
  }
}
