import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { currentSeason, listInstalls, listPermanentSystems, syncInstalls } from "@/server/domain/lighting/installs";
import { PageHeader } from "@/components/ui/misc";
import { seasonLabel } from "@/lib/lighting";
import { Installs } from "./installs";

export const metadata: Metadata = { title: "Installs & takedowns" };

export default async function InstallsPage({ searchParams }: { searchParams: Promise<{ season?: string }> }) {
  const actor = await requirePagePermission("jobs.view");
  const sp = await searchParams;
  const now = currentSeason(actor.timezone);
  const season = Number(sp.season) >= 2000 && Number(sp.season) <= now + 1 ? Number(sp.season) : now;
  // Install jobs booked since the last visit become install records (idempotent).
  await syncInstalls(actor, { season });
  const [rows, permanent] = await Promise.all([listInstalls(actor, season), listPermanentSystems(actor)]);
  return (
    <>
      <PageHeader title="Installs & takedowns" description={`Every house with lights up for the ${seasonLabel(season)} season, its takedown, and where the lights are stored.`} />
      <Installs
        season={season}
        seasons={[now + 1, now, now - 1, now - 2].filter((s) => s >= 2020)}
        rows={JSON.parse(JSON.stringify(rows.filter((r) => r.install.kind === "seasonal")))}
        permanent={JSON.parse(JSON.stringify(permanent))}
        canEdit={can(actor, "jobs.edit")}
        canCreate={can(actor, "jobs.create")}
      />
    </>
  );
}
