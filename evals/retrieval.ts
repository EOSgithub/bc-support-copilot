// Retrieval-only eval: no LLM. Compares search modes on gold_docs / gold_kb.
// Usage: npm run eval:retrieval [-- --split dev|test|all] [--verbose]
// Tune on dev only; run test once, at frozen settings.
import { readFileSync } from "node:fs";
import pg from "pg";
import { search, type Mode, type Hit } from "../src/search/search.js";

interface Ticket {
  id: string;
  split: "dev" | "test";
  text: string;
  gold_docs: string[];
  gold_kb: string[];
  stale_kb?: string[];
}

const args = process.argv.slice(2);
const split = args[args.indexOf("--split") + 1] ?? "dev";
const verbose = args.includes("--verbose");
const num = (flag: string) => (args.includes(flag) ? Number(args[args.indexOf(flag) + 1]) : undefined);
const perDoc = num("--per-doc");
const ftsNorm = num("--fts-norm");
const ftsWeight = num("--fts-weight");
const tickets = readFileSync("evals/tickets.jsonl", "utf8")
  .split(/\r?\n/)
  .filter(Boolean)
  .map((l) => JSON.parse(l) as Ticket)
  .filter((t) => split === "all" || t.split === split);

const db = new pg.Client({ connectionString: process.env.DATABASE_URL ?? "postgres://copilot:copilot-dev@127.0.0.1:5432/copilot" });
await db.connect();

const docId = (f: string) => f.replace(/\.md$/, "");
const firstRank = (hits: Hit[], ids: string[], n: number) => {
  const i = hits.slice(0, n).findIndex((h) => ids.includes(h.docId));
  return i < 0 ? null : i + 1;
};

const modes: Mode[] = ["vector", "fts", "hybrid", "quota"];
console.log(`split=${split}, ${tickets.length} tickets, perDoc=${perDoc ?? 1}, ftsNorm=${ftsNorm ?? 1}, ftsWeight=${ftsWeight ?? "mode default"}\n`);
console.log("mode    | docs@5 | docs@7 | docs MRR | kb@5  | kb@7  | stale in top 7");
for (const mode of modes) {
  let dHit5 = 0, dHit7 = 0, dRR = 0, dN = 0, kHit5 = 0, kHit7 = 0, kN = 0, stale = 0;
  const misses: string[] = [];
  for (const t of tickets) {
    const hits = await search(db, t.text, { mode, k: 7, perDoc, ftsNorm, ftsWeight });
    if (t.gold_docs.length) {
      dN++;
      const gold = t.gold_docs.map(docId);
      const r = firstRank(hits.filter((h) => h.source === "docs"), gold, 7);
      const r5 = firstRank(hits, gold, 5);
      if (r5) dHit5++;
      if (firstRank(hits, gold, 7)) dHit7++;
      if (r) dRR += 1 / r;
      else misses.push(`${t.id} docs`);
    }
    if (t.gold_kb.length) {
      kN++;
      if (firstRank(hits, t.gold_kb, 5)) kHit5++;
      if (firstRank(hits, t.gold_kb, 7)) kHit7++;
      else misses.push(`${t.id} kb`);
    }
    if (t.stale_kb?.length && firstRank(hits, t.stale_kb, 7)) stale++;
    if (verbose && mode === "quota") console.log(t.id, hits.map((h) => h.docId + (h.replaces ? `(<-${h.replaces})` : "")).join(", "));
  }
  const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%`.padStart(5) : "  n/a");
  console.log(
    `${mode.padEnd(7)} | ${pct(dHit5, dN)}  | ${pct(dHit7, dN)}  | ${(dRR / (dN || 1)).toFixed(2).padStart(8)} | ${pct(kHit5, kN)} | ${pct(kHit7, kN)} | ${stale}`,
  );
  if (verbose) console.log(`        misses: ${misses.join(", ") || "none"}`);
}

const { rows } = await db.query("SELECT value FROM index_meta WHERE key = 'index_version'");
console.log(`\nindex_version ${rows[0]?.value}`);
await db.end();
