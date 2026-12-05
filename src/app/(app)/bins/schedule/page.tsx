import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { binSchedule } from "@/server/domain/bins";
import { PageHeader } from "@/components/ui/misc";
import { homeAreaAction } from "@/app/(app)/crm-actions";
import { BinSchedule } from "./bin-schedule";

export const metadata: Metadata = { title: "Pickup schedule" };

export default async function BinSchedulePage() {
  const actor = await requirePagePermission("calendar.view");
  const [data, home] = await Promise.all([binSchedule(actor, { days: 14 }), homeAreaAction()]);
  return (
    <>
      <PageHeader title="Pickup schedule" description="Garbage pickup days for the areas you serve, and when each customer's bins are due for a clean." />
      <BinSchedule data={JSON.parse(JSON.stringify(data))} home={home} canEdit={can(actor, "settings.manage")} canBook={can(actor, "jobs.create")} timezone={actor.timezone} />
    </>
  );
}
