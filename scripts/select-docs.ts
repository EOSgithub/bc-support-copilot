// Picks the documentation subset to index (sales, purchasing, inventory, warehouse, finance, planning)
// and writes data/subset.json with path, title, url and a rough token estimate.
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import matter from "gray-matter";

const ROOT = "data/bc-docs/business-central";
const BASE_URL = "https://learn.microsoft.com/en-us/dynamics365/business-central/";

const PREFIXES = [
  "sales-", "purchases-", "purchasing-", "receivables-", "payables-",
  "inventory-", "warehouse-", "finance-",
  "production-planning", "production-about-planning",
];
const EXTRA = [
  /^design-details-(supply-planning|planning-|central-concepts-of-the-planning|reservation|item-tracking|warehouse-|inventory-)/,
  /^setup-best-practices-(supply-planning|planning-parameters|global-planning)/,
  /^walkthrough-planning-/,
];
// Power BI report pages describe dashboards, not support procedures: they only add noise to retrieval.
const EXCLUDE = [/-powerbi-/, /^(inventory|purchases|sales)-powerbi/, /^finance-(consolidat|business-intelligence)/];

const INCLUDE_RE = /\[!INCLUDE\s*\[[^\]]*\]\(([^)]+)\)\s*\]/gi;

function expandIncludes(text: string, fromDir: string, depth = 0): string {
  if (depth > 3) return text;
  return text.replace(INCLUDE_RE, (_m, rel: string) => {
    const p = join(fromDir, rel);
    if (!existsSync(p)) return "";
    const inc = matter(readFileSync(p, "utf8")).content;
    return expandIncludes(inc, dirname(p), depth + 1);
  });
}

const files = readdirSync(ROOT)
  .filter((f) => f.endsWith(".md"))
  .filter((f) => PREFIXES.some((p) => f.startsWith(p)) || EXTRA.some((r) => r.test(f)))
  .filter((f) => !EXCLUDE.some((r) => r.test(f)))
  .sort();

const docs = files.map((f) => {
  const { data, content } = matter(readFileSync(join(ROOT, f), "utf8"));
  const body = expandIncludes(content, ROOT);
  return {
    path: `business-central/${f}`,
    title: String(data.title ?? f),
    url: BASE_URL + f.replace(/\.md$/, ""),
    approxTokens: Math.round(body.length / 4),
  };
});

const total = docs.reduce((s, d) => s + d.approxTokens, 0);
writeFileSync("data/subset.json", JSON.stringify(docs, null, 2));
const byArea = new Map<string, number>();
for (const d of docs) {
  const area = d.path.split("/")[1]!.split("-")[0]!;
  byArea.set(area, (byArea.get(area) ?? 0) + 1);
}
console.log(`${docs.length} files, ~${total.toLocaleString("en")} tokens (~${Math.round(total / 650)} chunks of ~650 tokens)`);
console.log([...byArea].map(([a, n]) => `${a}: ${n}`).join(", "));
