"use client";
import { Link2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** Copies the customer's booking page link: who's coming, when, the price and the terms. */
export function CustomerLinkButton({ url }: { url: string }) {
  return (
    <Button
      variant="secondary"
      size="lg"
      onClick={async () => {
        try {
          if (navigator.share && matchMedia("(pointer: coarse)").matches) {
            await navigator.share({ url, title: "Your booking" });
            return;
          }
          await navigator.clipboard.writeText(url);
          toast.success("Customer link copied");
        } catch (e) {
          if ((e as Error).name !== "AbortError") toast.error("Couldn't copy. Long-press to copy: " + url);
        }
      }}
    >
      <Link2 className="size-4" aria-hidden /> Customer link
    </Button>
  );
}
