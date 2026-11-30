import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getOrganization, listHolidays } from "@/server/domain/organizations";
import { statutoryHolidays } from "@/lib/holidays";
import { HoursForm, HolidaysCard } from "./hours-forms";

export const metadata: Metadata = { title: "Hours & holidays" };

export default async function HoursPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const [org, holidays] = await Promise.all([getOrganization(actor), listHolidays(actor)]);
  const year = new Date().getFullYear();
  return (
    <div className="space-y-5">
      <HoursForm hours={org.businessHours} canEdit={can(actor, "settings.manage")} />
      <HolidaysCard
        holidays={holidays.map((h) => ({ id: h.id, date: h.date, name: h.name }))}
        canEdit={can(actor, "settings.manage")}
        statutoryAvailable={statutoryHolidays(org.province, year) !== null}
        province={org.province}
        years={[year, year + 1]}
      />
    </div>
  );
}
