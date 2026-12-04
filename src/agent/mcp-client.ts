// Connects to the MCP servers listed in mcp.config.json (the same file claude -p uses) and routes tool calls.
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

export interface ToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export class McpTools {
  private clients: Client[] = [];
  private route = new Map<string, Client>();
  defs: ToolDef[] = [];

  static async connect(configPath = "mcp.config.json"): Promise<McpTools> {
    const cfg = JSON.parse(readFileSync(configPath, "utf8")) as { mcpServers: Record<string, { command: string; args: string[] }> };
    const t = new McpTools();
    for (const [name, s] of Object.entries(cfg.mcpServers)) {
      const client = new Client({ name: `agent-${name}`, version: "0.1.0" });
      // "node" in the config means this same Node binary.
      const command = s.command === "node" ? process.execPath : s.command;
      await client.connect(new StdioClientTransport({ command, args: s.args, env: { ...process.env } as Record<string, string>, stderr: "inherit" }));
      t.clients.push(client);
      for (const tool of (await client.listTools()).tools) {
        t.route.set(tool.name, client);
        t.defs.push({ name: tool.name, description: tool.description ?? "", parameters: tool.inputSchema as Record<string, unknown> });
      }
    }
    return t;
  }

  /** Returns the tool's text output; MCP-level failures come back as an error string the model can read. */
  async call(name: string, args: Record<string, unknown>): Promise<string> {
    const client = this.route.get(name);
    if (!client) return JSON.stringify({ error: `unknown tool ${name}` });
    try {
      const res = await client.callTool({ name, arguments: args });
      return (res.content as { type: string; text?: string }[]).map((c) => c.text ?? "").join("\n");
    } catch (e) {
      return JSON.stringify({ error: (e as Error).message });
    }
  }

  async close() {
    await Promise.all(this.clients.map((c) => c.close()));
  }
}
