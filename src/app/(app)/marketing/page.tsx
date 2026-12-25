import type { Metadata } from "next";
import Link from "next/link";
import { Megaphone, Plus } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listCampaigns } from "@/server/domain/marketing";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtTz } from "@/lib/tz-input";
import { codeWords } from "@/lib/code-words";

export const metadata: Metadata = { title: "Marketing" };
const TONE = { draft: undefined, scheduled: "primary", sending: "warning", sent: "success", cancelled: undefined } as const;

export default async function MarketingPage() {
  const actor = await requirePagePermission("marketing.view");
  const rows = await listCampaigns(actor);
  return (
    <>
      <PageHeader
        title="Marketing"
        description="Text and email campaigns to your customers. Only people who opted in, or who bought from you in the last two years, are included, as Canada's anti-spam law (CASL) requires."
        actions={
          can(actor, "marketing.manage") && (
            <Link href="/marketing/new" className={buttonVariants()}>
              <Plus /> New campaign
            </Link>
          )
        }
      />
      <Card>
        {rows.length === 0 ? (
          <EmptyState icon={<Megaphone />} title="No campaigns yet" description="Try a spring reminder to last year's customers, or a win-back for people you haven't seen in a while." />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Campaign</TH>
                <TH>Channel</TH>
                <TH>Status</TH>
                <TH className="text-right">Recipients</TH>
                <TH className="hidden text-right sm:table-cell">Sent</TH>
                <TH className="hidden md:table-cell">Date</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map(({ c, sent, failed }) => (
                <TR key={c.id}>
                  <TD>
                    <Link href={`/marketing/${c.id}`} className="font-medium hover:underline">
                      {c.name}
                    </Link>
                  </TD>
                  <TD>{c.channel === "sms" ? "Text" : "Email"}</TD>
                  <TD>
                    <Badge tone={TONE[c.status]}>{codeWords(c.status)}</Badge>
                  </TD>
                  <TD className="text-right tabular">{c.status === "draft" || c.status === "scheduled" ? "—" : c.recipientCount}</TD>
                  <TD className="hidden text-right tabular sm:table-cell">
                    {sent}
                    {failed > 0 && <span className="text-danger"> · {failed} not delivered</span>}
                  </TD>
                  <TD className="hidden text-muted-foreground md:table-cell">{fmtTz(c.scheduledAt ?? c.startedAt ?? c.createdAt, actor.timezone, "MMM d, yyyy")}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
