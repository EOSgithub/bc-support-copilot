// Agent service: small REST API in front of the agent, called by the n8n workflow.
//   POST /tickets  {"text": "...", "backend"?: "local"|"claude-code", "tools"?: boolean}  -> RunResult
//   GET  /health
// Tickets run one at a time: there is one GPU. MCP connections stay open between requests.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { z } from "zod";
import { McpTools } from "./agent/mcp-client.js";
import { runTicket } from "./agent/run.js";

const PORT = Number(process.env.PORT ?? 8787);
// 127.0.0.1 by default; set HOST=0.0.0.0 only if the n8n container cannot reach the host otherwise.
const HOST = process.env.HOST ?? "127.0.0.1";
const MAX_BODY = 20_000;

const TicketRequest = z.object({
  text: z.string().min(5).max(5_000),
  backend: z.enum(["local", "claude-code"]).optional(),
  tools: z.boolean().optional(),
});

const mcp = await McpTools.connect();
let queue: Promise<unknown> = Promise.resolve();

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new Error("body too large");
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: true, tools: mcp.defs.map((t) => t.name) });
    if (req.method !== "POST" || req.url !== "/tickets") return send(res, 404, { error: "not found" });

    const parsed = TicketRequest.safeParse(JSON.parse((await readBody(req)) || "{}"));
    if (!parsed.success) return send(res, 400, { error: "invalid request", details: parsed.error.issues });
    const { text, backend, tools } = parsed.data;

    const job = queue.then(() => runTicket(text, { backend, tools, mcp }));
    queue = job.catch(() => {});
    const result = await job;
    console.log(`${new Date().toISOString()} ${result.backend} ${result.answer ? "ok" : "fail"} ${result.latencyMs} ms`);
    return send(res, 200, result);
  } catch (e) {
    return send(res, (e as Error).message === "body too large" ? 413 : 500, { error: (e as Error).message });
  }
});

server.listen(PORT, HOST, () => console.log(`agent service on http://${HOST}:${PORT}`));
const shutdown = async () => {
  server.close();
  await mcp.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
