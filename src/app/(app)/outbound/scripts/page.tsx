import type { Metadata } from "next";
import { listScripts } from "@/server/domain/outbound";
import { can } from "@/server/domain/_core/actor";
import { PageHeader } from "@/components/ui/misc";
import { requireOutboundPage } from "../gate";
import { Scripts } from "./scripts";

export const metadata: Metadata = { title: "Scripts" };

export default async function ScriptsPage() {
  const actor = await requireOutboundPage("leads.view");
  const rows = await listScripts(actor);
  return (
    <>
      <PageHeader title="Scripts" description="What you say. The dialer fills in the prospect's name and company for you." />
      <Scripts canEdit={can(actor, "leads.edit")} scripts={rows.map((s) => ({ id: s.id, kind: s.kind as "opener" | "voicemail" | "objection" | "email", title: s.title, body: s.body }))} />
    </>
  );
}
