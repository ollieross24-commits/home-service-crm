import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { findDuplicates } from "@/server/domain/outbound";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { requireOutboundPage } from "../../gate";
import { DuplicateGroup } from "./group";

export const metadata: Metadata = { title: "Duplicates" };

export default async function DuplicatesPage() {
  const actor = await requireOutboundPage("leads.edit");
  const groups = await findDuplicates(actor);
  return (
    <>
      <Link href="/outbound/prospects" className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> Prospects
      </Link>
      <PageHeader title="Duplicates" description="Prospects that look like the same business. Pick the one to keep: calls, notes, deals and to-dos from the others move onto it." />
      {groups.length === 0 ? (
        <Card>
          <EmptyState title="No duplicates found" description="We look for the same email, the same website, or the same name in the same city." />
        </Card>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => (
            <DuplicateGroup key={g.prospects.map((p) => p.id).join()} why={g.why} prospects={g.prospects} />
          ))}
        </div>
      )}
    </>
  );
}
