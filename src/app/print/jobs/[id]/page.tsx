import { notFound } from "next/navigation";
import { requireActor } from "@/server/auth/context";
import { getJob } from "@/server/domain/jobs";
import { JobSheet } from "../../job-sheet";

export default async function PrintJobPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const data = await getJob(actor, id).catch(() => null);
  if (!data) notFound();
  return <JobSheet data={data} tz={actor.timezone} orgName={actor.organizationName} />;
}
