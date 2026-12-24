import type { Metadata } from "next";
import { listApps, listTags } from "@/server/domain/outbound";
import { can } from "@/server/domain/_core/actor";
import { requireOutboundPage } from "../gate";
import { AppsView } from "./apps-view";

export const metadata: Metadata = { title: "Connected apps" };

export default async function AppsPage() {
  const actor = await requireOutboundPage("leads.view");
  const [apps, tags] = await Promise.all([listApps(actor), listTags(actor)]);
  return <AppsView apps={apps.map((a) => ({ ...a, lastAt: a.lastAt?.toISOString() ?? null }))} tags={tags.map((t) => t.tag)} tz={actor.timezone} canSetUp={can(actor, "leads.export")} />;
}
