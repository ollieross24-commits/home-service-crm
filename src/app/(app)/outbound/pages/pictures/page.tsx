import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { formatInTz } from "@/lib/dates";
import { can } from "@/server/domain/_core/actor";
import { listPictures } from "@/server/domain/outbound";
import { requireOutboundPage } from "../../gate";
import { Library } from "./library";

export const metadata: Metadata = { title: "Pictures" };

export default async function PicturesPage() {
  const actor = await requireOutboundPage("leads.view");
  const pictures = await listPictures(actor);
  return (
    <>
      <Link href="/outbound/pages" className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" aria-hidden /> Pages and forms
      </Link>
      <Library pictures={pictures.map(({ createdAt, ...p }) => ({ ...p, added: formatInTz(createdAt, actor.timezone, "MMM d, yyyy") }))} canEdit={can(actor, "leads.edit")} />
    </>
  );
}
