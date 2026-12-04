// Agent loop for a local model in Ollama: our own loop, MCP tools exposed as function tools.
// The answer is returned through a final submit_answer tool validated with zod: gpt-oss ignores
// Ollama's `format` (JSON Schema) option, measured with Ollama 0.40.21.
import { AnswerSchema, answerJsonSchema, type Answer } from "./schema.js";
import { systemPrompt } from "./prompt.js";
import type { McpTools } from "./mcp-client.js";
import { docIdsOf, type RunOptions, type RunResult, type ToolCallTrace } from "./types.js";

const OLLAMA_URL = process.env.OLLAMA_URL ?? "http://127.0.0.1:11434";
const MAX_TURNS = 12;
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
  while (turns < MAX_TURNS && !answer) {
    turns++;
    const res = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      body: JSON.stringify({ model, messages, tools, stream: false, think: "medium", options: { num_ctx: numCtx, temperature: 0 } }),
    });
    if (!res.ok) {
      error = `Ollama ${res.status}: ${await res.text()}`;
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
      const text = useTools ? await mcp!.call(name, args ?? {}) : JSON.stringify({ error: "no tools available" });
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
