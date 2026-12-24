import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { publicProposal } from "@/server/domain/outbound/proposals";
import { formatInTz } from "@/lib/dates";
import { PublicProposalView } from "./view";

export const metadata: Metadata = { title: "Proposal" };

export default async function PublicProposalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const p = await publicProposal(token);
  if (!p) notFound();
  const day = (d: Date) => formatInTz(d, p.org.timezone, "MMMM d, yyyy");
  return (
    <PublicProposalView
      token={token}
      status={p.status}
      version={p.version}
      start={p.chosen}
      phone={p.org.phone}
      doc={{ number: p.number, title: p.title, body: p.body, company: p.company, contactName: p.contactName, owner: p.owner, date: p.sentAt ? day(p.sentAt) : null, validUntil: p.status === "sent" && p.validUntil ? formatInTz(new Date(`${p.validUntil}T12:00:00Z`), "UTC", "MMMM d, yyyy") : null, org: p.org }}
      signature={p.signature?.signerName ? { name: p.signature.signerName, image: p.signature.imageData, when: formatInTz(p.signature.signedAt!, p.org.timezone, "MMMM d, yyyy 'at' h:mm a") } : null}
    />
  );
}
