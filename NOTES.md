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

## Eval tickets (`evals/tickets.jsonl`, draft to review)
- 30 tickets: 20 EN, 10 IT; split 20 dev / 10 test (test: 6 EN, 4 IT, 4 with DB checks).
- Every `gold_docs` entry exists in the subset; key facts were taken from the doc text.
- `needs_db` tickets carry a `db_fixture`: **the Sunday `seed.sql` must create exactly that state**
  (items 1925-W, 1896-S, 1964-W, 1908-S, 1906-S; customers 10000-50000; vendors 30000, 40000;
  location WHITE with require pick/shipment; price list PL-50000 in Draft).
- Two tickets test honesty rather than recall:
  - T21: custom extension not in the docs → must escalate (`expect_escalation`).
  - T29: the vendor block options don't fit the request → the right answer says so.

## Still blocked (needs the owner at the PC)
- Docker Desktop + WSL2 (admin/UAC, reboot).
- `bash scripts/smoke-claude-p.sh` (nested Claude Code can't be launched by Claude Code here).
