import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { socialPost } from "@/server/domain/social";
import type { Network } from "@/lib/social";
import { isoToLocalInput } from "@/lib/tz-input";
import { PostEditor } from "../../editor";
import { editorProps } from "../../editor-data";

export const metadata: Metadata = { title: "Edit post" };

export default async function EditPostPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission("marketing.manage");
  const { id } = await params;
  const d = /^[0-9a-f-]{36}$/.test(id) ? await socialPost(actor, id).catch(() => null) : null;
  if (!d) notFound();
  const p = d.post;
  if (p.doneAt) redirect(`/social/${id}`);
  return (
    <PostEditor
      id={id}
      posted={Object.keys(p.posted) as Network[]}
      pictureHint={null}
      start={{ body: p.body, versions: p.versions, networks: p.networks, pictures: p.pictures, linkKind: p.linkKind, link: p.link ?? "", at: isoToLocalInput(p.scheduledAt, actor.timezone), auto: p.auto, repeatWeeks: p.repeatWeeks }}
      {...await editorProps(actor, d.settings.links)}
    />
  );
}
