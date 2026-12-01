"use server";
import { redirect } from "next/navigation";
import { requireActor } from "@/server/auth/context";
import { cancelCampaign, deleteCampaign, launchCampaign, previewAudience, saveCampaign } from "@/server/domain/marketing";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";
import type { Segment } from "@/server/db/schema";

export async function previewAction(channel: "sms" | "email", segment: Segment) {
  const a = await previewAudience(await requireActor(), channel, segment);
  return { count: a.eligible.length, express: a.eligible.filter((e) => e.basis === "express").length, implied: a.eligible.filter((e) => e.basis === "implied").length, excluded: a.excluded, sample: a.eligible.slice(0, 8).map((e) => e.name) };
}

export async function saveCampaignAction(input: { id?: string; name: string; channel: "sms" | "email"; segment: Segment; smsBody?: string; emailSubject?: string; emailBody?: string }): Promise<ActionState> {
  let id: string | null = null;
  const st = await safeAction(async () => {
    const r = await saveCampaign(await requireActor(), input);
    if (r.ok) id = r.data.id;
    return fromResult(r, "Draft saved", "/marketing");
  });
  if (id && !input.id) redirect(`/marketing/${id}`);
  return st;
}

export async function launchAction(id: string, scheduledAt: string | null) {
  return fromResult(await launchCampaign(await requireActor(), { id, scheduledAt, confirm: true }), scheduledAt ? "Campaign scheduled" : "Sending started", ["/marketing", `/marketing/${id}`]);
}

export async function cancelAction(id: string) {
  return fromResult(await cancelCampaign(await requireActor(), { id }), "Campaign stopped", ["/marketing", `/marketing/${id}`]);
}

export async function deleteAction(id: string) {
  const r = await deleteCampaign(await requireActor(), { id });
  if (r.ok) redirect("/marketing");
  return fromResult(r);
}
