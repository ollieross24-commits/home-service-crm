"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { UploadButton } from "@/components/crm/file-upload";
import { Button } from "@/components/ui/button";
import { deletePhotoAction } from "../actions";

type Photo = {
  id: string;
  kind: string;
  filename: string;
  contentType: string;
  createdAt: string;
  mine: boolean;
};

export function JobPhotos({
  jobId,
  photos,
  canUpload,
  canDeleteAny,
}: {
  jobId: string;
  photos: Photo[];
  canUpload: boolean;
  canDeleteAny: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<Photo | null>(null);
  const [, start] = useTransition();
  const groups = [
    { key: "photo_before", label: "Before" },
    { key: "photo_after", label: "After" },
    { key: "photo", label: "Other" },
  ];
  return (
    <div className="space-y-4">
      {canUpload && (
        <div className="flex flex-wrap gap-2">
          <UploadButton
            kind="photo_before"
            entityType="job"
            entityId={jobId}
            label="Before photos"
            camera
            onUploaded={() => router.refresh()}
          />
          <UploadButton
            kind="photo_after"
            entityType="job"
            entityId={jobId}
            label="After photos"
            camera
            onUploaded={() => router.refresh()}
          />
        </div>
      )}
      {photos.length === 0 && (
        <p className="text-[13.5px] text-muted-foreground">No photos yet.</p>
      )}
      {photos.some((p) => p.kind === "photo_before" || p.kind === "photo_after") && (
        <p className="text-[12.5px] text-muted-foreground">
          Your customer sees the first before photo with the first after photo, and so on, on their job page and invoice.
        </p>
      )}
      {groups.map((g) => {
        const list = photos.filter((p) => p.kind === g.key);
        if (!list.length) return null;
        return (
          <div key={g.key}>
            <p className="mb-1.5 text-[12.5px] font-medium text-muted-foreground">
              {g.label}
            </p>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {list.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setOpen(p)}
                  className="aspect-square overflow-hidden rounded-md border border-border bg-surface-2"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/files/${p.id}`}
                    alt={`${g.label} photo`}
                    className="size-full object-cover"
                    loading="lazy"
                  />
                </button>
              ))}
            </div>
          </div>
        );
      })}
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-label="Photo"
          onClick={() => setOpen(null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/api/files/${open.id}`}
            alt=""
            className="max-h-full max-w-full rounded"
            onClick={(e) => e.stopPropagation()}
          />
          <div className="absolute right-4 top-4 flex gap-2">
            {(open.mine || canDeleteAny) && (
              <Button
                variant="secondary"
                size="icon"
                aria-label="Delete photo"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!confirm("Delete this photo?")) return;
                  start(async () => {
                    const r = await deletePhotoAction(jobId, open.id);
                    r.ok
                      ? toast.success("Photo deleted")
                      : toast.error(r.message);
                    setOpen(null);
                    router.refresh();
                  });
                }}
              >
                <Trash2 />
              </Button>
            )}
            <Button
              variant="secondary"
              size="icon"
              aria-label="Close"
              onClick={() => setOpen(null)}
            >
              <X />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
