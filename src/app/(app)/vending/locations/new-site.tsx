"use client";
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { SiteForm, type SiteValues } from "./site-form";

export function NewSite({ hosts, initial, label }: { hosts: { id: string; name: string }[]; initial?: SiteValues; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={initial ? "secondary" : "primary"} onClick={() => setOpen(true)}>
        {!initial && <Plus />} {label ?? "Add location"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={initial ? `Edit ${initial.name}` : "Add location"} className="max-w-2xl">
          <SiteForm hosts={hosts} initial={initial} onDone={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}
