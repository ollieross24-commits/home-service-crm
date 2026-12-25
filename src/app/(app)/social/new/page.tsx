import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { socialSetup } from "@/server/domain/social";
import { isIsoDay } from "@/lib/dates";
import { STARTERS } from "@/lib/social";
import { PostEditor } from "../editor";
import { editorProps } from "../editor-data";

export const metadata: Metadata = { title: "New post" };

export default async function NewPostPage({ searchParams }: { searchParams: Promise<{ start?: string; day?: string }> }) {
  const actor = await requirePagePermission("marketing.manage");
  const { start, day } = await searchParams;
  const settings = await socialSetup(actor);
  const props = await editorProps(actor, settings.links);
  const s = STARTERS.find((x) => x.key === start);
  return (
    <PostEditor
      id={null}
      posted={[]}
      pictureHint={s?.picture ?? null}
      start={{ body: s?.body ?? "", versions: {}, networks: settings.networks.length ? settings.networks : ["facebook", "google"], pictures: [], linkKind: s && !(s.link === "quote" && !props.service) ? s.link : "none", link: "", at: isIsoDay(day) ? `${day}T10:00` : "", auto: false, repeatWeeks: 0 }}
      {...props}
    />
  );
}
