import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { hookOf, socialPost } from "@/server/domain/social";
import { formatInTz } from "@/lib/dates";
import { openUrl, REPEATS, stateOf, titleOf } from "@/lib/social";
import { PostView } from "./post-view";

export const metadata: Metadata = { title: "Social post" };

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission("marketing.view");
  const { id } = await params;
  const d = /^[0-9a-f-]{36}$/.test(id) ? await socialPost(actor, id).catch(() => null) : null;
  if (!d) notFound();
  const p = d.post;
  const state = stateOf(p);
  const hook = p.auto && state === "planned" ? await hookOf(actor.organizationId) : null;
  const at = (v: Date | string) => formatInTz(v, actor.timezone, "EEE, MMM d 'at' h:mm a");
  return (
    <PostView
      id={id}
      title={titleOf(p)}
      state={state}
      when={p.scheduledAt ? at(p.scheduledAt) : null}
      repeat={p.repeatWeeks ? REPEATS.find((r) => r.weeks === p.repeatWeeks)!.label : null}
      next={d.next ? { id: d.next.id, when: d.next.scheduledAt ? at(d.next.scheduledAt) : null } : null}
      by={d.by}
      pictures={p.pictures}
      auto={hook ? { service: hook.service, networks: hook.networks.filter((n) => p.networks.includes(n) && !p.posted[n]) } : null}
      each={d.each.map((e) => {
        const up = p.posted[e.network];
        return { ...e, open: openUrl(e.network, d.settings.pages, e.caption), problem: p.problems[e.network] ?? null, posted: up ? { when: at(up.at), by: up.by, auto: up.how === "auto", url: up.url ?? "" } : null };
      })}
      canEdit={can(actor, "marketing.manage")}
    />
  );
}
