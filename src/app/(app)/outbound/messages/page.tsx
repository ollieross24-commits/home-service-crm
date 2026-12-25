import type { Metadata } from "next";
import { bulkPeople, emailLook, listBulk, listLinks, listSaved, listTags } from "@/server/domain/outbound";
import { can } from "@/server/domain/_core/actor";
import { PageHeader } from "@/components/ui/misc";
import { appUrl } from "@/lib/app-url";
import { plainWords } from "@/lib/outbound-messages";
import { requireOutboundPage } from "../gate";
import { MessagesView } from "./messages-view";

export const metadata: Metadata = { title: "Messages" };

export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const actor = await requireOutboundPage("leads.view");
  const { open } = await searchParams;
  const [bulk, links, tags, look, saved] = await Promise.all([listBulk(actor), listLinks(actor), listTags(actor), emailLook(actor), listSaved(actor)]);
  const chosen = bulk.find((b) => b.id === open);
  const people = chosen ? await bulkPeople(actor, chosen.id) : [];
  return (
    <>
      <PageHeader title="Messages" description="Emails and texts sent to many prospects at once, and what you put in them: links that tell you who tapped, and saved details." />
      <MessagesView
        tz={actor.timezone}
        look={look}
        canEdit={can(actor, "leads.edit")}
        base={appUrl()}
        openId={chosen?.id ?? null}
        bulk={bulk.map((b) => ({ ...b, body: plainWords(b.body), sendAt: b.sendAt.toISOString(), nextAt: b.nextAt && new Date(b.nextAt).toISOString(), lastAt: b.lastAt && new Date(b.lastAt).toISOString(), canceledAt: b.canceledAt?.toISOString() ?? null }))}
        people={people.map((p) => ({ id: p.id, variant: p.variant, prospectId: p.prospectId, company: p.company, status: p.status, error: p.error, problem: p.problem, problemNote: p.problemNote, sendAt: p.sendAt.toISOString(), opened: !!p.openedAt, clicked: !!p.clickedAt, answered: p.answered }))}
        links={links.map((l) => ({ fileId: l.fileId, fileName: l.fileName, id: l.id, name: l.name, key: l.key, url: l.url, code: l.code, tag: l.tag, clicks: l.clicks }))}
        tags={tags.map((t) => t.tag)}
        saved={saved}
      />
    </>
  );
}
