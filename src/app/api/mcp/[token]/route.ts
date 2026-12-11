import { resolveMcpLink } from "@/server/domain/mcp/links";
import { handleMcp } from "@/server/domain/mcp/protocol";
import { rateLimit } from "@/server/security/rate-limit";

/**
 * Claude and ChatGPT connect here (POST /api/mcp/<secret>). Unknown or revoked links get a plain 404 and the secret
 * never appears in a response.
 */
const JSON_HEADERS = { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex" };

async function secretFrom(req: Request, params: Promise<{ token: string }>) {
  const { token } = await params;
  // Clients that can send a header (Claude Code, desktop apps) may use /api/mcp/connect with a bearer token instead.
  if (token === "connect") return req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  return token;
}

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const secret = await secretFrom(req, params);
  if (!(await rateLimit(`mcp:${secret.slice(0, 16)}`, 600, 60))) return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Too many requests" } }), { status: 429, headers: JSON_HEADERS });
  const link = await resolveMcpLink(secret);
  if (!link) return new Response("Not found", { status: 404 });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }), { status: 400, headers: JSON_HEADERS });
  }
  const r = await handleMcp({ actor: link.actor, allowChanges: link.allowChanges }, body);
  return r.body === undefined ? new Response(null, { status: r.status, headers: { "cache-control": "no-store" } }) : new Response(JSON.stringify(r.body), { status: r.status, headers: JSON_HEADERS });
}

// This server has no streaming or session to open or close.
const NO = () => new Response("Method not allowed", { status: 405, headers: { allow: "POST" } });
export const GET = NO;
export const DELETE = NO;
