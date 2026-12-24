import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { listFields, listImports, listOutboundLists } from "@/server/domain/outbound";
import { can } from "@/server/domain/_core/actor";
import { PageHeader } from "@/components/ui/misc";
import { formatInTz } from "@/lib/dates";
import { requireOutboundPage } from "../../gate";
import { ImportFlow } from "./import-flow";
import { PastImports } from "./past-imports";

export const metadata: Metadata = { title: "Import prospects" };

export default async function ImportPage() {
  const actor = await requireOutboundPage("leads.view");
  if (!can(actor, "leads.create")) notFound();
  const [lists, fields, past] = await Promise.all([listOutboundLists(actor), listFields(actor), listImports(actor)]);
  return (
    <>
      <Link href="/outbound/prospects" className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> Prospects
      </Link>
      <PageHeader title="Import prospects" description="Bring in a list from GoHighLevel, a spreadsheet or anywhere else. You say what each column is before anything is saved." />
      <div className="max-w-4xl space-y-4">
        <ImportFlow lists={lists.map((l) => ({ id: l.id, name: l.name }))} fields={fields} canEdit={can(actor, "leads.edit")} />
        <PastImports canUndo={can(actor, "leads.delete")} items={past.map((i) => ({ ...i, at: formatInTz(i.at, actor.timezone, "MMM d, yyyy 'at' h:mm a"), undone: !!i.undoneAt }))} />
      </div>
    </>
  );
}
