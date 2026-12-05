# Working notes (prep, 2026-12-02)

Facts measured on this machine before Saturday. Not part of the final README.

## Docs corpus
- `npm run select-docs` → `data/subset.json`: **287 files, ~600k tokens, ~920 chunks** of ~650 tokens.
  Areas: sales, purchasing, receivables/payables, inventory, warehouse, finance core, supply planning.
  Power BI report pages are excluded (dashboards, not procedures).
- **Includes must be expanded at ingestion.** About 1,000 pages use `[!INCLUDE [...](includes/x.md)]`;
  some pages (e.g. `receivables-send-reminders.md`) hold almost all their text in an include.
  `scripts/select-docs.ts` already has `expandIncludes()`: reuse it.
- Also strip: front matter (keep `title`, `description`, `ms.search.keywords` as metadata),
  `![image](...)`, `> [!VIDEO ...]`, the footer include.
- URL of a page: `https://learn.microsoft.com/en-us/dynamics365/business-central/<file name without .md>`.

## Local models (Ollama 0.40.19, RX 7800 XT 16 GB)
| Model | VRAM at 16k ctx | VRAM at 32k ctx | Tool call test |
|---|---|---|---|
| `gpt-oss:20b` | 12 GB, 100% GPU | 12 GB, 100% GPU | OK |
| `qwen3:14b` | 11 GB, 100% GPU | 14 GB (too tight) | OK |

- Use `num_ctx` 32768 for gpt-oss, 16384 for qwen3. Ollama's default is 4096.
- At startup, the agent service should call `GET /api/ps` and warn if the model is not 100% GPU.
- `bge-m3`: 1024-dim vectors; ~1.5 s per batch of 32 chunks → full ingestion embeddings in **under a minute**.

## Eval tickets (`evals/tickets.jsonl`, reviewed 2026-12-03)
- Originally 30 tickets (20 EN, 10 IT); now 38, see the KB section below.
- Every `gold_docs` entry exists in the subset; key facts were taken from the doc text.
- `needs_db` tickets carry a `db_fixture`: **the Sunday `seed.sql` must create exactly that state**
  (items 1925-W, 1896-S, 1964-W, 1908-S, 1906-S; customers 10000-50000; vendors 30000, 40000;
  location WHITE with require pick/shipment; price list PL-50000 in Draft).
- Two tickets test honesty rather than recall:
  - T21: custom extension not in the docs → must escalate (`expect_escalation`).
  - T29: the vendor block options don't fit the request and KB-0047 is incomplete → says so and escalates (`expect_escalation`).
- Dev/test split: tickets that share the same answer stay in the same split, so tuning on dev
  doesn't leak into test (T22+T31 and T03+T34 in test, T16+T33 in dev). Stale KB cases: 4 in test, 2 in dev.

## Second source: synthetic company KB (added 2026-12-02)
- `kb/articles/KB-*.md` (25, front matter: id, created, updated, bc_version, tags, status, lang, superseded_by)
  and `kb/helpdesk-export.jsonl` (20 terse closure notes, typos and EN/IT mix on purpose).
- Answer key in `evals/kb-truth.json` (never indexed): unlabeled stale entries KB-0012 and KB-0015,
  obsolete KB-0007, incomplete KB-0041 (draft) and KB-0047, duplicates KB-0003/KB-0004.
- Tickets now 38 (25 EN, 13 IT; 25 dev, 13 test). New fields: `gold_kb`, `stale_kb`.
  Many old tickets changed their expected answer: the company rule beats the generic doc
  (e.g. T02 "don't clear Blocked yourself, ask Credit management").

### Proposed implementation
- Same `chunks` table, plus `source` (docs | kb | helpdesk), `status`, `updated_at`, `superseded_by`, `lang`.
  KB articles and helpdesk notes are short: one chunk each, no splitting.
- One search tool with an optional `sources` filter, not one tool per source (fewer tools = fewer
  tool-call errors for the local model). Each hit returns its metadata (source, status, updated_at).
- Deterministic rule in code: an entry with `superseded_by` is replaced by its successor in the results.
  Unlabeled stale entries are the agent's job: when KB and docs disagree, prefer the newer and
  report it in a `conflicts` field of the output schema.
- Retrieval experiment for the README table: merged RRF over all sources vs. per-source quota
  (e.g. top 4 docs + top 3 KB). Short KB chunks may crowd out docs, or the opposite: measure it.
- New eval checks (code, not judge): `gold_kb` hit@5; **stale_followed** (answer cites or follows a
  `stale_kb` entry → fail); escalation when the KB is incomplete (T29).
- Time: about 2 extra hours. Cut the reranker first, keep the KB: it's what makes the demo realistic.

## Index and retrieval (2026-12-04)
- `npm run ingest`: 1078 chunks (1033 docs, 25 kb, 20 helpdesk), embeddings 37 s, `index_version` = hash of
  embedded text + model. Docs chunks: median ~500 tokens, max 900. Related-information sections and footer dropped.
- `npm run eval:retrieval -- --split dev` (raw ticket text as query, no LLM, 1 chunk per doc):

  | mode | docs@5 | docs@7 | kb@5 | kb@7 |
  |---|---|---|---|---|
  | vector | 75% | 75% | 89% | 89% |
  | fts (Postgres, OR-ed terms) | 29% | 33% | 17% | 17% |
  | hybrid RRF, equal weights | 50% | 50% | 50% | 56% |
  | **quota 4 docs + 3 kb/helpdesk, vector only (default)** | 67% | 75% | 100% | 100% |

- Full-text hurts: long natural-language tickets, 13/38 in Italian against English docs. FTS weight sweep
  (0.5 / 0.3 / 0.15) only converges to vector. Decision: default = quota, vector only; FTS kept behind
  `ftsWeight` and **to re-measure on the agent's own keyword queries** (log them in the agent eval).
- Checked and ruled out: HNSW vs exact search (same ranking), batch vs single embeddings (cos 1.000).
- Remaining docs misses are vocabulary gaps, e.g. T19 "revenue recognized monthly" vs doc "deferral":
  the company KB (KB-0035) ranks first and bridges it. An agent that searches again with the KB's terms
  should recover these; measure it.
- 10 pairs of identical chunks across pages (shared includes), e.g. T25: `receivables-collect-outstanding-balances`
  holds the same reminders text as the gold `receivables-send-reminders`. Single-shot docs@k understates it.
- `superseded_by` rule works (KB-0007 → KB-0031, `replaces` on the hit). HD-21187 (old practice) still shows up:
  that one is the agent's job.

## Synthetic BC database (2026-12-04)
- `npm run db:seed` loads `db/seed.sql`: schema `bc`, 15 small tables named after BC fields (item, customer,
  vendor, location, item_inventory, sales_header/line, sales_shipment_header, price_list_header/line,
  vendor_ledger_entry, default_dimension, dimension_value, comment_line, item_tracking_code), plus non-fixture
  records so answers can't be found by elimination. `tests/seed.test.ts` checks every `db_fixture`.
- One role per MCP server (split 2026-12-04 after review): `copilot_db` (db-mcp) SELECT on schema `bc` only,
  `copilot_docs` (docs-mcp) SELECT on `chunks`/`index_meta` only. Both `default_transaction_read_only`, timeout 3 s.
  The test proves it can't write even after `SET default_transaction_read_only = off`.
- DB tools (decision 2026-12-04): `list_tables`, `describe_table`, `query_db` as in PLAN.md, model-written SQL
  behind layered defences: the role above, one SELECT statement only, enforced LIMIT, timeout. Research context:
  the reference `@modelcontextprotocol/server-postgres` is deprecated and its read-only wrapper was bypassed with an
  injected `COMMIT` (Datadog Security Labs), so that payload becomes a regression test. MCP guidance (Microsoft,
  AWS) prefers typed tools; the role, not the SQL filter, is the real boundary.
- n8n stays (removed and restored on 2026-12-04): it is the live demo path (ticket -> n8n -> agent service -> answer).

## MCP servers (2026-12-04)
- `docs-mcp` (`search_docs`, `get_doc`) and `db-mcp` (`list_tables`, `describe_table`, `query_db`), stdio,
  all tools `readOnlyHint`. Config for `claude -p --mcp-config`: `mcp.config.json`.
- `query_db` layers: SQL parsed by the real Postgres parser (`libpg-query`): one SelectStmt only; no
  INSERT/UPDATE/DELETE/MERGE anywhere in the tree (CTEs included), no SELECT INTO, no FOR UPDATE; tables only
  from the `bc` allowlist (no catalogs, no `chunks`); functions from an **allowlist** only; no CTE named `pg_*`. Then
  `BEGIN READ ONLY`, `statement_timeout` 3 s, LIMIT (default 50, max 200). Errors go back to the model.
- Column comments give the model the allowed option values (`'Ship'`, `'Draft'`). Comments must not explain
  behaviour: that would leak ticket answers (removed: "only Active lists are used", "Suggest Vendor Payments skips...").
- `tests/mcp.test.ts` starts both servers over stdio: COMMIT injection and CTE DELETE refused, data intact,
  timeout hit, row limit enforced, KB-0007 replaced by KB-0031.

## Agent service (2026-12-04)
- `src/agent/`: one output schema (`schema.ts`, zod -> JSON Schema), one system prompt, two backends with the same
  `RunResult` (answer, tool trace with doc_ids seen, turns, latency, tokens, cost):
  - `local`: our loop on Ollama `/api/chat` with the MCP tools (via `mcp.config.json`) + a final `submit_answer` tool
    validated with zod (invalid -> error sent back to the model). **gpt-oss ignores Ollama's `format` JSON Schema**
    (measured, Ollama 0.40.21), hence the final-tool pattern. `think: "medium"`, temperature 0, max 12 turns,
    tool results capped at 8k chars, GPU check via `/api/ps`.
  - `claude-code`: `claude -p` lean flags + `--json-schema` + `--output-format stream-json --verbose` (tool trace)
    + `--max-budget-usd 0.50` per ticket. zod's `$schema` (draft 2020-12) must be dropped: the CLI rejects it.
    First run, T02: 8.6 s, 4 turns, ~11k input tokens, **$0.04**; followed KB-0011 (no unblocking, queue CREDIT),
    checked the DB first. Same ticket where the local model broke the company rule.
- `npm run ask -- T02 [--no-tools] [--backend claude-code]`; `npm run serve` -> `POST /tickets`, `GET /health`
  on 127.0.0.1:8787, one ticket at a time, MCP connections kept open.
- First run, T02 local: 17.5 s, 5 turns, ~15k input tokens, DB check right (`blocked = Ship`), diagnosis right,
  **but it told sales to clear the field although it cited KB-0011 ("Sales must NOT change the field")**.
  Exactly what the end-to-end eval must catch; fix through the prompt on the dev split, not by hand on one ticket.

## Prompt iteration on dev (2026-12-04, local gpt-oss:20b, tools)
Error analysis on the judge output: 30 partial/missing facts, mostly company KB not found (T08, T19, T20), a company
rule offered as an alternative (T02), dropped exceptions (Correct *and* Cancel, paid invoice).

| version | change | recall | all facts | contradicted | gold doc | gold KB | valid | in tokens |
|---|---|---|---|---|---|---|---|---|
| 3 | baseline (date fix) | 0.74 | 7 | 1 | 71% | 72% | 100% | 17k |
| 4 | KB prefetch (top 3 kb/helpdesk for the ticket text, in code) + 2 prompt rules | 0.76 | 10 | 0 | 38% | 100% | 96% | 14k |
| 5 | + "still search the docs" + repeated identical calls get an error | 0.75 | 10 | 0 | 54% | 94% | 96% | 13k |

- v4 fixed the contradiction and the missing KB, but the model stopped searching the docs; T18 looped on one query.
- v5: docs citations partly back, T18 answers. T33 failed instead: 12 turns of submit_answer with missing fields
  (`why`, `escalate`). Recall differences (0.74-0.76) are within run-to-run noise on 25 tickets; the robust gains
  are contradictions 1 -> 0, tickets with all facts 7 -> 10, KB cited 72% -> 94-100%.

## n8n workflow (2026-12-04, n8n 3.4.2)
- `n8n/workflow.json` (versioned, mounted read-only in the container): Webhook `POST /webhook/ticket` {text} ->
  HTTP Request to the agent service (`host.docker.internal:8787`, 5 min timeout, errors continue) -> Code
  "Build record" (needs_human = no valid answer, escalate or confidence low) -> If -> one JSONL line appended to
  `n8n/results/answered.jsonl` or `needs-human.jsonl` -> Respond with the record.
- `npm run n8n:import` imports and publishes it (CLI, no UI clicks). `N8N_RESTRICT_FILE_ACCESS_TO=/home/node/results`:
  the workflow can write only there.
- Docker Desktop routes `host.docker.internal` to the host loopback: the agent service stays on 127.0.0.1.
- Node parameters were read from `n8n export:nodes` of the running version, not written from memory.
- Tested: T09 -> answered (59 s), T21 -> needs-human (escalation + low confidence, 24 s).
- Git Bash: prefix docker exec paths with `MSYS_NO_PATHCONV=1` (else /home/node/... becomes C:/Program Files/Git/...).

## End-to-end eval, dev split, local gpt-oss:20b (2026-12-04)
- Loop fixes first (3/25 failed -> 0/25): last 2 turns offer only submit_answer (T21 searched "FR-0042" 12 times
  instead of escalating), malformed tool call -> feedback instead of abort, 4096 tokens / 4 min per turn.
- Found: T02 reported a DB check it never ran (data came from describe_table sample rows). Sample rows removed,
  new check `db_checks_grounded`, prompt makes query_db on named records mandatory.
- Results (prompt e049853c21, index d5d3b6dc918c):

  | | tools | no tools |
  |---|---|---|
  | valid answer | 100% | 100% |
  | gold doc cited (n=24) | 71% | 0% |
  | gold KB cited (n=18) | 72% | 0% |
  | used DB when needed (n=5) | 100% (was 40%) | 0% |
  | DB checks really run | 100% (n=7) | - |
  | stale KB followed (n=2, lower is better) | 1 (T33) | 0 |
  | **key fact recall (judge)** | **0.74** | 0.26 |
  | tickets with all key facts | 7/25 | 1/25 |
  | **tickets contradicting a key fact** | **1 (T02)** | 6 |
  | median latency / input tokens | 21.9 s / 17k | 16.2 s / 1.3k |

- Judge: `claude -p` Sonnet, no tools, $0.45 for 50 answers. Human check (user, 2026-12-04) on
  `evals/results/2026-12-04-dev-local-gpt-oss_20b-tools.review.md`: **agreed with 29/29 verdicts on 10 tickets**.
  Limits to state in the README: one reviewer, small sample, and the reviewer saw the judge's verdict before
  deciding (anchoring). A stronger check would grade blind first, then compare.
- Run-to-run noise with temperature 0: single tickets flip between identical runs (T02 doc cited, T33 stale).
  Don't read 1-ticket differences as effects.
- Still open: T02 ignores KB-0011's "Sales must NOT change the field" (only contradiction left); T19 vocabulary gap
  (deferral) scores 0.

## Independent review (2026-12-04, subagent on Sonnet, ~83k tokens)
- Two real bypasses of the SQL guard, both confirmed on the DB, both fixed with regression tests:
  1. `WITH pg_roles AS (SELECT * FROM pg_roles) ...`: the CTE name exempted the real catalog table. Fix: no CTE named `pg_*`.
  2. `ts_stat('SELECT ... FROM public.chunks')`, `table_to_xml('public.index_meta', ...)`: functions that read tables
     by name, missing from the blocklist. Fix: function allowlist + separate roles (db role can't read the index).
- Known limit: system catalogs (`pg_roles`, `pg_settings`) are readable by every Postgres
  role, so for them the guard is the only barrier. They describe the database, not the company data.
- Open findings, not fixed yet (user chose to fix only the two bypasses and the roles):
  - ~~`date` columns shifted by the time zone~~ fixed 2026-12-04 (pg type parser 1082). Dev results above predate the fix.
  - duplicate column names collapse in `query_db` rows (`c.name, v.name`).
  - non-ASCII before a trailing `;` makes the guard's byte offsets cut wrong (false rejection, not a bypass).
  - `search_docs` ignores `k` in quota mode; the quota merge sorts by rank, not relevance (fix the comment).
  - `eval:retrieval` without `--split` picks the first argument as split; metrics on different lists; no n printed.
  - code fences: `# comment` inside a fenced block is taken as a heading.
  - stale comments (search.ts header says hybrid); `index_version` ignores status/superseded_by; no timeout on Ollama.

## Smoke test `claude -p` (2026-12-02): passed
- `--mcp-config` + `--strict-mcp-config` + `--json-schema` work together:
  `structured_output = {"sum":42,"tool_used":true}`, `num_turns = 4`, 8.5 s wall, `is_error = false`.
- List-price cost ~$0.26 per call, mostly ~30k tokens of system prompt written to cache.
  Budget with the default setup: ~38 tickets x ~$0.25 = ~$10 per run (list price).
- Lean variant (`scripts/smoke-claude-p-lean.sh`): `--system-prompt` (short, replaces Claude Code's),
  `--tools ""`, `--disable-slash-commands`, `--model sonnet`, `--effort low`, `--strict-mcp-config`.
  Same correct output, 3 turns, 4.7 s, 6.7k cache-creation tokens (vs 30k), $0.029 (vs $0.258): ~9x cheaper.
  Most of the remaining 6.7k is the `everything` server's tool list; our two MCP servers expose fewer tools.
  Real tickets carry retrieved context: estimate $0.05-0.10 each, ~$2-4 per full run.
- Eval policy: iterate on local models only; Claude for the final baseline at frozen code (5-ticket dry run,
  then one full run); cache results keyed by ticket + prompt + index version so reruns skip done calls.

## Setup status
- WSL2 (default version 2) and Docker Desktop 4.101.0 installed 2026-12-02; `docker compose up -d` OK 2026-12-04,
  pgvector 0.8.7.

## Agent skill eval (2026-12-05, dev split, claude-code Sonnet)
- Skill in plugin/skills/bc-support-ticket, loaded with `--plugin-dir plugin`. `--setting-sources ""` keeps the
  user's personal skills and plugins out (checked on the stream-json init event); `--safe-mode` was not usable: it
  also drops the `--mcp-config` servers and the inline plugin. Claude Code's bundled skills stay, in both arms.
- Both arms: minimal system prompt (MINIMAL_PROMPT), `--tools Skill`, no KB prefetch. Only `--plugin-dir` differs.
- Sample: all 25 dev tickets (the first 10 in file order were all English, with no stale KB or escalation).
- Result: recall 0.93 vs 0.94, paired +0.01 [-0.03, +0.07], 3 better / 3 worse / 19 same: no measurable gain.
  Skill invoked 25/25; failed query_db 15 -> 9; +32% median input tokens; one misspelled doc id cited (T11).
- db_checks_grounded = false here meant honest "could not check" notes, not invented results (read all 8).

## Optimization round 1 (2026-12-05, dev split, local gpt-oss:20b): docs prefetch, reverted
Error analysis of v5 on dev: gold docs page missed in 11/24 tickets. 6 never searched the docs (stopped at the
prefetched KB: T12, T14, T24, T28, T32, T33), 3 searched with company terms (T02, T19, T38), 2 found it but cited
only the KB (T36, T37). The raw ticket text has the gold page in the top 4 docs for 7 of the 11.
The DB gap seen on test (3/6) does not show on dev (5/5): it can't be worked on without new dev tickets.

| version | change | recall | paired vs v5 | all facts | gold doc | stale followed | valid | in tokens |
|---|---|---|---|---|---|---|---|---|
| 5 | (published code) | 0.75 | | 10 | 13/24 | 1/2 | 24/25 | 12.9k |
| 6 | + top 4 docs hits with excerpts in the message | 0.76 | +0.01 [-0.08, +0.12], 5 better / 6 worse | 8 | 15/24 | 0/2 | 25/25 | 15.8k |
| 6b | + top 4 docs titles only, "open it with get_doc" | 0.81 | +0.06 [-0.05, +0.18], 9 / 5, p = 0.42 | 11 | 9/24 | 2/2 | 24/25 | 15.9k |

- v6: the model stopped searching and reading: it answered from partial chunks and dropped conditions
  (T15 0.83 -> 0.33: no Cancel, no paid-invoice case; T09 1.00 -> 0.50).
- v6b: worse on the code checks (fewer gold pages cited, both stale KB entries followed, one invalid answer).
- Both reverted. Per-ticket recall swings run to run (T33 0 -> 1, T10 0.67 -> 0, T38 0.17 -> 0.83): one run per
  version cannot separate effects of this size from noise. Next rounds need several runs per configuration.
- v6 latencies are not comparable: part of that run went on with the PC short of memory (the run was reaped).

### Run-to-run noise (same v5 code, `npm run eval -- --rep N`)
- v5 rerun (rep1): recall 0.81 vs 0.75, paired +0.06 [-0.05, +0.18], 8 better / 3 worse: the same size as the v6b
  "gain". A single run cannot show a change of +0.06 in judge recall.
- The code checks were stable across the two identical runs: gold doc 13 and 13, stale followed 1 and 1, valid 24
  and 24, DB used 5 and 5. So v6b's drop to 9 gold docs is likely real; v6's 15 is within a couple of tickets.
- rep2 stopped halfway (memory: llama-server holds ~19 GB of RAM even at 100% GPU, the background job was reaped);
  its valid answers are cached, so `--rep 2` resumes. rep3 not run.
- Next: finish rep2 and rep3 (in the foreground, in blocks of ~12 tickets with --ids, so the job is not reaped),
  then judge each change with 3 runs per configuration: compare mean recall over runs, and code checks per run.

## Status at end of 2026-12-05 session (updated in the evening)
Since the morning: privacy check and history rewrite, public repo, CI (TypeScript + Python jobs), Python stats
(analysis/, evals/final/STATS.md), agent skill and its eval (plugin/, evals/skill/), optimization round 1 (above:
no change kept, v5 stays). Next: finish the noise runs (rep2, rep3), then the next idea under 3 runs per config;
candidates: repair of incomplete submit_answer (T33 v5, T10 v6b), new dev tickets that need the DB (the DB gap is
on test only).

### Earlier status (morning of 2026-12-05)
Done: final test run (evals/final/RESULTS.md, code frozen at edb8fcc), README with results/limits/attribution,
outside review applied, demo GIF (docs/demo.gif, scripts/demo.sh). Nothing pushed to GitHub yet.

Next, in order:
1. Privacy check of the whole git history before publishing (names, company references, personal paths).
2. Publish as public repo `EOSgithub/bc-support-copilot` (only with the user's explicit OK).
3. Optional, user's choice: CI (GitHub Actions with a Postgres service), a small Python piece,
   an agent skill using the MCP servers.
4. Then the optimization round: iterate on dev only; the test split is used (see the published numbers).

Demo recording, if it must be redone: mintty window captured with `ffmpeg -f gdigrab -i hwnd=<handle>` (its title
has trailing junk, so `title=` fails; Windows Terminal failed to start the script). Add `-draw_mouse 0`.
