"use client";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { archiveBusinessAction } from "@/app/businesses/actions";

/** Owners with more than one business can archive this one; an extra business stops its secondary plan. */
export function ArchiveBusiness({ name, extra }: { name: string; extra: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Card>
      <CardHeader title="Archive this business" />
      <CardBody className="flex flex-wrap items-center justify-between gap-3 text-[13.5px]">
        <p className="min-w-0 flex-1 text-muted-foreground">
          {name} disappears from your business switcher. Nothing is deleted.{extra ? " Its secondary plan stops from your next bill." : ""}
        </p>
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() =>
            confirm(`Archive ${name}?`) &&
            start(async () => {
              const r = await archiveBusinessAction();
              if (r && !r.ok) toast.error(r.message ?? "Couldn't archive");
            })
          }
        >
          Archive business
        </Button>
      </CardBody>
    </Card>
  );
}
