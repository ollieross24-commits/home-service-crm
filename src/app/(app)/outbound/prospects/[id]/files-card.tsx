"use client";
import { useRouter } from "next/navigation";
import { FileText, Image as ImageIcon, MoreHorizontal } from "lucide-react";
import { UploadButton } from "@/components/crm/file-upload";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { formatInTz } from "@/lib/dates";
import { FILE_TYPES, fileSize } from "@/lib/shared-files";
import { useRun } from "@/lib/use-run";
import { deleteProspectFileAction } from "../../crm-actions";
import { shareFileAction } from "../../portal-actions";

export type ProspectFile = { id: string; name: string; type: string; bytes: number; at: string; /** On their client page. */ shared: boolean; /** They sent it from their page, or somebody sent it in with a form. */ from: "page" | "form" | null; /** What they were asked for. */ about: string | null };

/** Photos and PDFs kept with a prospect. Only the team sees them, until one goes along with an email or on their client page. */
export function FilesCard({ id, files, canEdit, tz }: { id: string; files: ProspectFile[]; canEdit: boolean; tz: string }) {
  const router = useRouter();
  const { pending, run } = useRun();
  if (!files.length && !canEdit) return null;
  return (
    <Card>
      <CardHeader title="Files" actions={canEdit ? <UploadButton kind="document" entityType="prospect" entityId={id} label="Add files" accept={FILE_TYPES} size="sm" onUploaded={() => router.refresh()} /> : undefined} />
      {files.length === 0 ? (
        <CardBody className="text-[13.5px] text-muted-foreground">Keep their photos, quotes and contracts here. You can attach any of them to an email or share it on their client page.</CardBody>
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
                    {f.about && `, for: ${f.about}`}
                  </span>
                </span>
                {f.from && <Badge>{f.from === "page" ? "From them" : "From a form"}</Badge>}
                {f.shared && <Badge tone="info">On their page</Badge>}
                {canEdit && (
                  <Dropdown>
                    <DropdownTrigger asChild>
                      <Button size="icon-sm" variant="ghost" aria-label={`More for ${f.name}`} disabled={pending}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownTrigger>
                    <DropdownContent>
                      <DropdownItem onSelect={() => run(() => shareFileAction(id, f.id, !f.shared))}>{f.shared ? "Take off their client page" : "Share on their client page"}</DropdownItem>
                      <DropdownItem onSelect={() => { if (confirm(`Delete ${f.name}? It can't be brought back.`)) run(() => deleteProspectFileAction(id, f.id)); }}>Delete</DropdownItem>
                    </DropdownContent>
                  </Dropdown>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
