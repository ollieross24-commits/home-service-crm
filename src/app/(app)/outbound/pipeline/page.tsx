import type { Metadata } from "next";
import { pipelineBoard } from "@/server/domain/outbound";
import { can } from "@/server/domain/_core/actor";
import { PageHeader } from "@/components/ui/misc";
import { requireOutboundPage } from "../gate";
import { Board } from "./board";

export const metadata: Metadata = { title: "Pipeline" };

export default async function PipelinePage() {
  const actor = await requireOutboundPage("leads.view");
  const rows = await pipelineBoard(actor);
  return (
    <>
      <PageHeader title="Pipeline" description="From first conversation to signed client. Set the setup fee and monthly value on each deal." />
      <Board
        currency={actor.currency}
        canEdit={can(actor, "leads.edit")}
        cards={rows.map((p) => ({ id: p.id, company: p.company, contactName: p.contactName, stage: p.stage, setupFeeCents: p.setupFeeCents, monthlyCents: p.monthlyCents, lostReason: p.lostReason }))}
      />
    </>
  );
}
