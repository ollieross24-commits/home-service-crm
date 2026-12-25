import type { Metadata } from "next";
import Link from "next/link";
import { ImagePlus, Ruler, Settings2 } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listMeasurements } from "@/server/domain/lighting";
import { listMockups } from "@/server/domain/lighting/mockups";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { PRODUCT_LABEL } from "@/lib/lighting";
import { fmtTz } from "@/lib/tz-input";

export const metadata: Metadata = { title: "Lighting" };

export default async function LightingPage() {
  const actor = await requirePagePermission("estimates.view");
  const [rows, mockups] = await Promise.all([listMeasurements(actor), listMockups(actor)]);
  return (
    <>
      <PageHeader
        title="Lighting"
        description="Houses measured on the satellite map, ready to quote."
        actions={
          <div className="flex flex-wrap gap-2">
            {can(actor, "settings.view") && (
              <Button asChild variant="secondary">
                <Link href="/lighting/settings">
                  <Settings2 /> Prices
                </Link>
              </Button>
            )}
            {can(actor, "estimates.create") && (
              <Button asChild variant="secondary">
                <Link href="/lighting/mockup/new">
                  <ImagePlus /> Photo mockup
                </Link>
              </Button>
            )}
            {can(actor, "estimates.create") && (
              <Button asChild>
                <Link href="/lighting/measure/new">
                  <Ruler /> Measure a house
                </Link>
              </Button>
            )}
          </div>
        }
      />
      <Card>
        {rows.length === 0 ? (
          <EmptyState title="No houses measured yet" description="Find a house on the satellite map and trace its roofline. Footage and price add up as you draw." />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>House</TH>
                <TH className="hidden sm:table-cell">For</TH>
                <TH>Lights</TH>
                <TH className="text-right">Feet</TH>
                <TH className="text-right">Price</TH>
                <TH className="hidden md:table-cell">Measured</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((m) => (
                <TR key={m.id}>
                  <TD>
                    <Link href={`/lighting/measure/${m.id}`} className="font-medium hover:underline">
                      {m.label}
                    </Link>
                    {m.estimateId && (
                      <Badge tone="success" className="ml-2">
                        Quoted
                      </Badge>
                    )}
                  </TD>
                  <TD className="hidden sm:table-cell">{m.customerName ?? m.leadName ?? "—"}</TD>
                  <TD>{PRODUCT_LABEL[m.product === "permanent" ? "permanent" : "seasonal"]}</TD>
                  <TD className="text-right tabular-nums">{m.quote?.feet ?? 0}</TD>
                  <TD className="text-right tabular-nums">{formatMoney(m.quote?.totalCents ?? 0)}</TD>
                  <TD className="hidden md:table-cell">{fmtTz(m.createdAt, actor.timezone, "MMM d, yyyy")}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <h2 className="mb-2 mt-6 text-lead font-semibold">Photo mockups</h2>
      <Card>
        {mockups.length === 0 ? (
          <EmptyState title="No mockups yet" description="Take a photo of the house, draw the lights on it and show the customer before they decide." />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Mockup</TH>
                <TH className="hidden sm:table-cell">For</TH>
                <TH className="hidden md:table-cell">Made</TH>
              </TR>
            </THead>
            <TBody>
              {mockups.map(({ mockup: m, customerName, leadName }) => (
                <TR key={m.id}>
                  <TD>
                    <Link href={`/lighting/mockup/${m.id}`} className="font-medium hover:underline">
                      {m.label}
                    </Link>
                    {m.estimateId && (
                      <Badge tone="success" className="ml-2">
                        On a quote
                      </Badge>
                    )}
                  </TD>
                  <TD className="hidden sm:table-cell">{customerName ?? leadName ?? "—"}</TD>
                  <TD className="hidden md:table-cell">{fmtTz(m.createdAt, actor.timezone, "MMM d, yyyy")}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
