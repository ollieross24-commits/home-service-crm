import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { listMcpLinks } from "@/server/domain/mcp/links";
import { appUrl } from "@/lib/app-url";
import { ConnectAi } from "./connect-ai";

export const metadata: Metadata = { title: "Claude & ChatGPT" };

export default async function ConnectAiPage() {
  const actor = await requirePagePermission(["settings.manage"]);
  const links = await listMcpLinks(actor);
  return (
    <ConnectAi
      appUrl={appUrl()}
      links={links.map((l) => ({ id: l.id, name: l.name, allowChanges: l.allowChanges, lastUsedAt: l.lastUsedAt ? l.lastUsedAt.toISOString() : null, createdAt: l.createdAt.toISOString() }))}
    />
  );
}
