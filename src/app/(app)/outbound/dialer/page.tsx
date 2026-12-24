import type { Metadata } from "next";
import { dialerQueue, listOutboundLists, listScripts } from "@/server/domain/outbound";
import { PageHeader } from "@/components/ui/misc";
import { firstNameOf } from "@/lib/outbound";
import { requireOutboundPage } from "../gate";
import { Dialer, type QueueItem } from "./dialer";

export const metadata: Metadata = { title: "Dialer" };

export default async function DialerPage({ searchParams }: { searchParams: Promise<{ list?: string }> }) {
  const actor = await requireOutboundPage("leads.edit");
  const sp = await searchParams;
  const [queue, lists, scripts] = await Promise.all([dialerQueue(actor, { listId: sp.list || undefined, limit: 100 }), listOutboundLists(actor), listScripts(actor)]);
  const items: QueueItem[] = queue.map((p) => ({
    id: p.id,
    company: p.company,
    contactName: p.contactName,
    title: p.title,
    phone: p.phone,
    email: p.email,
    website: p.website,
    points: p.points,
    others: p.others,
    city: p.city,
    timezone: p.timezone,
    notes: p.notes,
    attempts: p.attempts,
    lastOutcome: p.lastOutcome,
    lastCalledAt: p.lastCalledAt?.toISOString() ?? null,
    bucket: p.bucket,
    windowOpen: p.windowOpen,
    listId: p.listId,
  }));
  return (
    <>
      <PageHeader title="Dialer" description="Next prospect, their script, and one tap to log the result. Calls start when you tap Call; nothing is dialed or sent for you." />
      <Dialer
        key={sp.list ?? "all"}
        items={items}
        lists={lists.map((l) => ({ id: l.id, name: l.name }))}
        listId={sp.list ?? ""}
        scripts={scripts.map((s) => ({ id: s.id, kind: s.kind as "opener" | "voicemail" | "objection" | "email", title: s.title, body: s.body }))}
        tz={actor.timezone}
        me={firstNameOf(actor.userName)}
        company={actor.organizationName}
      />
    </>
  );
}
