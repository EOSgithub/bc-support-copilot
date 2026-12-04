import { describe, it, expect } from "vitest";
import { rrf, capPerDoc } from "../src/search/search.js";

const row = (id: string, docId = id, source = "docs") =>
  ({ id, docId, source, title: "", heading: "", url: null, content: "", lang: "en", status: null, updatedAt: null, supersededBy: null }) as Parameters<typeof rrf>[0][0][number];

describe("rrf", () => {
  it("rewards items found by both lists", () => {
    const fused = rrf([[row("a"), row("b")], [row("b"), row("c")]]);
    expect(fused.map((r) => r.id)).toEqual(["b", "a", "c"]);
  });

  it("a zero weight leaves the first list's order unchanged", () => {
    const fused = rrf([[row("a"), row("b")], [row("b"), row("c")]], [1, 0]);
    expect(fused.slice(0, 2).map((r) => r.id)).toEqual(["a", "b"]);
  });
});

describe("capPerDoc", () => {
  it("keeps the best chunks of each document, per source", () => {
    const hits = [row("d#0", "d"), row("d#1", "d"), row("e#0", "e"), row("kb", "d", "kb")];
    expect(capPerDoc(hits, 1).map((h) => h.id)).toEqual(["d#0", "e#0", "kb"]);
  });
});
