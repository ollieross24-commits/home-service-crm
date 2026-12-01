import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { customerTags } from "@/server/domain/marketing";
import { PageHeader } from "@/components/ui/misc";
import { CampaignBuilder } from "../builder";

export const metadata: Metadata = { title: "New campaign" };

export default async function NewCampaignPage() {
  const actor = await requirePagePermission("marketing.manage");
  return (
    <>
      <PageHeader title="New campaign" />
      <CampaignBuilder tags={await customerTags(actor)} company={actor.organizationName} />
    </>
  );
}
