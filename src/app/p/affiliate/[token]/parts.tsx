"use client";
import { useState } from "react";
import { Copy, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRun } from "@/lib/use-run";
import { cn } from "@/lib/utils";
import { savePayToAction } from "./actions";

export function ShareLink({ url, label, big }: { url: string; label: string; big?: boolean }) {
  const copy = () => navigator.clipboard.writeText(url).then(() => toast.success("Link copied"), () => toast.error("Couldn't copy. Select the link and copy it."));
  return (
    <div className={cn("flex items-center gap-2", big && "mt-3 rounded-lg border border-border bg-surface p-2 pl-4 shadow-sm")}>
      <span className={cn("min-w-0 flex-1 select-all break-all", big ? "text-[16px] font-medium" : "text-[14.5px]")}>{url.replace(/^https?:\/\//, "")}</span>
      {big && (
        // Only phones have a share sheet worth opening.
        <Button type="button" variant="secondary" className="sm:hidden" aria-label="Share" onClick={() => (navigator.share ? navigator.share({ url }).catch(() => {}) : copy())}>
          <Share2 />
        </Button>
      )}
      <Button type="button" variant={big ? "primary" : "secondary"} size={big ? "md" : "sm"} onClick={copy} aria-label={`Copy ${label.toLowerCase()}`}>
        <Copy /> Copy
      </Button>
    </div>
  );
}

export function PayTo({ token, value }: { token: string; value: string | null }) {
  const { pending, run } = useRun();
  const [editing, setEditing] = useState(!value);
  const [v, setV] = useState(value ?? "");
  return (
    <div className="mt-6">
      <h3 className="text-[14.5px] font-medium" id="payto">How you get paid</h3>
      {editing ? (
        <form
          className="mt-2 flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => savePayToAction(token, v), () => setEditing(false));
          }}
        >
          <Input aria-labelledby="payto" value={v} onChange={(e) => setV(e.target.value)} placeholder="Interac e-Transfer to your email" maxLength={200} />
          <Button type="submit" loading={pending} disabled={v.trim().length < 3 || v === value}>
            Save
          </Button>
        </form>
      ) : (
        <p className="mt-1 flex items-center justify-between gap-4 text-[14.5px]">
          <span className="min-w-0 break-words">{v}</span>
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
            Change
          </Button>
        </p>
      )}
    </div>
  );
}
