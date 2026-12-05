---
name: bc-support-ticket
description: Answer a Microsoft Dynamics 365 Business Central support ticket with the docs-mcp and db-mcp tools - find the company rule and the standard procedure, check the records the ticket names in the database, cite only what the tools returned, and say when a human must take over. Use for any Business Central ticket, question or error report (sales, purchasing, inventory, warehouse, finance, posting, blocked records), in English or Italian.
---

# Answering a Business Central support ticket

You have two MCP servers. Use them in this order; the steps exist because skipping them is what goes wrong.

| Tool | What it gives you |
|---|---|
| `search_docs(query, sources?, k?)` | Hits from `docs` (official Business Central documentation), `kb` (company knowledge base) and `helpdesk` (closed company tickets), each with `doc_id`, `status`, `updated_at` and, for replaced articles, `replaces` |
| `get_doc(doc_id)` | The whole page or article, when an excerpt is not enough |
| `list_tables`, `describe_table(table)` | The read-only company database: tables and columns |
| `query_db(sql)` | One `SELECT`; values are text, so quote them (`WHERE no = '30000'`) |

## 1. Company knowledge first

Search `sources: ["kb", "helpdesk"]` with the ticket's own words before anything else. Company rules decide what
the support team may do: who must approve, which queue to use, what is forbidden.

- A rule that forbids an action or names who must do it is binding. Never suggest that action, not even as an
  alternative; say who to ask instead.
- KB articles go stale. Compare `updated_at` and `status`. A hit with `replaces` is the newer article: follow it,
  not the one it replaces. A `draft` article or an incomplete procedure is a reason to escalate, not to guess.

## 2. Then the standard procedure

Search `sources: ["docs"]` for the Business Central procedure and cite the page, even when the KB already answers:
the KB says what the company decided, the docs say how the feature works. If the first hits miss, search again
with the field and page names you just learned. Use `get_doc` when the excerpt leaves out conditions or steps.

## 3. Check the data the ticket names

If the ticket names a record (customer, vendor or item number, location code, order or price list number), look
it up before answering: the cause is often in that record (a `Blocked` value, a credit limit, a missing setup).
Use `list_tables` and `describe_table` to find the columns, then one `SELECT` on that record.

Report only queries you actually ran, with their real results. Never describe a check you did not make.

## 4. Write the answer

- Solution as short numbered steps, in the ticket's language (English or Italian).
- Keep the conditions, exceptions and alternatives of the sources you cite (for example both Correct and Cancel,
  or what changes once an invoice is paid). Never invent pages, fields, menus or company procedures.
- Cite only `doc_id`s that a tool returned in this conversation.
- When sources disagree (an old KB article against a newer one or the docs), follow the newer one and list the
  disagreement under conflicts with the reason.
- Escalate when the sources don't cover the case (for example a custom extension's own error code), a company
  procedure is a draft or incomplete, or the fix needs a decision or permission the support team doesn't have.
  Say who should take over if a source names them.
