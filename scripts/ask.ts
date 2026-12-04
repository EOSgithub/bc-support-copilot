// Ask the agent one ticket from the command line.
// Usage: npm run ask -- T02            (ticket id from evals/tickets.jsonl)
//        npm run ask -- "free text"    [--backend local|claude-code] [--no-tools] [--model gpt-oss:20b]
import { readFileSync } from "node:fs";
import { runTicket } from "../src/agent/run.js";
import type { Backend } from "../src/agent/types.js";

const args = process.argv.slice(2);
const flag = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const input = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--backend") && !args[i - 1]?.startsWith("--model"));
if (!input) throw new Error("Give a ticket id (T02) or the ticket text");

const ticket = /^T\d+$/.test(input)
  ? (readFileSync("evals/tickets.jsonl", "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)).find((t) => t.id === input)?.text as string)
  : input;
if (!ticket) throw new Error(`Ticket ${input} not found`);

console.error(`> ${ticket}\n`);
const result = await runTicket(ticket, {
  backend: (flag("--backend") as Backend) ?? undefined,
  tools: !args.includes("--no-tools"),
  model: flag("--model"),
});
console.log(JSON.stringify(result, null, 2));
