import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listForms } from "@/server/domain/forms";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtTz } from "@/lib/tz-input";
import { NewFormButton } from "./new-form";

export const metadata: Metadata = { title: "Website forms" };

export default async function FormsPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const rows = await listForms(actor);
  return (
    <Card>
      <CardHeader title="Website forms" description="Build a form here, paste one line into your website (Wix, Squarespace, WordPress, Shopify or custom), and every submission lands in Leads with an alert." actions={can(actor, "settings.manage") && <NewFormButton />} />
      {rows.length === 0 ? (
        <EmptyState title="No forms yet" description="Create one — it starts with name, phone, email, address and your services." />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Form</TH>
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
                <TD className="text-right tabular">{submissions}</TD>
                <TD className="hidden sm:table-cell">{last ? fmtTz(new Date(last), actor.timezone, "MMM d, h:mm a") : "—"}</TD>
                <TD>{f.active ? <Badge tone="success">Live</Badge> : <Badge>Off</Badge>}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}
