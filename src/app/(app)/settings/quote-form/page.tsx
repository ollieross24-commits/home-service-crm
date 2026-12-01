import type { Metadata } from "next";
import QRCode from "qrcode";
import { requirePagePermission } from "@/server/auth/context";
import { getOrganization } from "@/server/domain/organizations";
import { quoteFormUrl } from "@/server/domain/quote-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { CopyField } from "./copy-field";

export const metadata: Metadata = { title: "Quote form & QR" };

export default async function QuoteFormSettings() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const org = await getOrganization(actor);
  const url = quoteFormUrl(org.slug, "website");
  const qrUrl = quoteFormUrl(org.slug, "qr");
  const svg = await QRCode.toString(qrUrl, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  const png = await QRCode.toDataURL(qrUrl, { width: 1024, margin: 2, errorCorrectionLevel: "M" });
  const embed = `<iframe src="${url}&embed=1" title="Request a quote from ${org.name}" style="width:100%;min-height:760px;border:0"></iframe>`;
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Request-a-quote form" description="A public page where customers ask for a quote. Every request becomes a lead (source: Website, or QR code when scanned), alerts your team and can get an instant text reply (Automations)." />
        <CardBody className="space-y-4">
          <CopyField label="Link to share" value={url} openable />
          <CopyField label="Embed on your website" value={embed} multiline />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="QR code" description="For door hangers, yard signs, truck decals and invoices. Scans are tracked as the QR code lead source." />
        <CardBody className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
          <div className="size-48 rounded-lg border border-border bg-white p-2" aria-label="QR code for the quote form" role="img" dangerouslySetInnerHTML={{ __html: svg }} />
          <div className="space-y-2 text-[13.5px]">
            <p className="text-muted-foreground">Points to {qrUrl}</p>
            <div className="flex flex-wrap gap-2">
              <a href={png} download={`${org.slug}-quote-qr.png`} className="rounded-md border border-border px-3 py-1.5 font-medium hover:bg-surface-2">
                Download PNG
              </a>
              <a href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} download={`${org.slug}-quote-qr.svg`} className="rounded-md border border-border px-3 py-1.5 font-medium hover:bg-surface-2">
                Download SVG (for print)
              </a>
            </div>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
