"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Copy, Download, ExternalLink, MoreHorizontal, Pencil, Share, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Input } from "@/components/ui/input";
import { Alert, PageHeader } from "@/components/ui/misc";
import { namesOf, network, STATE_NAMES, type Network, type Note, type PostState } from "@/lib/social";
import { pictureSrc } from "@/lib/social-picture";
import { useRun } from "@/lib/use-run";
import { copyPostAction, deletePostAction, markPostedAction, undoPostedAction } from "../actions";
import { Notes } from "../editor";
import { NetTile } from "../net";

type Each = { network: Network; link: string | null; caption: string; notes: Note[]; open: string; problem: string | null; posted: { when: string; by: string | null; auto: boolean; url: string } | null };
type Props = {
  id: string;
  title: string;
  state: PostState;
  when: string | null;
  repeat: string | null;
  next: { id: string; when: string | null } | null;
  by: string | null;
  pictures: string[];
  auto: { service: string; networks: Network[] } | null;
  each: Each[];
  canEdit: boolean;
};
const TONE = { idea: "neutral", planned: "info", due: "warning", posted: "success" } as const;
const plain = (n: Network) => (n === "google" ? "Google" : network(n).name);

export function PostView({ id, title, state, when, repeat, next, by, pictures, auto, each, canEdit }: Props) {
  const router = useRouter();
  const { pending, run } = useRun();
  const [deleting, setDeleting] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [canShare, setCanShare] = useState(false);

  // The share sheet only opens straight from a tap, so the pictures have to be here before it.
  useEffect(() => {
    let gone = false;
    const get = async () => {
      if (typeof navigator.share !== "function" || !matchMedia("(pointer: coarse)").matches) return;
      const got = await Promise.all(
        pictures.map(async (p, i) => {
          const b = await (await fetch(pictureSrc(p))).blob();
          return new File([b], `picture-${i + 1}.jpg`, { type: b.type || "image/jpeg" });
        }),
      ).catch(() => [] as File[]);
      if (gone) return;
      setFiles(got);
      setCanShare(!got.length || !!navigator.canShare?.({ files: got }));
    };
    void get();
    return () => {
      gone = true;
    };
  }, [pictures]);

  const copy = (text: string, what = "Words copied") => navigator.clipboard.writeText(text).then(() => toast.success(what), () => toast.error("Couldn't copy. Select the words instead."));
  const share = async (e: Each) => {
    // Some apps drop the words when there's a picture, so they're on the clipboard as well.
    await navigator.clipboard.writeText(e.caption).catch(() => {});
    await navigator.share({ text: e.caption, ...(files.length ? { files } : {}) }).catch(() => {});
  };
  const sub = [when, repeat ? repeat.toLowerCase() : null, by ? `by ${by}` : null].filter(Boolean).join(", ");

  return (
    <>
      <PageHeader
        title={title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={TONE[state]}>{STATE_NAMES[state]}</Badge> {sub}
          </span>
        }
        actions={
          canEdit && (
            <>
              {state !== "posted" && (
                <Link href={`/social/${id}/edit`} className={buttonVariants({ variant: "secondary" })}>
                  <Pencil /> {state === "idea" ? "Edit and plan" : "Edit"}
                </Link>
              )}
              {state === "posted" && (
                <Button variant="secondary" loading={pending} onClick={() => run(() => copyPostAction(id), (r) => router.push(`/social/${(r.data as { id: string }).id}/edit`))}>
                  <Copy /> Post again
                </Button>
              )}
              <Dropdown>
                <DropdownTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label="More">
                    <MoreHorizontal />
                  </Button>
                </DropdownTrigger>
                <DropdownContent align="end">
                  {state !== "posted" && (
                    <DropdownItem onSelect={() => run(() => copyPostAction(id), (r) => router.push(`/social/${(r.data as { id: string }).id}/edit`))}>
                      <Copy /> Make a copy
                    </DropdownItem>
                  )}
                  <DropdownItem onSelect={() => setDeleting(true)}>
                    <Trash2 /> Delete
                  </DropdownItem>
                </DropdownContent>
              </Dropdown>
            </>
          )
        }
      />

      {auto && auto.networks.length > 0 && (
        <Alert tone="info" className="mb-4">
          {auto.service} puts this on {namesOf(auto.networks)} by itself at that time.
        </Alert>
      )}
      {next && (
        <p className="mb-4 text-[13.5px] text-muted-foreground">
          The next one is planned{next.when ? ` for ${next.when}` : ""}.{" "}
          <Link href={`/social/${next.id}`} className="underline underline-offset-4 hover:text-foreground">
            Open it
          </Link>
        </p>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 space-y-4 max-lg:order-2">
          {each.length === 0 && (
            <Card>
              <CardBody className="text-[13.5px] text-muted-foreground">Pick where it goes and it&apos;s ready to post from here.</CardBody>
            </Card>
          )}
          {each.map((e) => (
            <section key={e.network} aria-label={network(e.network).name}>
              <Card>
                <CardBody className="space-y-3">
                  <div className="flex min-h-8 items-center gap-2.5">
                    <NetTile n={e.network} size={22} />
                    <h2 className="flex-1 text-[14.5px] font-semibold">{network(e.network).name}</h2>
                    {e.posted && (
                      <span className="flex items-center gap-1.5 text-[13px] text-success">
                        <Check className="size-4" aria-hidden /> {e.posted.auto ? `Handed to ${e.posted.by}` : "Posted"}
                      </span>
                    )}
                  </div>
                  {e.problem && !e.posted && <Alert tone="danger">{e.problem}</Alert>}
                  {e.posted ? (
                    <Posted id={id} e={e} canEdit={canEdit} pending={pending} run={run} />
                  ) : (
                    <>
                      <p className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-surface-2 px-3.5 py-3 text-[14px] leading-6">{e.caption || <span className="text-muted-foreground">No words, only the picture.</span>}</p>
                      <Notes notes={e.notes} />
                      {canEdit && (
                        <div className="flex flex-wrap items-center gap-2">
                          {canShare && (
                            <Button onClick={() => void share(e)}>
                              <Share /> Share
                            </Button>
                          )}
                          <a href={e.open} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: canShare ? "secondary" : "primary" })} onClick={() => void copy(e.caption, `Words copied. Paste them in ${plain(e.network)}.`)}>
                            <ExternalLink /> Copy words and open {plain(e.network)}
                          </a>
                          {network(e.network).link === "button" && e.link && (
                            <Button variant="secondary" onClick={() => void copy(e.link!, "Link copied")}>
                              <Copy /> Copy link
                            </Button>
                          )}
                          <Button variant="ghost" loading={pending} onClick={() => run(() => markPostedAction(id, e.network))}>
                            <Check /> Mark as posted
                          </Button>
                        </div>
                      )}
                    </>
                  )}
                </CardBody>
              </Card>
            </section>
          ))}
        </div>

        {pictures.length > 0 && (
          <aside aria-labelledby="pics" className="min-w-0 max-lg:order-1">
            <h2 id="pics" className="mb-2 text-[14px] font-semibold">
              {pictures.length === 1 ? "Picture" : `${pictures.length} pictures`}
            </h2>
            <ul className="grid grid-cols-3 gap-2 lg:grid-cols-2">
              {pictures.map((p, i) => (
                <li key={p} className={pictures.length === 1 ? "col-span-full max-w-40 lg:max-w-none" : undefined}>
                  <a href={pictureSrc(p)} download={`picture-${i + 1}.jpg`} className="group relative block" aria-label={`Save picture ${i + 1}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={pictureSrc(p)} alt="" className={pictures.length === 1 ? "w-full rounded-md border border-border" : "aspect-square w-full rounded-md border border-border object-cover"} />
                    <span className="absolute bottom-1.5 right-1.5 grid size-8 place-items-center rounded-md bg-black/70 text-white group-hover:bg-black">
                      <Download className="size-4" aria-hidden />
                    </span>
                  </a>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[12.5px] text-muted-foreground">Tap one to save it to this device.</p>
          </aside>
        )}
      </div>

      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent size="sm" title="Delete this post?" description={state === "posted" ? "It stays up on your pages. Only the record here goes." : "It won't be posted, and it can't be brought back."}>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDeleting(false)}>
              Keep it
            </Button>
            <Button variant="danger" loading={pending} onClick={() => run(() => deletePostAction(id), () => router.push("/social"))}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Posted({ id, e, canEdit, pending, run }: { id: string; e: Each; canEdit: boolean; pending: boolean; run: ReturnType<typeof useRun>["run"] }) {
  const [url, setUrl] = useState("");
  const p = e.posted!;
  return (
    <div className="space-y-3">
      <p className="text-[13.5px] text-muted-foreground">
        {p.when}
        {p.by && !p.auto ? ` by ${p.by}` : ""}.{" "}
        {p.auto && "Look at your page to be sure it's up. "}
        {p.url && (
          <a href={p.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-foreground">
            See it
          </a>
        )}
      </p>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          {!p.url && (
            <>
              <Input type="url" value={url} onChange={(x) => setUrl(x.target.value)} placeholder="Link to the post, if you want to keep it" aria-label={`Link to the ${network(e.network).name} post`} className="min-w-0 max-w-sm flex-1 basis-56" />
              {url && (
                <Button variant="secondary" loading={pending} onClick={() => run(() => markPostedAction(id, e.network, url))}>
                  Save link
                </Button>
              )}
            </>
          )}
          <Button variant="ghost" disabled={pending} onClick={() => run(() => undoPostedAction(id, e.network))}>
            Not posted after all
          </Button>
        </div>
      )}
    </div>
  );
}
