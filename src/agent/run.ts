// Entry point for all backends: same input, same RunResult.
import { McpTools } from "./mcp-client.js";
import { runLocal, gpuCheck } from "./local.js";
import { runClaudeCode } from "./claude-code.js";
import type { Backend, RunOptions, RunResult } from "./types.js";

export interface TicketOptions extends RunOptions {
  backend?: Backend;
  /** Reuse open MCP connections across tickets (evals, HTTP server). */
  mcp?: McpTools;
}

export async function runTicket(ticket: string, opts: TicketOptions = {}): Promise<RunResult> {
  const backend = opts.backend ?? ((process.env.LLM_BACKEND as Backend) || "local");
  if (backend === "claude-code") return runClaudeCode(ticket, opts);

  const warn = await gpuCheck(opts.model ?? process.env.LOCAL_MODEL ?? "gpt-oss:20b");
  if (warn) console.error(`warning: ${warn}`);
  if (opts.tools === false) return runLocal(ticket, null, opts);
  const mcp = opts.mcp ?? (await McpTools.connect());
  try {
    return await runLocal(ticket, mcp, opts);
  } finally {
    if (!opts.mcp) await mcp.close();
  }
}
