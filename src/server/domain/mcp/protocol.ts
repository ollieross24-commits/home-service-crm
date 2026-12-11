import "server-only";
import { z } from "zod";
import type { Actor } from "../_core/actor";
import { toResult } from "../_core/command";
import { MCP_TOOLS, toolByName } from "./tools";

/**
 * A small, stateless Model Context Protocol server over HTTP POST (tools only). No sessions and no streaming: every
 * request is answered with one JSON reply. Written by hand, so there is no extra package to keep up to date.
 */

/** Protocol versions this server speaks, newest first. */
export const MCP_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;

const SERVER_INFO = { name: "Squall", title: "Squall CRM", version: "1.0.0" };
const INSTRUCTIONS =
  "Squall is a home-service CRM. Use the tools to look up customers, jobs, estimates, invoices and leads. Amounts are in cents. Dates are in the business's local time. Nothing here sends messages to customers.";
const MAX_TEXT = 60_000;

export type McpContext = { actor: Actor; allowChanges: boolean };
export type McpReply = { status: number; body?: unknown };

const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
const rpcResult = (id: unknown, result: unknown) => ({ jsonrpc: "2.0", id, result });

function visibleTools(ctx: McpContext) {
  return MCP_TOOLS.filter((t) => !t.write || ctx.allowChanges);
}

function schemaFor(t: (typeof MCP_TOOLS)[number]) {
  const { $schema: _s, ...rest } = z.toJSONSchema(t.schema) as Record<string, unknown>;
  return rest;
}

const request = z.object({ jsonrpc: z.literal("2.0"), id: z.union([z.string(), z.number()]).optional(), method: z.string(), params: z.record(z.string(), z.unknown()).optional() });

async function one(ctx: McpContext, raw: unknown): Promise<unknown | null> {
  const parsed = request.safeParse(raw);
  if (!parsed.success) return rpcError((raw as { id?: unknown } | null)?.id, -32600, "Invalid request");
  const { id, method, params } = parsed.data;
  const isNotification = id === undefined;
  if (isNotification) return null; // initialized, cancelled and the like need no reply
  switch (method) {
    case "initialize": {
      const asked = typeof params?.protocolVersion === "string" ? params.protocolVersion : "";
      const version = (MCP_VERSIONS as readonly string[]).includes(asked) ? asked : MCP_VERSIONS[0];
      return rpcResult(id, { protocolVersion: version, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS });
    }
    case "server/discover":
      // Newer revisions of the protocol ask for this in place of initialize.
      return rpcResult(id, { supportedVersions: [...MCP_VERSIONS], capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS });
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, {
        tools: visibleTools(ctx).map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: schemaFor(t),
          annotations: { title: t.title, readOnlyHint: !t.write, destructiveHint: false, idempotentHint: !t.write, openWorldHint: false },
        })),
      });
    case "tools/call": {
      const name = typeof params?.name === "string" ? params.name : "";
      const tool = toolByName(name);
      if (!tool || !visibleTools(ctx).includes(tool)) return rpcError(id, -32602, `Unknown tool: ${name || "(none)"}`);
      const args = tool.schema.safeParse(params?.arguments ?? {});
      if (!args.success) return rpcResult(id, { isError: true, content: [{ type: "text", text: `Invalid arguments: ${args.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")}` }] });
      try {
        const data = await tool.run(ctx.actor, args.data as never);
        let text = JSON.stringify(data, null, 1);
        if (text.length > MAX_TEXT) text = `${text.slice(0, MAX_TEXT)}\n…cut short. Ask for fewer rows or a narrower search.`;
        return rpcResult(id, { content: [{ type: "text", text }] });
      } catch (e) {
        // A refusal or a missing record is an answer for the model to read, not a protocol failure.
        const r = toResult(e);
        return rpcResult(id, { isError: true, content: [{ type: "text", text: r.ok ? "Something went wrong." : r.error.message }] });
      }
    }
    default:
      return rpcError(id, -32601, `Method not found: ${method}`);
  }
}

/** One HTTP POST body in, one reply out. */
export async function handleMcp(ctx: McpContext, body: unknown): Promise<McpReply> {
  if (Array.isArray(body)) {
    if (body.length === 0 || body.length > 20) return { status: 400, body: rpcError(null, -32600, "Send 1 to 20 requests") };
    const out = (await Promise.all(body.map((b) => one(ctx, b)))).filter((x) => x !== null);
    return out.length ? { status: 200, body: out } : { status: 202 };
  }
  const r = await one(ctx, body);
  return r === null ? { status: 202 } : { status: 200, body: r };
}
