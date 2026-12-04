import { describe, it, expect } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { cleanMarkdown, expandIncludes, splitSections, chunkSections, approxTokens } from "../src/ingest/markdown.js";

describe("expandIncludes", () => {
  const dir = mkdtempSync(join(tmpdir(), "inc-"));
  mkdirSync(join(dir, "includes"));
  writeFileSync(join(dir, "includes/prod_short.md"), "---\nauthor: x\n---\nBusiness Central\n");
  writeFileSync(join(dir, "includes/outer.md"), "Reminders in [!INCLUDE[prod_short](prod_short.md)] are sent by email.");
  writeFileSync(join(dir, "includes/footer-banner.md"), "Find free e-learning modules");

  it("expands nested includes and strips their front matter", () => {
    const out = expandIncludes("[!INCLUDE [outer](includes/outer.md)]", dir);
    expect(out).toBe("Reminders in Business Central are sent by email.");
  });

  it("drops the footer banner and missing includes", () => {
    expect(expandIncludes("A [!INCLUDE[footer-include](includes/footer-banner.md)]", dir)).toBe("A ");
    expect(expandIncludes("B [!INCLUDE[x](includes/missing.md)]", dir)).toBe("B ");
  });
});

describe("cleanMarkdown", () => {
  it("removes images, videos and link targets, keeps admonition text", () => {
    const md = [
      "Choose **Search** :::image type=\"icon\" source=\"a.png\"::: here.",
      "![screenshot](media/x.png)",
      "> [!VIDEO https://example.com/v]",
      "> [!NOTE]",
      "> See [Currencies](finance-set-up-currencies.md#curr).",
    ].join("\n");
    expect(cleanMarkdown(md)).toBe("Choose **Search**  here.\n\n> Note:\n> See Currencies.");
  });

  it("drops the Related information section but keeps the next H2", () => {
    const md = "# T\n\nBody\n\n## Related information\n\n[A](a.md)\n\n### Sub\n\nx\n\n## Next topic\n\nKeep";
    expect(cleanMarkdown(md)).toBe("# T\n\nBody\n\n## Next topic\n\nKeep");
  });

  it("shortens table separator rows", () => {
    expect(cleanMarkdown("|A|B|\n|---------|:--------:|\n|1|2|")).toBe("|A|B|\n|---|:---:|\n|1|2|");
  });
});

describe("splitSections + chunkSections", () => {
  const md = "# Title\n\nIntro\n\n## Setup\n\nStep one\n\n### Detail\n\nMore\n\n## Use\n\nGo";

  it("tracks the heading path under the page title", () => {
    expect(splitSections(md).map((s) => s.path)).toEqual([[], ["Setup"], ["Setup", "Detail"], ["Use"]]);
  });

  it("merges small sections into one chunk with their headings", () => {
    const chunks = chunkSections(splitSections(md));
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.text).toContain("## Detail\nMore");
  });

  it("never exceeds max, also for one long table", () => {
    const table = ["|F|D|", "|---|---|", ...Array.from({ length: 300 }, (_, i) => `|Field ${i}|Some description text ${i}|`)].join("\n");
    const chunks = chunkSections([{ path: ["Fields"], text: table }], 650, 900);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(approxTokens(c.text)).toBeLessThanOrEqual(900);
    expect(chunks.every((c) => c.heading === "Fields")).toBe(true);
  });
});
