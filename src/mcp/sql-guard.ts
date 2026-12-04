// Validates model-written SQL before it reaches Postgres, using the real Postgres parser (libpg-query).
// This is one layer of several: the copilot_ro role (SELECT grants only), a READ ONLY transaction,
// statement_timeout and an enforced LIMIT stay in place even if this check is wrong.
import { parse, type ParseResult } from "libpg-query";

export type GuardResult = { ok: true; sql: string } | { ok: false; reason: string };

// AST keys that mean a write, a lock or a side effect, wherever they appear (CTEs, subqueries...).
const FORBIDDEN_NODES: Record<string, string> = {
  InsertStmt: "INSERT",
  UpdateStmt: "UPDATE",
  DeleteStmt: "DELETE",
  MergeStmt: "MERGE",
  intoClause: "SELECT INTO",
  lockingClause: "FOR UPDATE/SHARE",
};

// Functions that can sleep, read server files, change settings or reach other servers.
const FORBIDDEN_FUNCTIONS = /^(pg_|lo_|dblink|set_config|current_setting|query_to_xml|txid_|nextval|setval)/i;

interface Found {
  tables: { schema?: string; name: string }[];
  ctes: Set<string>;
  problems: string[];
}

function walk(node: unknown, f: Found): void {
  if (Array.isArray(node)) {
    for (const n of node) walk(n, f);
    return;
  }
  if (!node || typeof node !== "object") return;
  for (const [key, value] of Object.entries(node)) {
    if (key in FORBIDDEN_NODES) f.problems.push(`${FORBIDDEN_NODES[key]} is not allowed`);
    if (key === "RangeVar") {
      const rv = value as { schemaname?: string; relname: string };
      f.tables.push({ schema: rv.schemaname, name: rv.relname });
    }
    if (key === "CommonTableExpr") f.ctes.add((value as { ctename: string }).ctename);
    if (key === "FuncCall") {
      const names = ((value as { funcname?: { String?: { sval: string } }[] }).funcname ?? []).map((n) => n.String?.sval ?? "");
      const fn = names[names.length - 1] ?? "";
      if (FORBIDDEN_FUNCTIONS.test(fn)) {
        f.problems.push(`function ${names.join(".")} is not allowed`);
      }
    }
    walk(value, f);
  }
}

/**
 * Accepts exactly one SELECT that reads only from `allowedTables` (schema "bc").
 * Returns the SQL without trailing semicolons, ready to be wrapped with a LIMIT.
 */
export async function checkSelect(sql: string, allowedTables: Set<string>): Promise<GuardResult> {
  let tree: ParseResult;
  try {
    tree = await parse(sql);
  } catch (e) {
    return { ok: false, reason: `SQL syntax error: ${(e as Error).message}` };
  }
  const stmts = tree.stmts ?? [];
  if (stmts.length !== 1) return { ok: false, reason: `exactly one statement is allowed, got ${stmts.length}` };
  const stmt = stmts[0]!.stmt ?? {};
  const kind = Object.keys(stmt)[0];
  if (kind !== "SelectStmt") return { ok: false, reason: `only SELECT is allowed, got ${kind}` };

  const found: Found = { tables: [], ctes: new Set(), problems: [] };
  walk(stmt, found);
  for (const t of found.tables) {
    if (!t.schema && found.ctes.has(t.name)) continue;
    if ((t.schema && t.schema !== "bc") || !allowedTables.has(t.name)) {
      found.problems.push(`table ${t.schema ? `${t.schema}.` : ""}${t.name} is not available (use list_tables)`);
    }
  }
  if (found.problems.length) return { ok: false, reason: [...new Set(found.problems)].join("; ") };

  // The parser's offsets give the statement without trailing semicolons or comments (stmt_len 0 = to the end).
  const { stmt_location: start = 0, stmt_len: len = 0 } = stmts[0]!;
  return { ok: true, sql: (len ? sql.slice(start, start + len) : sql.slice(start)).trim() };
}
