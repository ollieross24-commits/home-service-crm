import Link from "next/link";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { STATUS_LABEL, type shownStatus } from "@/lib/proposals";

export type ProspectProposal = { id: string; number: number; title: string; shown: ReturnType<typeof shownStatus> };

export function ProposalsCard({ id, proposals, canEdit }: { id: string; proposals: ProspectProposal[]; canEdit: boolean }) {
  if (!proposals.length && !canEdit) return null;
  return (
    <Card>
      <CardHeader
        title="Proposals"
        actions={
          canEdit ? (
            <Link href={`/outbound/proposals/new?prospect=${id}`} className={buttonVariants({ size: "sm", variant: "secondary" })}>
              <Plus /> New proposal
            </Link>
          ) : undefined
        }
      />
      {proposals.length === 0 ? (
        <CardBody className="text-[13.5px] text-muted-foreground">Nothing sent yet.</CardBody>
      ) : (
        <ul className="divide-y divide-border">
          {proposals.map((p) => (
            <li key={p.id}>
              <Link href={`/outbound/proposals/${p.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-surface-2/50">
                <span className="min-w-0 truncate text-[13.5px] font-medium">{p.title}</span>
                <Badge tone={STATUS_LABEL[p.shown].tone}>{STATUS_LABEL[p.shown].label}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
