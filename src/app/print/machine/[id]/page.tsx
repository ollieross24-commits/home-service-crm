import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { requirePagePermission } from "@/server/auth/context";
import { getMachine, machinePublicUrl } from "@/server/domain/vending";
import { PrintButton } from "../../print-button";

/** A 3×3 inch sticker: QR, machine code and a short call to action. */
export default async function MachineSticker({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission("vending.view");
  const { id } = await params;
  const d = await getMachine(actor, id).catch(() => null);
  if (!d) notFound();
  const svg = await QRCode.toString(machinePublicUrl(d.m.publicToken), { type: "svg", margin: 0 });
  const kiosk = d.m.kind === "rental_kiosk";
  return (
    <div className="space-y-4">
      <div className="print:hidden">
        <PrintButton />
      </div>
      <div className="flex h-[3in] w-[3in] flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-black p-3 text-center text-black">
        <p className="text-[13px] font-bold leading-tight">{kiosk ? "Problem renting or returning?" : "Sold out? Lost money? Problem?"}</p>
        <div className="size-[1.7in]" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="text-[11px] leading-tight">Scan to tell us — we&apos;ll fix it fast</p>
        <p className="text-[12px] font-bold">
          {actor.organizationName} · {d.m.code}
        </p>
      </div>
    </div>
  );
}
