// Validates model-written SQL before it reaches Postgres, using the real Postgres parser (libpg-query).
// This is one layer of several: the copilot_db role (SELECT on schema bc only), a READ ONLY transaction,
// statement_timeout and an enforced LIMIT stay in place even if this check is wrong.
// Limit to know: the system catalogs (pg_roles, pg_settings...) are readable by any Postgres role, so for
// those this check is the only barrier. They describe the database, not the company data.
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

// Allowlist, not a blocklist: Postgres has functions that run SQL passed as text or read a table by name
// (ts_stat, table_to_xml, cursor_to_xml...), and a blocklist misses the next one. Anything else is refused.
const ALLOWED_FUNCTIONS = new Set([
  // aggregates and window functions
  "count", "sum", "avg", "min", "max", "string_agg", "array_agg", "bool_and", "bool_or",
  "row_number", "rank", "dense_rank", "lag", "lead", "first_value", "last_value",
  // text
  "lower", "upper", "initcap", "trim", "btrim", "ltrim", "rtrim", "length", "char_length", "substring", "substr",
  "replace", "concat", "concat_ws", "left", "right", "position", "strpos", "split_part", "starts_with",
  // numbers
  "abs", "round", "ceil", "ceiling", "floor", "trunc", "mod", "sign",
  // dates
  "now", "date_trunc", "date_part", "extract", "age", "to_char", "to_date", "make_date", "justify_days",
  // rows
  "generate_series",
]);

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
    if (key === "CommonTableExpr") {
      const name = (value as { ctename: string }).ctename;
      // A CTE named like a catalog table would shadow it in the check, while Postgres may still resolve the
      // name to the real table (e.g. inside the CTE's own body). Every pg_catalog relation starts with pg_.
      if (/^pg_/i.test(name)) f.problems.push(`CTE name ${name} is not allowed`);
      f.ctes.add(name);
    }
    if (key === "FuncCall") {
      const names = ((value as { funcname?: { String?: { sval: string } }[] }).funcname ?? []).map((n) => n.String?.sval ?? "");
      const fn = (names[names.length - 1] ?? "").toLowerCase();
      // EXTRACT(...) parses as pg_catalog.extract: a pg_catalog prefix is fine, any other schema is not.
      const schemaOk = names.length === 1 || (names.length === 2 && names[0] === "pg_catalog");
      if (!schemaOk || !ALLOWED_FUNCTIONS.has(fn)) f.problems.push(`function ${names.join(".")} is not allowed`);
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
