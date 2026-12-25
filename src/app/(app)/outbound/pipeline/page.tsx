import type { Metadata } from "next";
import { listOwners, listPipelines, pipelineBoard } from "@/server/domain/outbound";
import { can } from "@/server/domain/_core/actor";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { todayIso } from "@/lib/dates";
import { requireOutboundPage } from "../gate";
import { Board } from "./board";

export const metadata: Metadata = { title: "Pipeline" };

export default async function PipelinePage({ searchParams }: { searchParams: Promise<{ p?: string; owner?: string }> }) {
  const actor = await requireOutboundPage("leads.view");
  const sp = await searchParams;
  const [pipelines, owners] = await Promise.all([listPipelines(actor), listOwners(actor)]);
  const pipeline = pipelines.find((p) => p.id === sp.p) ?? pipelines[0];
  if (!pipeline)
    return (
      <>
        <PageHeader title="Pipeline" />
        <Card>
          <EmptyState title="No pipeline yet" description="One is made for you with your first deal." />
        </Card>
      </>
    );
  const owner = owners.find((o) => o.id === sp.owner);
  const deals = await pipelineBoard(actor, pipeline.id, { ownerId: owner?.id });
  return (
    <Board
      key={pipeline.id}
      pipelines={pipelines}
      pipelineId={pipeline.id}
      owners={owners}
      ownerId={owner?.id ?? ""}
      today={todayIso(actor.timezone)}
      currency={actor.currency}
      canEdit={can(actor, "leads.edit")}
      deals={deals.map((d) => ({ ...d, pipelineId: pipeline.id, since: d.stageChangedAt.toISOString() }))}
    />
  );
}
