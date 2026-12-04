import { describe, it, expect } from "vitest";
import { AnswerSchema, answerJsonSchema } from "../src/agent/schema.js";
import { docIdsOf } from "../src/agent/types.js";
import { systemPrompt } from "../src/agent/prompt.js";

describe("answer schema", () => {
  it("exports a JSON Schema with the required fields for claude -p and submit_answer", () => {
    expect(answerJsonSchema.type).toBe("object");
    expect(answerJsonSchema).not.toHaveProperty("$schema");
    expect(answerJsonSchema.required).toEqual(
      expect.arrayContaining(["language", "summary", "solution", "sources", "db_checks", "conflicts", "confidence", "escalate"]),
    );
  });

  it("rejects an answer with an unknown source type", () => {
    const bad = { language: "en", summary: "s", solution: "s", sources: [{ doc_id: "x", source: "web", why: "w" }], db_checks: [], conflicts: [], confidence: "high", escalate: false };
    expect(AnswerSchema.safeParse(bad).success).toBe(false);
  });
});

describe("docIdsOf", () => {
  it("reads doc_ids from search results and from a single document", () => {
    expect(docIdsOf(JSON.stringify([{ doc_id: "KB-0011" }, { doc_id: "receivables-how-block-customers" }]))).toEqual(["KB-0011", "receivables-how-block-customers"]);
    expect(docIdsOf(JSON.stringify({ doc_id: "KB-0007", content: "..." }))).toEqual(["KB-0007"]);
    expect(docIdsOf("not json")).toEqual([]);
  });
});

describe("system prompt", () => {
  it("baseline without tools asks for empty sources instead of tool use", () => {
    expect(systemPrompt({ tools: false, finalTool: true })).toMatch(/no tools/);
    expect(systemPrompt({ tools: false, finalTool: true })).not.toMatch(/query_db/);
  });
});
