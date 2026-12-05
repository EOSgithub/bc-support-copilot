# bc-support-copilot

[![CI](https://github.com/EOSgithub/bc-support-copilot/actions/workflows/ci.yml/badge.svg)](https://github.com/EOSgithub/bc-support-copilot/actions/workflows/ci.yml)

A demo support agent for Microsoft Dynamics 365 Business Central tickets. Given a user's ticket, it searches the
public documentation and a (synthetic) company knowledge base, runs read-only checks on a (synthetic) Business Central
database through MCP, and returns a structured answer with sources, the database checks it ran, conflicts between
sources, and whether a human should take over.

It is a portfolio project, built in a few days. All data is synthetic: no real tickets, customer data or company
documents are used.

![Demo: two tickets sent to the n8n webhook. The first is answered with a database check and the company rule; the second (a custom extension) goes to a human.](docs/demo.gif)

*`bash scripts/demo.sh`, local model, recorded on 2026-12-05. The agent's waiting time (30-50 s per ticket) is cut.*

## Results

Final run on the held-out test split (13 tickets), run once with the code frozen beforehand. The prompt and the
agent loop were tuned only on the dev split (25 tickets). Same tickets and same MCP tools in every column with tools.

| | Local gpt-oss:20b + tools | Local, no tools | Claude Sonnet + tools | Claude Sonnet, no tools |
|---|---|---|---|---|
| Key fact recall (LLM judge) | 0.76 | 0.13 | **0.95** | 0.73 |
| Tickets with all key facts | 5 / 13 | 0 / 13 | **10 / 13** | 5 / 13 |
| Answers contradicting a key fact | 1 | 4 | **0** | 1 |
| Correct docs page cited | 54% | 0% | 92% | 0% |
| Correct company KB article cited | 100% | 0% | 100% | 0% |
| Every citation returned by a tool | 100% | n/a | 100% | n/a |
| Queried the DB when the ticket needed it (n=6) | 50% | 0% | 100% | 0% |
| Followed an outdated KB article (n=4) | 0 | 0 | 0 | 0 |
| Median latency | 18 s | 26 s | 12 s | 8.5 s |
| Agent cost for 13 tickets (marginal) | $0 (local GPU) | $0 | $0.50 | $0.20 |

13 tickets is a small set, so [`evals/final/STATS.md`](evals/final/STATS.md) puts a 95% interval on every number
and compares configurations ticket by ticket (Python, `analysis/`). Tools raise recall for both models: local
+0.62 [+0.46, +0.79], better on 13 of 13 tickets; Claude +0.21 [+0.11, +0.34], better on 8, worse on none. Claude
with tools beats the local model with tools by +0.19 [+0.09, +0.31]. Claude without tools and the local model with
tools are indistinguishable here (-0.02 [-0.16, +0.13]). Rows with n of 6 or less are wide: the local model's 3/6
DB queries is anywhere from 19% to 81%. The intervals cover the choice of tickets only, not run-to-run variation
or judge errors.
What the numbers say on these tickets:
- The gap with and without tools comes mostly from company knowledge. Without tools both models miss or contradict
  company rules (Claude without tools advises paying a vendor that is under insolvency proceedings, against the
  company procedure).
- Claude scored 0.73 without tools, mostly on standard Business Central procedures; most of the gap to its column
  with tools is company rules and database checks.
- The local 20B model gains a lot from tools (0.13 → 0.76) but queries the database in only half the tickets that
  need it.

Full table and method: [`evals/final/RESULTS.md`](evals/final/RESULTS.md); raw runs and judge verdicts:
[`evals/final/runs/`](evals/final/runs). Iterations on dev: [`NOTES.md`](NOTES.md).

### How it is measured
- **Code checks** (`evals/checks.ts`): valid JSON answer, gold docs page and KB article cited, every cited id
  actually returned by a tool, `query_db` used when the ticket needs it, every reported DB check backed by a real
  query, outdated KB article followed, escalation when expected.
- **LLM judge** (`evals/judge.ts`, `claude -p` with Sonnet, no tools): grades each key fact of a ticket as present,
  partial, missing or contradicted. I checked 10 dev tickets (29 verdicts) by hand and agreed with all of them.
  The check was post-hoc, not blind: I saw the judge's verdict before deciding.
- **Baseline**: the same model with no tools, answering from its own knowledge.

### Limits
- 38 tickets in total (25 dev, 13 test), written by me together with the knowledge base. Small, and not
  independent of the data.
- One run per configuration. Answers vary between runs even at temperature 0; on dev, three prompt versions
  scored 0.74, 0.76 and 0.75 recall, which is noise.
- One judge model, and the human check covers 10 tickets only.
- The local model sometimes fails to produce a valid answer (one dev ticket: 12 turns of `submit_answer` with
  missing fields).

## Agent skill

[`plugin/skills/bc-support-ticket/SKILL.md`](plugin/skills/bc-support-ticket/SKILL.md) packages the working rules
for these MCP servers (company KB first, then the docs, look up the records the ticket names, cite only what a tool
returned, when to escalate) as a Claude Code skill, so any agent with the two servers can use them:

```bash
claude --plugin-dir plugin --mcp-config mcp.config.json    # interactive Claude Code with the skill and the tools
```

Does it make the agent better? Eval on all 25 dev tickets, Claude Sonnet via Claude Code with the MCP tools and a
minimal system prompt, no KB prefetch, no user settings or personal skills. The two arms differ only in
`--plugin-dir plugin` ([`evals/skill/STATS.md`](evals/skill/STATS.md), raw runs in `evals/skill/runs/`):

| | No skill | With skill |
|---|---|---|
| Key fact recall (judge) | 0.93 [0.88, 0.97] | 0.94 [0.91, 0.98] |
| Recall, ticket by ticket | | +0.01 [-0.03, +0.07]; better 3, worse 3, same 19 |
| Answers contradicting a key fact | 1 / 25 | 0 / 25 |
| Gold docs page cited | 21 / 24 | 23 / 24 |
| Citation not returned by a tool | 0 | 1 (T11: a doc id slightly misspelled) |
| Failed `query_db` calls (guessed table names) | 15 | 9 |
| Skill invoked | 0 / 25 | 25 / 25 |
| Median input tokens | 28.8k | 37.9k (+32%) |

On these tickets the skill does not measurably improve the answers of Claude Sonnet: with the tools and their
descriptions it already reaches 0.93, and the difference is within noise. It changes how the agent works (it
checks `list_tables` before guessing a table) at a third more input tokens. The rules in the skill come from prompt
iterations on these same dev tickets, which favours the skill, and it still shows no gain. Not measured: weaker
models such as the local 20B one, which on dev needed help in code (the KB prefetch) more than prompt rules
(see [`NOTES.md`](NOTES.md)); the eval relies on Claude Code loading the skill. Cost: $2.44 agent,
$0.50 judge (list prices, within a Claude subscription).

The "DB checks really run" code check flags answers that list a DB check without a successful query. Here those
were honest notes ("the database copy has no exchange rate table, so this could not be checked"): 6 without the
skill, 2 with it. None reported invented data.

```bash
npm run eval -- --split dev --backend claude-code --skill-eval off   # and --skill-eval on
npm run judge -- evals/results/<run>.json
```

## Architecture

```
ticket ──► n8n webhook ──► agent service (POST /tickets) ──► needs a human? ──► answered.jsonl / needs-human.jsonl
                                  │
                       agent loop (local gpt-oss via Ollama, or claude -p)
                         │                          │
                    docs-mcp (stdio)           db-mcp (stdio)
                    search_docs, get_doc       list_tables, describe_table, query_db
                         │                          │
                    Postgres + pgvector        Postgres schema bc (synthetic BC data)
                    docs + KB + helpdesk
```

- **Retrieval** (`src/search/`): 1,078 chunks (Business Central docs, 25 KB articles, 20 helpdesk notes) embedded
  with bge-m3. Default: vector search with a per-source quota (4 docs + 3 company entries). Full-text and hybrid RRF
  were measured and were worse on these tickets (long natural-language queries, a third in Italian); the table is
  in `NOTES.md`. An article marked `superseded_by` is replaced by its successor in code.
- **Company knowledge first**: before the agent starts, the top 3 company entries for the ticket text are added to
  its input, the same for every backend. On dev this removed the one answer that contradicted a company rule.
- **Read-only database access** (`src/mcp/`): `query_db` accepts free SQL, so it is defended in layers:
  - the SQL is parsed with the real Postgres parser (`libpg-query`): exactly one `SELECT`, no writes or locks
    anywhere in the tree, tables from an allowlist, functions from an allowlist;
  - it runs in a `READ ONLY` transaction with a 3 s statement timeout and a row limit;
  - each MCP server has its own database role: db-mcp can read only the `bc` schema, docs-mcp only the index.
  A review by a separate Claude session, with no context from the build, found two bypasses of an earlier version
  (a CTE named like a system catalog, and functions that read other tables); both are fixed and covered by tests
  in `tests/sql-guard.test.ts` and `tests/mcp.test.ts`.
- **Agent** (`src/agent/`): one system prompt and one answer schema (zod) for all backends.
  - `local`: my own loop against Ollama. The answer comes through a final `submit_answer` tool because gpt-oss
    ignores Ollama's structured output; the loop also handles malformed tool calls, repeated calls and a turn limit.
  - `claude-code`: `claude -p` with the same MCP servers and the answer schema. Here the agent loop is Claude
    Code's, not mine: what is mine are the tools, the retrieval and the evals.
- **Agent service** (`src/server.ts`): `POST /tickets` with `{"text": "..."}` returns the answer, the tool trace,
  latency and token usage; `GET /health` lists the MCP tools. It listens on 127.0.0.1 only and runs one ticket at a time.
- **n8n** (`n8n/workflow.json`): webhook → agent service → a Code node decides whether a human must take over (no
  valid answer, escalation, or low confidence) → one JSONL line per ticket. n8n can write only to `n8n/results/`.

Everything is meant to run on one machine: all ports bind to 127.0.0.1, and the database passwords in
`.env.example` and `docker-compose.yml` are local development defaults, not secrets.

## Run it

Requirements: Docker, Node 22, and [Ollama](https://ollama.com) running on the host (embeddings need it for every
backend). The local agent needs `gpt-oss:20b`, about 12 GB of VRAM at 32k context; without such a GPU, use the
`claude-code` backend, which needs your own Claude Code installation (this repository does not provide any login).

```bash
ollama pull bge-m3 && ollama pull gpt-oss:20b
cp .env.example .env
npm install
docker compose up -d            # Postgres + pgvector, n8n (both on 127.0.0.1 only)
bash scripts/fetch-docs.sh      # sparse clone of the Business Central docs into data/
npm run ingest                  # chunk + embed docs, KB and helpdesk notes (about a minute on a GPU)
npm run db:seed                 # synthetic BC schema and read-only roles
npm test                        # needs the database from the steps above

npm run ask -- T02              # one ticket from evals/tickets.jsonl, local model
npm run ask -- T02 --backend claude-code
npm run eval -- --split dev     # code checks; add --no-tools for the baseline
npm run judge -- evals/results/<run>.json

npm run serve                   # agent service on 127.0.0.1:8787
npm run n8n:import              # import and publish the n8n workflow
curl -X POST localhost:5678/webhook/ticket -H 'content-type: application/json' \
  -d '{"text": "Customer 30000 is blocked and I cannot post the order"}'
```

The statistics report needs only Python 3.11+ (standard library; pytest for its tests):

```bash
cd analysis && python -m pytest                                      # stats checked against reference values
cd .. && PYTHONPATH=analysis python -m evalstats evals/final/runs     # prints evals/final/STATS.md
```

CI (`.github/workflows/ci.yml`) runs the typecheck and the tests on every push, against Postgres + pgvector with the
seeded data, and fails if the database is missing instead of skipping its tests. It has no Ollama, so the three
`docs-mcp` tests that need the search index run only locally; the agent and the evals are not part of CI. A second
job runs the Python tests, which also check that `STATS.md` matches the committed runs and that the Python numbers
equal the ones the TypeScript harness wrote.

On Git Bash for Windows, prefix `docker compose exec` commands with `MSYS_NO_PATHCONV=1`.

## Data

- **Company knowledge base** (`kb/`): 25 articles (2019-2025, English and Italian) and 20 closed helpdesk notes for
  the fictional company CRONUS. Like a real one, it has company-specific setup, duplicates, drafts and entries that
  went out of date without being marked. All of it was invented for this demo.
- **Database** (`db/seed.sql`): a small Business Central-like schema (15 tables) with the records the tickets refer to.
- **Tickets** (`evals/tickets.jsonl`): 38 tickets with key facts, gold sources, and whether they need the database
  or an escalation.

## Documentation source and license

The documentation is taken from [MicrosoftDocs/dynamics365smb-docs](https://github.com/MicrosoftDocs/dynamics365smb-docs),
© Microsoft, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The texts are split into chunks and indexed locally; they are not redistributed in this repository.

The code is licensed under MIT (see `LICENSE`).
