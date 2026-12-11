import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getMockup } from "@/server/domain/lighting/mockups";
import { PageHeader } from "@/components/ui/misc";
import { MockupEditor } from "../mockup-editor";

export const metadata: Metadata = { title: "Lights mockup" };

export default async function MockupPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission("estimates.view");
  const { id } = await params;
  const { mockup: m, customer, lead, estimate, quotes } = await getMockup(actor, id);
  return (
    <>
      <PageHeader title={m.label} description="Draw the lights on the photo, pick colours and patterns, and turn the photo to evening." />
      {/* Keyed by the mockup, not its photo: the editor swaps photos itself, and remounting when the refresh after an
          upload lands would throw away colours picked or strands drawn while it was on its way. */}
      <MockupEditor
        key={m.id}
        initial={{
          id: m.id,
          label: m.label,
          photoFileId: m.photoFileId,
          design: m.design,
          owner: customer ? { kind: "customer", ...customer } : lead ? { kind: "lead", ...lead } : null,
          estimate,
          quotes,
        }}
        canAttach={can(actor, "estimates.edit")}
      />
    </>
  );
}
