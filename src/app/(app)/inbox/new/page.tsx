import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { listTemplates } from "@/server/domain/inbox";
import { and, eq } from "drizzle-orm";
import { customers } from "@/server/db/schema";
import { query } from "@/server/domain/_core/command";
import { InboxShell } from "../shell";
import { NewText } from "./new-text";

export const metadata: Metadata = { title: "New text" };

export default async function NewTextPage({ searchParams }: { searchParams: Promise<{ customer?: string; phone?: string; templates?: string }> }) {
  const actor = await requirePagePermission("inbox.send");
  const sp = await searchParams;
  const customer =
    sp.customer && /^[0-9a-f-]{36}$/i.test(sp.customer)
      ? ((await query(actor, "customers.view", (tx) => tx.select().from(customers).where(and(eq(customers.id, sp.customer!), eq(customers.organizationId, actor.organizationId)))).catch(() => []))[0] ?? null)
      : null;
  const templates = await listTemplates(actor);
  return (
    <InboxShell actor={actor} activeId="new" filter="open">
      <NewText
        customer={customer ? { id: customer.id, name: customer.displayName, phone: customer.phone, optedOut: !customer.smsOptIn } : null}
        phone={sp.phone ?? ""}
        templates={templates.map((t) => ({ id: t.id, name: t.name, body: t.body }))}
        showTemplates={sp.templates === "1"}
      />
    </InboxShell>
  );
}
