"use client";
import { useState, useTransition } from "react";
import { CreditCard, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { formatMoney, parseMoneyToCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { payByCardAction } from "./actions";

export function PayPanel({ token, balanceCents, cardEnabled, businessName }: { token: string; balanceCents: number; cardEnabled: boolean; businessName: string }) {
  const [tipPct, setTipPct] = useState<number | "custom">(0);
  const [custom, setCustom] = useState("");
  const [save, setSave] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const tip = tipPct === "custom" ? (parseMoneyToCents(custom) ?? 0) : Math.round((balanceCents * tipPct) / 100);
  return (
    <div className="space-y-4 rounded-lg border border-border bg-surface p-5">
      <div className="flex items-baseline justify-between">
        <p className="text-[15px] font-semibold">Amount due</p>
        <p className="text-[22px] font-semibold tabular">{formatMoney(balanceCents)}</p>
      </div>
      {!cardEnabled ? (
        <p className="text-[13.5px] text-muted-foreground">Online card payment isn&apos;t available for {businessName} yet. See &quot;Other ways to pay&quot; below.</p>
      ) : (
        <>
          <div>
            <p className="mb-1.5 text-[13px] font-medium">Add a tip for the crew? (optional)</p>
            <div className="flex flex-wrap gap-1.5">
              {[0, 10, 15, 20].map((p) => (
                <button key={p} type="button" onClick={() => setTipPct(p)} className={cn("rounded-md border px-3 py-1.5 text-[13px]", tipPct === p ? "border-primary bg-primary-soft text-primary-soft-foreground" : "border-border")}>
                  {p === 0 ? "No tip" : `${p}%`}
                </button>
              ))}
              <button type="button" onClick={() => setTipPct("custom")} className={cn("rounded-md border px-3 py-1.5 text-[13px]", tipPct === "custom" ? "border-primary bg-primary-soft text-primary-soft-foreground" : "border-border")}>
                Other
              </button>
              {tipPct === "custom" && <Input value={custom} onChange={(e) => setCustom(e.target.value)} inputMode="decimal" placeholder="$" className="w-24" aria-label="Tip amount" />}
            </div>
          </div>
          <label className="flex items-start gap-2 text-[13px] text-muted-foreground">
            <Checkbox checked={save} onCheckedChange={(v) => setSave(v === true)} className="mt-0.5" />
            Save my card with {businessName} for future visits. I can ask them to remove it at any time.
          </label>
          {err && <Alert tone="danger">{err}</Alert>}
          <Button
            size="lg"
            className="w-full"
            loading={pending}
            onClick={() =>
              start(async () => {
                const r = await payByCardAction(token, tip, save);
                if (r.ok) window.location.href = r.url;
                else setErr(r.message);
              })
            }
          >
            <CreditCard /> Pay {formatMoney(balanceCents + tip)} by card
          </Button>
          <p className="flex items-center justify-center gap-1 text-[12px] text-subtle-foreground">
            <Lock className="size-3" /> Secure checkout by Stripe. Card details never touch this site.
          </p>
        </>
      )}
    </div>
  );
}
