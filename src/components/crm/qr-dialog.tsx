"use client";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";

/** A QR code for a link of yours, big enough to print. Made in the browser, only when it's asked for. */
export function QrDialog({ url, name, hint, onClose }: { url: string; name: string; hint?: string; onClose: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void import("qrcode")
      .then((m) => (m.default ?? m).toDataURL(url, { width: 1200, margin: 2, errorCorrectionLevel: "M" }))
      .then((s) => live && setSrc(s))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [url]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" title="QR code" description={hint}>
        <DialogBody>
          <div className="mx-auto aspect-square w-56 rounded-lg border border-border bg-white p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {src && <img src={src} alt={`QR code for ${name}`} className="size-full" />}
            {failed && <p className="p-4 text-[13.5px] text-[#50585f]">The code couldn&apos;t be made. Close this and try again.</p>}
          </div>
          <p className="break-all text-center text-[12.5px] text-muted-foreground">{url.replace(/^https?:\/\//, "").replace(/\?.*$/, "")}</p>
        </DialogBody>
        <DialogFooter>
          {src && (
            <a href={src} download={`${name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").toLowerCase() || "qr"}-code.png`} className={buttonVariants({})}>
              <Download /> Download picture
            </a>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
