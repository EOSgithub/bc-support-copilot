// Agent loop for a local model in Ollama: our own loop, MCP tools exposed as function tools.
// The answer is returned through a final submit_answer tool validated with zod: gpt-oss ignores
// Ollama's `format` (JSON Schema) option, measured with Ollama 0.40.21.
import { AnswerSchema, answerJsonSchema, type Answer } from "./schema.js";
import { systemPrompt } from "./prompt.js";
import type { McpTools } from "./mcp-client.js";
import { docIdsOf, type RunOptions, type RunResult, type ToolCallTrace } from "./types.js";

const OLLAMA_URL = process.env.OLLAMA_URL ?? "http://127.0.0.1:11434";
/**
 * Bump when the agent loop or the MCP tools' output changes: it is part of the eval cache key, for every backend.
 * 3: dates from query_db as "YYYY-MM-DD" (were shifted by the time zone); describe_table without sample rows.
 * 4: company KB prefetched into the ticket message (run.ts).
 * 5: identical repeated tool calls get an error instead of running again.
 */
export const LOOP_VERSION = "5";
const MAX_TURNS = 12;
const FINAL_TURNS = 2; // in the last turns only submit_answer is offered, so the model can't search forever
const MAX_PREDICT = 4096; // tokens per turn: stops runaway generation (seen without tools)
const TURN_TIMEOUT_MS = 240_000;
const MALFORMED_RETRIES = 2;
const MAX_TOOL_CHARS = 8_000; // keeps one tool result from filling the context
const SUBMIT = "submit_answer";

interface OllamaMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[];
  tool_name?: string;
  thinking?: string;
}

export async function gpuCheck(model: string): Promise<string | null> {
  const res = await fetch(`${OLLAMA_URL}/api/ps`).catch(() => null);
  if (!res?.ok) return null;
  const { models } = (await res.json()) as { models: { name: string; size: number; size_vram: number }[] };
  const m = models.find((x) => x.name === model);
  return m && m.size_vram < m.size ? `${model} is only ${Math.round((100 * m.size_vram) / m.size)}% on GPU: expect slow answers` : null;
}

export async function runLocal(ticket: string, mcp: McpTools | null, opts: RunOptions = {}): Promise<RunResult> {
  const model = opts.model ?? process.env.LOCAL_MODEL ?? "gpt-oss:20b";
  const numCtx = Number(process.env.LOCAL_NUM_CTX ?? 32768);
  const useTools = opts.tools !== false && mcp !== null;
  const t0 = Date.now();
  const trace: ToolCallTrace[] = [];
  const usage = { inputTokens: 0, outputTokens: 0 };

  const tools = [
    ...(useTools ? mcp!.defs : []),
    { name: SUBMIT, description: "Submit the final answer to the ticket. Call it once, at the end.", parameters: answerJsonSchema },
  ].map((t) => ({ type: "function", function: t }));

  const messages: OllamaMessage[] = [
    { role: "system", content: systemPrompt({ tools: useTools, finalTool: true }) },
    { role: "user", content: ticket },
  ];

  let answer: Answer | null = null;
  let error: string | undefined;
  let turns = 0;
  let malformed = 0;
  const submitOnly = tools.filter((t) => t.function.name === SUBMIT);
  const seen = new Set<string>(); // identical calls already made: gpt-oss can repeat one search until max turns (T18)
  while (turns < MAX_TURNS && !answer) {
    turns++;
    const final = turns > MAX_TURNS - FINAL_TURNS;
    if (turns === MAX_TURNS - FINAL_TURNS + 1) {
      messages.push({ role: "user", content: `Stop searching. Call ${SUBMIT} now with what you have. If the sources don't cover the ticket, set escalate = true and say so.` });
    }
    let res: Response;
    try {
      res = await fetch(`${OLLAMA_URL}/api/chat`, {
        method: "POST",
        signal: AbortSignal.timeout(TURN_TIMEOUT_MS),
        body: JSON.stringify({
          model, messages, tools: final ? submitOnly : tools, stream: false, think: "medium",
          options: { num_ctx: numCtx, temperature: 0, num_predict: MAX_PREDICT },
        }),
      });
    } catch (e) {
      error = `Ollama request failed: ${(e as Error).message}`;
      break;
    }
    if (!res.ok) {
      const body = await res.text();
      // gpt-oss sometimes emits a tool call Ollama can't parse. Asking again with the same context at
      // temperature 0 would repeat it, so the feedback goes into the conversation.
      if (res.status === 500 && body.includes("error parsing tool call") && malformed < MALFORMED_RETRIES) {
        malformed++;
        messages.push({ role: "user", content: "Your last tool call was not valid JSON. Call the tool again with valid JSON arguments." });
        continue;
      }
      error = `Ollama ${res.status}: ${body.slice(0, 300)}`;
      break;
    }
    const out = (await res.json()) as { message: OllamaMessage; prompt_eval_count?: number; eval_count?: number };
    usage.inputTokens += out.prompt_eval_count ?? 0;
    usage.outputTokens += out.eval_count ?? 0;
    // Thinking is not sent back: it costs context and Ollama does not need it for the next turn.
    const { thinking: _t, ...msg } = out.message;
    messages.push(msg);

    const calls = msg.tool_calls ?? [];
    if (!calls.length) {
      messages.push({ role: "user", content: `Call ${SUBMIT} with the complete answer now.` });
      continue;
    }
    for (const call of calls) {
      const { name, arguments: args } = call.function;
      if (name === SUBMIT) {
        const parsed = AnswerSchema.safeParse(args);
        if (parsed.success) {
          answer = parsed.data;
          break;
        }
        error = `invalid ${SUBMIT}: ${parsed.error.message}`;
        messages.push({ role: "tool", tool_name: SUBMIT, content: JSON.stringify({ error: "Answer does not match the schema, fix and call again", details: parsed.error.issues.slice(0, 5) }) });
        continue;
      }
      const t1 = Date.now();
      const key = `${name}:${JSON.stringify(args ?? {})}`;
      const repeated = seen.has(key);
      seen.add(key);
      const text = !useTools
        ? JSON.stringify({ error: "no tools available" })
        : repeated
          ? JSON.stringify({ error: `You already made this exact call. Use different terms, or call ${SUBMIT} with what you have.` })
          : await mcp!.call(name, args ?? {});
      const entry: ToolCallTrace = { tool: name, args: args ?? {}, ms: Date.now() - t1 };
      if (name === "search_docs" || name === "get_doc") entry.docIds = docIdsOf(text);
      if (text.startsWith('{"error"') || text.startsWith('{\n "error"')) entry.error = text.slice(0, 300);
      trace.push(entry);
      messages.push({ role: "tool", tool_name: name, content: text.length > MAX_TOOL_CHARS ? `${text.slice(0, MAX_TOOL_CHARS)}\n[truncated]` : text });
    }
  }
  if (answer) error = undefined;
  else error ??= `no answer after ${MAX_TURNS} turns`;

  return { backend: "local", model, tools: useTools, answer, error, trace, turns, latencyMs: Date.now() - t0, usage };
}
