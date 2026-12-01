"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { deleteRouteAction, setRouteStatusAction } from "../../actions";

export function RouteControls({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const set = (s: "planned" | "in_progress" | "done") =>
    start(async () => {
      const r = await setRouteStatusAction(id, s);
      r.ok ? toast.success(r.message) : toast.error(r.message);
      router.refresh();
    });
  return (
    <div className="flex gap-2">
      {status === "planned" && (
        <Button loading={pending} onClick={() => set("in_progress")}>
          Start route
        </Button>
      )}
      {status === "in_progress" && (
        <Button loading={pending} onClick={() => set("done")}>
          Finish route
        </Button>
      )}
      {status !== "done" && (
        <Button variant="ghost" aria-label="Delete route" loading={pending} onClick={() => confirm("Delete this route? Recorded visits are kept.") && start(async () => void (await deleteRouteAction(id)))}>
          <Trash2 />
        </Button>
      )}
    </div>
  );
}
