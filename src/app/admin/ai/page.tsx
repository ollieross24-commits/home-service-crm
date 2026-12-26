import Link from "next/link";
import { notFound } from "next/navigation";
import { listAiAccess } from "@/server/domain/platform/admin";
import { SHARED_A_DAY, sharedAiReady } from "@/server/domain/ai/call";
import { Alert, EmptyState } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { requireStaffPage } from "../session";
import { fmtDate } from "../labels";
import { RunButton } from "../businesses/[id]/panels";
import { takeAiAction } from "../actions";
import { GiveAi } from "./give-ai";

export const metadata = { title: "AI access" };

export default async function AiAccess() {
  const me = await requireStaffPage();
  if (me.role !== "owner") notFound();
  const [people, ready] = await Promise.all([listAiAccess(me), sharedAiReady(me.userId)]);
  return (
    <div className="space-y-5">
      <h1 className="text-page font-semibold tracking-tight">AI access</h1>
      {!ready && (
        <Alert tone="warning" title="Your own AI key isn't connected">
          The people below use the AI through your key, so it&apos;s off for them too until you{" "}
          <Link href="/settings/platform" className="underline underline-offset-4">
            connect it
          </Link>
          . Businesses with their own key keep working.
        </Alert>
      )}
      <Card>
        <CardHeader title="Give somebody the AI" description="They get Ask Squall, the training page and the AI projection in their businesses, and a main AI across the ones they own. Nobody else has any of it." />
        <CardBody>
          <GiveAi />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={`People with the AI · ${people.length}`} />
        {people.length === 0 ? (
          <EmptyState title="Only you have the AI" description="Add somebody by email above, or open them under People." />
        ) : (
          <ul className="divide-y divide-border">
            {people.map((p) => (
              <li key={p.userId} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                <Link href={`/admin/people/${p.userId}`} className="min-w-0 flex-1 basis-56">
                  <span className="flex items-center gap-2 text-body font-medium">
                    <span className="truncate">{p.name}</span>
                    {p.bannedAt && <Badge tone="danger">Banned</Badge>}
                  </span>
                  <span className="block truncate text-small text-muted-foreground">{p.email}</span>
                  <span className="block truncate text-small text-muted-foreground">
                    {p.businesses ? `Owns ${p.businesses}` : "Owns no business, so no main AI"} · since {fmtDate(p.createdAt)}
                  </span>
                </Link>
                <RunButton size="sm" variant="danger-ghost" run={takeAiAction.bind(null, p.userId)} confirm={`Take the AI away from ${p.name}? It stops for them right away. What they taught it is kept, in case you give it back.`}>
                  Take away
                </RunButton>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <CardHeader title="How it works" />
        <ul className="list-disc space-y-1.5 py-4 pl-9 pr-5 text-body text-muted-foreground">
          <li>Every account&apos;s AI is separate. It never sees another account&apos;s businesses, chats or training, and you can&apos;t see theirs from here.</li>
          <li>You give it to one person at a time. Their teammates don&apos;t get it with them.</li>
          <li>It runs on your free Cloudflare key, up to {SHARED_A_DAY} questions a day for each person. If their business connects its own free key under Settings, Integrations, it uses that one and the daily limit is gone.</li>
        </ul>
      </Card>
    </div>
  );
}
