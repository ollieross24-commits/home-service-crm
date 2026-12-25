import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { publicProposal } from "@/server/domain/outbound/proposals";
import { formatInTz } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { PublicProposalView } from "./view";

export const metadata: Metadata = { title: "Proposal" };

export default async function PublicProposalPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ checkout?: string }> }) {
  const [{ token }, { checkout }] = await Promise.all([params, searchParams]);
  const p = await publicProposal(token);
  if (!p) notFound();
  const day = (d: Date) => formatInTz(d, p.org.timezone, "MMMM d, yyyy");
  const last = (d: string) => formatInTz(new Date(`${d}T12:00:00Z`), "UTC", "MMMM d, yyyy");
  const money = (c: number) => (c > 0 ? formatMoney(c, p.org.currency) : null);
  return (
    <PublicProposalView
      token={token}
      status={p.status}
      version={p.version}
      start={p.chosen}
      phone={p.org.phone}
      doc={{ number: p.number, title: p.title, body: p.body, company: p.company, contactName: p.contactName, owner: p.owner, date: p.sentAt ? day(p.sentAt) : null, validUntil: p.status === "sent" && p.validUntil ? last(p.validUntil) : null, org: p.org }}
      canPay={p.canPay}
      back={checkout === "success" || checkout === "cancelled" ? checkout : null}
      bill={p.bill && { now: money(p.bill.now), rest: money(p.bill.left - p.bill.now), paid: money(p.bill.paid), restBy: p.bill.dueDate ? last(p.bill.dueDate) : null, url: p.bill.url }}
      signature={p.signature?.signerName ? { name: p.signature.signerName, image: p.signature.imageData, when: formatInTz(p.signature.signedAt!, p.org.timezone, "MMMM d, yyyy 'at' h:mm a") } : null}
    />
  );
}
