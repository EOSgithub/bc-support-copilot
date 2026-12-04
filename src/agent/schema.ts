// The structured answer every backend must return. One schema: zod validates the local model's
// submit_answer call, and its JSON Schema goes to `claude -p --json-schema`.
import { z } from "zod";

export const AnswerSchema = z.object({
  language: z.enum(["en", "it"]).describe("Language of the ticket; the answer is written in it"),
  summary: z.string().describe("The problem as you understood it, one or two sentences"),
  solution: z.string().describe("What the support agent should do or tell the user, as short numbered steps"),
  sources: z
    .array(
      z.object({
        doc_id: z.string().describe("doc_id exactly as returned by search_docs or get_doc"),
        source: z.enum(["docs", "kb", "helpdesk"]),
        why: z.string().describe("What this source supports in the answer"),
      }),
    )
    .describe("Only sources you actually read with the tools"),
  db_checks: z
    .array(z.object({ check: z.string().describe("What you looked up"), finding: z.string().describe("What the data showed") }))
    .describe("Database lookups that support the answer; empty if none were needed"),
  conflicts: z
    .array(z.object({ entries: z.array(z.string()).describe("doc_ids that disagree"), resolution: z.string().describe("Which one you followed and why") }))
    .describe("Disagreements between sources (e.g. an old KB article vs newer docs or KB); empty if none"),
  confidence: z.enum(["high", "medium", "low"]),
  escalate: z.boolean().describe("true if a human must take over: not covered by the sources, incomplete company procedure, or a decision you are not allowed to make"),
  escalation_reason: z.string().optional().describe("Required when escalate is true"),
});

export type Answer = z.infer<typeof AnswerSchema>;

// Without "$schema": zod sets draft 2020-12, which the claude CLI's validator rejects ("no schema with key or ref").
const { $schema: _drop, ...jsonSchema } = z.toJSONSchema(AnswerSchema) as Record<string, unknown>;
export const answerJsonSchema: Record<string, unknown> = jsonSchema;
