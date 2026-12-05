// Backend that runs Claude Code headless (`claude -p`) on the same MCP servers and output schema.
// The agent loop here is Claude Code's, not ours: what we own are the tools, the retrieval and the evals.
// Uses the local Claude Code login; anyone running this needs their own Claude Code installation.
// Lean setup measured on 2026-12-02 (~9x cheaper than default): short system prompt, no built-in tools, Sonnet, low effort.
import { spawn } from "node:child_process";
import { AnswerSchema, answerJsonSchema } from "./schema.js";
import { MINIMAL_PROMPT, systemPrompt } from "./prompt.js";
import { docIdsOf, type RunOptions, type RunResult, type ToolCallTrace } from "./types.js";

const MAX_TURNS = 15;
const MAX_BUDGET_USD = "0.50"; // hard cap per ticket

interface StreamEvent {
  type: string;
  message?: { content?: { type: string; id?: string; name?: string; input?: Record<string, unknown>; tool_use_id?: string; content?: unknown }[] };
  structured_output?: unknown;
  is_error?: boolean;
  result?: string;
  num_turns?: number;
  total_cost_usd?: number;
  usage?: { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number };
}

export async function runClaudeCode(ticket: string, opts: RunOptions = {}): Promise<RunResult> {
  const model = opts.model ?? process.env.CLAUDE_MODEL ?? "sonnet";
  const useTools = opts.tools !== false;
  const t0 = Date.now();
  const skill = opts.skillEval;
  if (skill && !useTools) throw new Error("the skill eval needs the MCP tools");
  // Skill eval: no user/project settings (so no personal skills or plugins), only the Skill tool among the built-ins;
  // the arm with the skill adds plugin/. Without it Claude Code still lists its own bundled skills, in both arms.
  const mode = skill
    ? ["--system-prompt", MINIMAL_PROMPT, "--setting-sources", "", "--tools", "Skill", ...(skill.withSkill ? ["--plugin-dir", "plugin"] : [])]
    : ["--system-prompt", systemPrompt({ tools: useTools, finalTool: false }), "--tools", "", "--disable-slash-commands"];
  const args = [
    "-p", ticket,
    ...mode,
    "--no-session-persistence",
    "--model", model,
    "--effort", "low",
    "--output-format", "stream-json", "--verbose",
    "--json-schema", JSON.stringify(answerJsonSchema),
    "--max-turns", String(MAX_TURNS),
    "--max-budget-usd", MAX_BUDGET_USD,
    "--strict-mcp-config",
    ...(useTools ? ["--mcp-config", "mcp.config.json", "--allowedTools", "mcp__docs-mcp", "mcp__db-mcp", ...(skill ? ["Skill"] : [])] : []),
  ];

  const events: StreamEvent[] = [];
  const stderr: string[] = [];
  const code = await new Promise<number>((resolve, reject) => {
    const child = spawn("claude", args, { stdio: ["ignore", "pipe", "pipe"] });
    let buf = "";
    child.stdout.on("data", (d: Buffer) => {
      buf += d.toString("utf8");
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line) try { events.push(JSON.parse(line)); } catch { /* not JSON: ignore */ }
      }
    });
    child.stderr.on("data", (d: Buffer) => stderr.push(d.toString("utf8")));
    child.on("error", reject);
    child.on("close", (c) => resolve(c ?? 1));
  });

  // Tool calls (assistant tool_use) and their results (user tool_result), paired by id.
  // ms stays 0: stream-json has no per-tool timing.
  const trace: ToolCallTrace[] = [];
  const byId = new Map<string, ToolCallTrace>();
  for (const e of events) {
    for (const c of e.message?.content ?? []) {
      // StructuredOutput is Claude Code's internal tool for --json-schema, not an MCP call.
      if (e.type === "assistant" && c.type === "tool_use" && c.name && c.name !== "StructuredOutput") {
        const entry: ToolCallTrace = { tool: c.name.replace(/^mcp__[^_]+(?:-[^_]+)*__/, ""), args: c.input ?? {}, ms: 0 };
        trace.push(entry);
        if (c.id) byId.set(c.id, entry);
      }
      if (e.type === "user" && c.type === "tool_result" && c.tool_use_id) {
        const entry = byId.get(c.tool_use_id);
        const text = Array.isArray(c.content) ? (c.content as { text?: string }[]).map((x) => x.text ?? "").join("") : String(c.content ?? "");
        if (entry && (entry.tool === "search_docs" || entry.tool === "get_doc")) entry.docIds = docIdsOf(text);
        if (entry && /"error"/.test(text.slice(0, 20))) entry.error = text.slice(0, 300);
      }
    }
  }

  const result = events.find((e) => e.type === "result");
  const parsed = AnswerSchema.safeParse(result?.structured_output);
  const u = result?.usage ?? {};
  return {
    backend: "claude-code",
    model,
    tools: useTools,
    answer: parsed.success ? parsed.data : null,
    error: parsed.success ? undefined : result?.is_error ? `claude -p: ${result.result}` : result ? `invalid structured_output: ${parsed.error?.message}` : `claude exited ${code}: ${stderr.join("").slice(0, 500)}`,
    trace,
    turns: result?.num_turns ?? 0,
    latencyMs: Date.now() - t0,
    usage: {
      inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
      outputTokens: u.output_tokens ?? 0,
      costUsd: result?.total_cost_usd,
    },
  };
}
