import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getOrganization, listBookingBlocks } from "@/server/domain/organizations";
import { onlineBookingRules } from "@/server/domain/scheduling";
import { fmtTz } from "@/lib/tz-input";
import { BlocksCard, OnlineBookingForm } from "./online-booking-forms";

export const metadata: Metadata = { title: "Online booking settings" };

export default async function OnlineBookingPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const org = await getOrganization(actor);
  const rules = onlineBookingRules(org.settings);
  const today = fmtTz(new Date(), actor.timezone, "yyyy-MM-dd");
  const blocks = await listBookingBlocks(actor, today);
  const canEdit = can(actor, "settings.manage");
  return (
    <div className="space-y-5">
      <OnlineBookingForm windowMinutes={rules.windowMinutes} maxPerDay={rules.maxPerDay} canEdit={canEdit} />
      <BlocksCard
        today={today}
        canEdit={canEdit}
        blocks={blocks.map((b) => ({ id: b.id, dateFrom: b.dateFrom, dateTo: b.dateTo, startMinute: b.startMinute, endMinute: b.endMinute, note: b.note }))}
      />
    </div>
  );
}
