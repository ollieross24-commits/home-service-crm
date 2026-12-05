"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { searchCustomersAction } from "@/app/(app)/crm-actions";
import { createMockupAction } from "../../actions";

type Owner = { kind: "customer" | "lead"; id: string; name: string; label: string };

export function NewMockupForm({ owner: start }: { owner: Owner | null }) {
  const router = useRouter();
  const [owner, setOwner] = useState(start);
  const [label, setLabel] = useState(start?.label ?? "");
  const [cq, setCq] = useState("");
  const [cands, setCands] = useState<{ id: string; name: string; address: string | null }[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (cq.trim().length < 2) return;
    const t = setTimeout(async () => setCands(((await searchCustomersAction(cq).catch(() => [])) as { id: string; name: string; address: string | null }[]).slice(0, 6)), 250);
    return () => clearTimeout(t);
  }, [cq]);

  const start_ = async () => {
    setBusy(true);
    const r = await createMockupAction({ customerId: owner?.kind === "customer" ? owner.id : null, leadId: owner?.kind === "lead" ? owner.id : null, label: label.trim() || owner?.name || "House mockup" });
    if (!r.ok) {
      setBusy(false);
      return toast.error(r.message);
    }
    router.push(`/lighting/mockup/${r.id}`);
  };

  return (
    <Card className="max-w-xl">
      <CardBody className="space-y-3 text-[13.5px]">
        {owner ? (
          <p>
            For <b>{owner.name}</b>{" "}
            <button type="button" className="text-primary hover:underline" onClick={() => setOwner(null)}>
              Change
            </button>
          </p>
        ) : (
          <div className="relative">
            <Input value={cq} onChange={(e) => setCq(e.target.value)} placeholder="Customer (optional: search by name or phone)" aria-label="Customer" />
            {cands.length > 0 && (
              <ul className="absolute z-50 mt-1 w-full overflow-hidden rounded-md border border-border bg-surface shadow-lg">
                {cands.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      className="w-full px-3 py-2 text-left hover:bg-surface-2"
                      onClick={() => {
                        setOwner({ kind: "customer", id: c.id, name: c.name, label: c.address ?? c.name });
                        if (!label) setLabel(c.address ?? c.name);
                        setCands([]);
                        setCq("");
                      }}
                    >
                      {c.name} {c.address && <span className="text-muted-foreground">· {c.address}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <label className="block">
          <span className="font-medium">Name</span>
          <Input value={label} onChange={(e) => setLabel(e.target.value)} className="mt-1" placeholder="e.g. 12 Holly Lane" />
        </label>
        <Button type="button" onClick={start_} disabled={busy}>
          {busy ? "Starting…" : "Next: add the photo"}
        </Button>
      </CardBody>
    </Card>
  );
}
