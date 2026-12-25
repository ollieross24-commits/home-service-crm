"use client";
import { useRef, useState } from "react";
import { Camera, FileUp, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** Uploads files to /api/files. Uses the phone camera when `camera` is set. */
export function UploadButton({
  kind,
  entityType,
  entityId,
  label,
  camera,
  accept = "image/*",
  multiple = true,
  onUploaded,
  variant = "secondary",
  size,
}: {
  kind: string;
  entityType?: string | null;
  entityId?: string | null;
  label: string;
  camera?: boolean;
  accept?: string;
  multiple?: boolean;
  onUploaded: (files: { id: string; contentType: string; name: string }[]) => void;
  variant?: "secondary" | "primary" | "ghost";
  size?: "sm";
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <input
        ref={ref}
        type="file"
        className="hidden"
        accept={accept}
        multiple={multiple}
        {...(camera ? { capture: "environment" as const } : {})}
        aria-label={label}
        onChange={async (e) => {
          const list = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (!list.length) return;
          setBusy(true);
          const done: { id: string; contentType: string; name: string }[] = [];
          for (const f of list) {
            const fd = new FormData();
            fd.append("file", f);
            fd.append("kind", kind);
            if (entityType) fd.append("entityType", entityType);
            if (entityId) fd.append("entityId", entityId);
            const res = await fetch("/api/files", { method: "POST", body: fd });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) toast.error(`${f.name}: ${body.error ?? (res.status === 413 ? "it's too big. Try one under 4 MB" : "upload failed")}`);
            else done.push({ id: body.id, contentType: body.contentType, name: f.name });
          }
          setBusy(false);
          if (done.length) {
            toast.success(done.length === 1 ? "Uploaded" : `${done.length} files uploaded`);
            onUploaded(done);
          }
        }}
      />
      <Button type="button" variant={variant} size={size} disabled={busy} onClick={() => ref.current?.click()}>
        {busy ? <Loader2 className="animate-spin" /> : camera ? <Camera /> : <FileUp />} {label}
      </Button>
    </>
  );
}
