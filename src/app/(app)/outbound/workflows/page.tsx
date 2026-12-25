import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { courseNames } from "@/server/domain/courses";
import { listApps, listBookingTypes, listFields, listLinks, listPages, listPipelines, listProducts, listWorkflows } from "@/server/domain/outbound";
import { can } from "@/server/domain/_core/actor";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { RECIPES, flat } from "@/lib/outbound-workflows";
import { requireOutboundPage } from "../gate";
import { dateFields, detailFields, triggerText } from "./words";

export const metadata: Metadata = { title: "Workflows" };

export default async function WorkflowsPage() {
  const actor = await requireOutboundPage("leads.view");
  const [rows, pipelines, links, types, pages, courses, products, apps, fields] = await Promise.all([listWorkflows(actor), listPipelines(actor), listLinks(actor), listBookingTypes(actor), listPages(actor), courseNames(actor), listProducts(actor), listApps(actor), listFields(actor)]);
  // They run for everybody's prospects, so not for somebody who only sees their own.
  const canEdit = can(actor, "leads.edit") && !actor.ownProspectsOnly;
  const names = { stages: pipelines.flatMap((p) => p.stages.map((s) => ({ id: s.id, name: `${p.name}: ${s.name}` }))), links, books: types, forms: pages, courses, products, apps, details: detailFields(fields), dates: dateFields(fields) };
  return (
    <>
      <PageHeader
        title="Workflows"
        description="When something happens with a prospect, Squall does the next steps for you. Nothing runs until you turn it on."
        actions={
          canEdit ? (
            <Link href="/outbound/workflows/new" className={buttonVariants()}>
              <Plus /> New workflow
            </Link>
          ) : undefined
        }
      />
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Card className="self-start">
          <CardHeader title="Your workflows" />
          {rows.length === 0 ? (
            <EmptyState title="None yet" description="Start from a ready-made one, change the words, and turn it on when it reads right." />
          ) : (
            <ul className="divide-y divide-border">
              {rows.map((w) => (
                <li key={w.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5">
                  <div className="min-w-0 flex-1 basis-56">
                    <Link href={`/outbound/workflows/${w.id}`} className="text-[14px] font-medium hover:underline">
                      {w.name}
                    </Link>
                    <p className="text-[12.5px] text-muted-foreground">
                      {triggerText(w.trigger, names)}, {flat(w.steps).length === 1 ? "1 step" : `${flat(w.steps).length} steps`}
                    </p>
                  </div>
                  {w.started > 0 && (
                    <p className="text-[12.5px] tabular-nums text-muted-foreground">
                      {w.active} in it now, {w.started} started
                    </p>
                  )}
                  <Badge tone={w.enabledAt ? "success" : "neutral"}>{w.enabledAt ? "On" : "Off"}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {canEdit && (
          <Card className="self-start">
            <CardHeader title="Ready-made" />
            <ul className="divide-y divide-border">
              {RECIPES.map((r) => (
                <li key={r.key} className="px-5 py-3.5">
                  <Link href={`/outbound/workflows/new?from=${r.key}`} className="text-[14px] font-medium hover:underline">
                    {r.name}
                  </Link>
                  <p className="text-[12.5px] leading-5 text-muted-foreground">{r.what}</p>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
