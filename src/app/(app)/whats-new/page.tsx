import type { Metadata } from "next";
import Link from "next/link";
import { requireActor } from "@/server/auth/context";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { personalAiReady } from "@/server/domain/ai";
import { WHATS_NEW } from "@/lib/whats-new";
import { MarkWhatsNewSeen } from "./mark-seen";

export const metadata: Metadata = { title: "What's new" };

const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export default async function WhatsNewPage() {
  const ai = await personalAiReady(await requireActor());
  return (
    <>
      <MarkWhatsNewSeen />
      <PageHeader title="What's new" description="The latest changes to Squall, newest first." />
      <div className="mx-auto max-w-2xl space-y-4">
        {WHATS_NEW.filter((e) => ai || !e.aiOnly).map((e) => (
          <Card key={e.id} className="p-4">
            <p className="text-small text-muted-foreground">{e.date ? fmt(e.date) : "Before this page"}</p>
            <h2 className="mt-0.5 text-title font-semibold tracking-tight">{e.title}</h2>
            <p className="mt-1 text-body text-muted-foreground">{e.summary}</p>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-body marker:text-muted-foreground">
              {e.items.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            {e.href && (
              <Link href={e.href} className="mt-3 inline-block text-body font-medium text-primary hover:underline">
                Take a look
              </Link>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}
