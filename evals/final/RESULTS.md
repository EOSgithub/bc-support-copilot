# Final results: test split (13 tickets), run once on 2026-12-04

Code frozen at commit `edb8fcc` before the run. The prompt and loop were tuned on the dev split only (25 tickets).
Index `d5d3b6dc918c` (bge-m3). Judge: `claude -p` Sonnet, key facts graded present (1) / partial (0.5) /
missing / contradicted; on dev a human agreed with 29/29 judge verdicts (10 tickets).

| | Local gpt-oss:20b + tools | Local, no tools | Claude Sonnet + tools | Claude Sonnet, no tools |
|---|---|---|---|---|
| Key fact recall (judge) | 0.76 | 0.13 | **0.95** | 0.73 |
| Tickets with all key facts | 5 / 13 | 0 / 13 | **10 / 13** | 5 / 13 |
| Answers contradicting a key fact | 1 | 4 | **0** | 1 |
| Valid structured answer | 100% | 100% | 100% | 100% |
| Gold docs page cited | 54% | 0% | 92% | 0% |
| Gold company KB cited | 100% | 0% | 100% | 0% |
| Citations returned by a tool | 100% | n/a | 100% | n/a |
| Queried the DB when needed (n=6) | 50% | 0% | 100% | 0% |
| Outdated KB followed (n=4) | 0 | 0 | 0 | 0 |
| Escalated when expected (n=1) | 0 / 1 | 0 / 1 | 1 / 1 | 0 / 1 |
| Escalated when not expected (n=12) | 0 | 0 | 1 | 2 |
| Median latency | 18.1 s | 25.7 s | 12.3 s | 8.5 s |
| Median input tokens | 9.0k | 1.6k | 12.7k | 2.7k |
| Cost (agent) | $0 (local GPU) | $0 | $0.50 | $0.20 |

Judge cost for the four runs: $0.49. Agent total: $0.70.

Reading the table:
- Tools matter most for company knowledge: without them both models miss the company rules (Claude without tools
  contradicts the insolvency procedure in T29; local without tools contradicts 4 tickets).
- Claude without tools scores well on standard Business Central procedures from its own knowledge, so the gap
  to Claude with tools (0.73 -> 0.95) is mostly company rules and DB checks.
- The local 20B model with tools is far better than without (0.13 -> 0.76) but skips the DB in half the
  tickets that need it and cites the right docs page in half.

Limits: 13 test tickets written by the author together with the KB, one run per configuration (temperature 0
still varies between runs), one judge model, human agreement checked on dev only, the judge sees the
answer text but not the cited sources.
