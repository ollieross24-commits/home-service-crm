import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/server/auth/context";
import { can, type Actor } from "@/server/domain/_core/actor";
import { listForms } from "@/server/domain/forms";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { isServiceBusiness } from "@/lib/industries";
import { fmtTz } from "@/lib/tz-input";
import { NewFormButton, NewLandingButtons } from "./new-form";

export const metadata: Metadata = { title: "Website forms" };

type Rows = Awaited<ReturnType<typeof listForms>>;

export default async function FormsPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const rows = await listForms(actor);
  const landing = rows.filter(({ f }) => f.settings.kind);
  const forms = rows.filter(({ f }) => !f.settings.kind);
  const edit = can(actor, "settings.manage");
  return (
    <div className="space-y-5">
      {(isServiceBusiness(actor.industries) || landing.length > 0) && (
        <Card>
          <CardHeader title="Ad landing pages" description="A page for one offer, for people who tapped your ad. Build it here and paste it into your website, or let the AI that edits your website design the page and its questions. Both send the answers to Leads." actions={edit && <NewLandingButtons />} />
          {landing.length === 0 ? <EmptyState title="No landing pages yet" description="Make one for each offer, so the page says what the ad says." /> : <FormTable rows={landing} actor={actor} name="Page" made />}
        </Card>
      )}
      <Card>
        <CardHeader title="Website forms" description="Build a form here, paste one line into your website (Wix, Squarespace, WordPress, Shopify or custom), and every submission lands in Leads with an alert." actions={edit && <NewFormButton />} />
        {forms.length === 0 ? <EmptyState title="No forms yet" description="Create one. It starts with name, phone, email, address and your services." /> : <FormTable rows={forms} actor={actor} name="Form" />}
      </Card>
    </div>
  );
}

function FormTable({ rows, actor, name, made = false }: { rows: Rows; actor: Actor; name: string; made?: boolean }) {
  return (
    <Table>
      <THead>
        <TR>
          <TH>{name}</TH>
          {made && <TH className="hidden sm:table-cell">Designed by</TH>}
          <TH className="text-right">Submissions</TH>
          <TH className="hidden sm:table-cell">Last</TH>
          <TH>Status</TH>
        </TR>
      </THead>
      <TBody>
        {rows.map(({ f, submissions, last }) => (
          <TR key={f.id}>
            <TD>
              <Link href={`/settings/forms/${f.id}`} className="font-medium hover:underline">
                {f.name}
              </Link>
            </TD>
            {made && <TD className="hidden text-muted-foreground sm:table-cell">{f.settings.kind === "ai" ? "Your AI" : "Squall"}</TD>}
            <TD className="text-right tabular">{submissions}</TD>
            <TD className="hidden sm:table-cell">{last ? fmtTz(new Date(last), actor.timezone, "MMM d, h:mm a") : "—"}</TD>
            <TD>{f.active ? <Badge tone="success">Live</Badge> : <Badge>Off</Badge>}</TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
