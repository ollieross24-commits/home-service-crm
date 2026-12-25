"use client";
import { useTransition } from "react";
import Link from "next/link";
import { Copy, CopyPlus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { copyFormAction } from "../actions";

export type Submission = { id: string; leadId: string | null; lead: string | null; at: string; page: string | null };

/** Meta fills {{campaign.name}} and {{ad.name}} in itself, so each lead shows which ad it came from. */
const META_TAGS = "utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}&utm_content={{ad.name}}";

const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast.success("Copied"), () => toast.error("Couldn't copy. Select the text and copy it yourself."));

/** Text to copy, with its button. */
export function CopyBlock({ text, label, wrap = false, tall = false }: { text: string; label: string; wrap?: boolean; tall?: boolean }) {
  return (
    <div className="relative">
      <pre className={`${tall ? "max-h-96" : "max-h-48"} overflow-auto rounded-lg bg-surface-2 p-3 pr-12 text-caption ${wrap ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : ""}`}>{text}</pre>
      <Button size="icon-sm" variant="secondary" className="absolute right-2 top-2" aria-label={label} onClick={() => copy(text)}>
        <Copy />
      </Button>
    </div>
  );
}

export function AdLinkCard({ page, own }: { page?: string; own: boolean }) {
  return (
    <Card>
      <CardHeader title="Use in Facebook and Instagram ads" description="Every request lands in Leads, credited to Facebook or Instagram with the campaign and ad it came from." />
      <CardBody className="space-y-3 text-body">
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>In Meta Ads Manager, make a campaign with the Leads or Traffic goal, and choose Website as where people go.</li>
          <li>{own ? "Use the address of the page on your website, and paste this at the end of it." : "Paste this link as the ad's website URL."} Leave the curly brackets as they are; Meta fills them in.</li>
        </ol>
        <CopyBlock wrap text={own ? `?${META_TAGS}` : `${page}?${META_TAGS}`} label="Copy ad link" />
        {own && page && <p className="text-muted-foreground">No website to put it on? Send people to <a className="text-primary hover:underline [overflow-wrap:anywhere]" href={page} target="_blank" rel="noreferrer">{page}</a> instead, with the same ending.</p>}
        <p className="text-muted-foreground">
          {own ? (
            "Google Ads needs nothing added. Squall recognizes its clicks by itself."
          ) : (
            <>
              Add your Meta Pixel in{" "}
              <Link href="/settings/integrations" className="text-primary hover:underline">
                Settings, Integrations
              </Link>{" "}
              so Meta learns which clicks turned into leads and finds more people like them.
            </>
          )}
        </p>
      </CardBody>
    </Card>
  );
}

export function SubmissionsCard({ submissions }: { submissions: Submission[] }) {
  return (
    <Card>
      <CardHeader title={`Recent submissions · ${submissions.length}`} />
      {submissions.length === 0 ? (
        <EmptyState title="None yet" />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>When</TH>
              <TH>Lead</TH>
              <TH className="hidden md:table-cell">From page</TH>
            </TR>
          </THead>
          <TBody>
            {submissions.map((x) => (
              <TR key={x.id}>
                <TD className="whitespace-nowrap">{x.at}</TD>
                <TD>{x.leadId ? <Link href={`/leads/${x.leadId}`} className="text-primary hover:underline">{x.lead ?? "Lead"}</Link> : <Badge>deleted</Badge>}</TD>
                <TD className="hidden max-w-72 truncate text-muted-foreground md:table-cell">{x.page ?? "—"}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}

/** Another page for another offer, starting from this one as it was last saved. */
export function CopyPageButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="secondary"
      loading={pending}
      onClick={() =>
        start(async () => {
          const r = await copyFormAction(id);
          if (r && !r.ok) toast.error(r.message);
        })
      }
    >
      <CopyPlus /> Copy for another offer
    </Button>
  );
}
