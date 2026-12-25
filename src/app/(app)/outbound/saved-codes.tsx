"use client";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Saved details to copy into words that have no "Insert a detail" of their own. */
export function SavedCodes({ saved, className }: { saved: { key: string; name: string }[]; className?: string }) {
  if (!saved.length) return null;
  const copy = (key: string) => void navigator.clipboard.writeText(`{{saved.${key}}}`).then(() => toast.success("Copied. Paste it where it should show."), () => toast.error(`Couldn't copy. Type {{saved.${key}}} instead.`));
  return (
    <div role="group" aria-label="Saved details" className={cn("space-y-1.5", className)}>
      <p className="text-[12.5px] text-muted-foreground">Copy a saved detail and paste it into the words.</p>
      <div className="flex flex-wrap gap-1.5">
        {saved.map((s) => (
          <Button key={s.key} type="button" size="sm" variant="secondary" onClick={() => copy(s.key)}>
            <Copy /> {s.name}
          </Button>
        ))}
      </div>
    </div>
  );
}
