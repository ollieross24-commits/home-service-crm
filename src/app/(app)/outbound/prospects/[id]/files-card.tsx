"use client";
import { useRouter } from "next/navigation";
import { FileText, Image as ImageIcon, X } from "lucide-react";
import { UploadButton } from "@/components/crm/file-upload";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { formatInTz } from "@/lib/dates";
import { FILE_TYPES, fileSize } from "@/lib/shared-files";
import { useRun } from "@/lib/use-run";
import { deleteProspectFileAction } from "../../crm-actions";

export type ProspectFile = { id: string; name: string; type: string; bytes: number; at: string };

/** Photos and PDFs kept with a prospect. Only the team sees them, until one goes along with an email. */
export function FilesCard({ id, files, canEdit, tz }: { id: string; files: ProspectFile[]; canEdit: boolean; tz: string }) {
  const router = useRouter();
  const { pending, run } = useRun();
  if (!files.length && !canEdit) return null;
  return (
    <Card>
      <CardHeader title="Files" actions={canEdit ? <UploadButton kind="document" entityType="prospect" entityId={id} label="Add files" accept={FILE_TYPES} size="sm" onUploaded={() => router.refresh()} /> : undefined} />
      {files.length === 0 ? (
        <CardBody className="text-[13.5px] text-muted-foreground">Keep their photos, quotes and contracts here. You can attach any of them to an email.</CardBody>
      ) : (
        <ul className="divide-y divide-border">
          {files.map((f) => {
            const Icon = f.type === "application/pdf" ? FileText : ImageIcon;
            return (
              <li key={f.id} className="flex items-center gap-3 px-5 py-2.5 text-[13.5px]">
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1">
                  <a href={`/api/files/${f.id}`} target="_blank" rel="noreferrer" className="block truncate font-medium hover:underline">
                    {f.name}
                  </a>
                  <span className="text-[12.5px] text-muted-foreground">
                    {fileSize(f.bytes)}, {formatInTz(f.at, tz, "MMM d, yyyy")}
                  </span>
                </span>
                {canEdit && (
                  <Button size="icon-sm" variant="ghost" aria-label={`Delete ${f.name}`} disabled={pending} onClick={() => confirm(`Delete ${f.name}? It can't be brought back.`) && run(() => deleteProspectFileAction(id, f.id))}>
                    <X />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
