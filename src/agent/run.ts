// Entry point for all backends: same input, same RunResult.
import { McpTools } from "./mcp-client.js";
import { Knowledge } from "../mcp/docs-mcp.js";
import { runLocal, gpuCheck } from "./local.js";
import { runClaudeCode } from "./claude-code.js";
import type { Backend, RunOptions, RunResult, ToolCallTrace } from "./types.js";

export interface TicketOptions extends RunOptions {
  backend?: Backend;
  /** Reuse open MCP connections across tickets (evals, HTTP server). */
  mcp?: McpTools;
}

const PREFETCH_K = 3;

/**
 * Company knowledge is fetched in code, not left to the model's own queries: on dev the right KB article was in
 * the top 3 company hits for the raw ticket text every time, while the agent's queries missed it (T08, T19, T20).
 * Same for every backend, so the local/Claude comparison stays fair. Only when tools are on.
 */
async function prefetchCompanyKnowledge(ticket: string): Promise<{ text: string; trace: ToolCallTrace }> {
  const t0 = Date.now();
  const kb = new Knowledge();
  try {
    const hits = await kb.searchDocs(ticket, ["kb", "helpdesk"], PREFETCH_K);
    const text = `${ticket}

---
Company knowledge base results for this ticket (retrieved automatically):
${JSON.stringify(hits, null, 1)}`;
    return { text, trace: { tool: "prefetch_company_kb", args: { k: PREFETCH_K }, ms: Date.now() - t0, docIds: hits.map((h) => h.doc_id) } };
  } finally {
    await kb.close();
  }
}

export async function runTicket(ticket: string, opts: TicketOptions = {}): Promise<RunResult> {
  const backend = opts.backend ?? ((process.env.LLM_BACKEND as Backend) || "local");
  const withTools = opts.tools !== false;
  const pre = withTools && !opts.skillEval ? await prefetchCompanyKnowledge(ticket) : null;
  const input = pre?.text ?? ticket;
  const addPrefetch = (r: RunResult): RunResult => (pre ? { ...r, trace: [pre.trace, ...r.trace], latencyMs: r.latencyMs + pre.trace.ms } : r);

  if (backend === "claude-code") return addPrefetch(await runClaudeCode(input, opts));

  const warn = await gpuCheck(opts.model ?? process.env.LOCAL_MODEL ?? "gpt-oss:20b");
  if (warn) console.error(`warning: ${warn}`);
  if (!withTools) return runLocal(ticket, null, opts);
  const mcp = opts.mcp ?? (await McpTools.connect());
  try {
    return addPrefetch(await runLocal(input, mcp, opts));
  } finally {
    if (!opts.mcp) await mcp.close();
  }
}
