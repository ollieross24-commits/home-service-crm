"use client";
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { MachineForm } from "./machine-form";

export function NewMachineButton({ sites, open: initialOpen }: { sites: { id: string; name: string }[]; open: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus /> Add machine
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Add machine" className="max-w-2xl">
          <MachineForm sites={sites} />
        </DialogContent>
      </Dialog>
    </>
  );
}
