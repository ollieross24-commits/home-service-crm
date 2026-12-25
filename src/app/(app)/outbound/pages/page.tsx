import type { Metadata } from "next";
import Link from "next/link";
import { Images } from "lucide-react";
import { listPages, yourAddress } from "@/server/domain/outbound";
import { can } from "@/server/domain/_core/actor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { TEMPLATES } from "@/lib/landing-pages";
import { requireOutboundPage } from "../gate";
import { WebAddress } from "./web-address";

export const metadata: Metadata = { title: "Pages and forms" };

export default async function PagesPage() {
  const actor = await requireOutboundPage("leads.view");
  const [rows, address] = await Promise.all([listPages(actor), yourAddress(actor)]);
  return (
    <>
      <PageHeader
        title="Pages and forms"
        description="Send your ads and links here. Whoever fills in the form becomes a prospect, with where they came from."
        actions={
          <Button asChild variant="secondary">
            <Link href="/outbound/pages/pictures">
              <Images /> Pictures
            </Link>
          </Button>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[1.7fr_1fr]">
        <div className="space-y-4 self-start">
          <Card>
            {rows.length === 0 ? (
              <EmptyState title="No pages yet" description="Start from one on this page. You can change every word before it goes live." />
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH>Page</TH>
                    <TH className="text-right">Visits</TH>
                    <TH className="text-right">Filled in</TH>
                    <TH className="text-right">Rate</TH>
                    <TH />
                  </TR>
                </THead>
                <TBody>
                  {rows.map((p) => (
                    <TR key={p.id}>
                      <TD className="min-w-44">
                        <Link href={`/outbound/pages/${p.id}`} className="font-medium hover:underline">
                          {p.name}
                        </Link>
                        <p className="text-[12.5px] text-muted-foreground">{p.kind === "form" ? "Form for your site" : `${address.site?.connected ? "/" : "/l/"}${p.slug}`}</p>
                      </TD>
                      <TD className="text-right tabular-nums">
                        <Link href={`/outbound/pages/${p.id}/numbers`} className="underline decoration-border-strong underline-offset-4 hover:decoration-foreground" aria-label={`${p.views} visits to ${p.name}. See its numbers`}>
                          {p.views.toLocaleString("en-CA")}
                        </Link>
                      </TD>
                      <TD className="text-right tabular-nums">{p.sentIn}</TD>
                      <TD className="text-right tabular-nums">{p.views ? `${Math.min(100, Math.round((p.sentIn / p.views) * 100))}%` : "–"}</TD>
                      <TD className="text-right">
                        <Badge tone={p.live ? "success" : "neutral"}>{p.live ? "Live" : "Not live"}</Badge>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
          <WebAddress address={address} pages={rows.filter((p) => p.kind === "page").map((p) => ({ id: p.id, name: p.name, live: p.live }))} />
        </div>
        {can(actor, "leads.edit") && (
          <Card className="self-start">
            <CardHeader title="Start a new one" />
            <ul className="divide-y divide-border">
              {[...TEMPLATES, { key: "blank", name: "Blank page", what: "Build it up section by section." }].map((t) => (
                <li key={t.key} className="px-5 py-3.5">
                  <Link href={`/outbound/pages/new?from=${t.key}`} className="text-[14px] font-medium hover:underline">
                    {t.name}
                  </Link>
                  <p className="text-[12.5px] leading-5 text-muted-foreground">{t.what}</p>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
