"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { findPictures, pictureHref, pictureKind, type LibraryPicture } from "@/lib/pictures";
import { useRun } from "@/lib/use-run";
import { cn } from "@/lib/utils";
import { deletePicturesAction, savePictureAction } from "../actions";
import { Thumb } from "./thumb";
import { PICTURE_FILES, keepPicture } from "./upload";

type Row = LibraryPicture & { added: string; old: boolean };
const STEP = 60;
const sentWith = (n: number) => (n === 1 ? "1 email that went out" : `${n} emails that went out`);

export function Library({ pictures, canEdit }: { pictures: Row[]; canEdit: boolean }) {
  const router = useRouter();
  const { pending, run } = useRun();
  const file = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [loose, setLoose] = useState(false);
  const [many, setMany] = useState(STEP);
  const [open, setOpen] = useState<Row | null>(null);
  const [adding, setAdding] = useState<[now: number, of: number] | null>(null);
  const [over, setOver] = useState(false);

  const unused = pictures.filter((p) => !p.uses.length && !p.sent);
  const only = loose && unused.length > 0;
  const shown = findPictures(only ? unused : pictures, q);
  const clear = shown.filter((p) => !p.uses.length && p.old);

  const add = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (!files.length || adding) return;
    let [fresh, had] = [0, 0];
    const problems: string[] = [];
    for (const [i, f] of files.entries()) {
      setAdding([i + 1, files.length]);
      const r = await keepPicture(f);
      if ("problem" in r) problems.push(files.length > 1 ? `${f.name}: ${r.problem}` : r.problem);
      else if (r.had) had++;
      else fresh++;
    }
    setAdding(null);
    if (file.current) file.current.value = "";
    if (fresh) toast.success(fresh === 1 ? "Picture added" : `${fresh} pictures added`);
    if (had) toast(had === 1 ? "You already had that picture" : `You already had ${had} of those`);
    if (problems.length) toast.error(problems.length > 2 ? `${problems.slice(0, 2).join(" ")} And ${problems.length - 2} more didn't work.` : problems.join(" "));
    router.refresh();
  };

  return (
    <>
      <PageHeader
        title="Pictures"
        description="Every picture from your pages, blog, courses, shop and emails, ready to use again."
        actions={
          canEdit ? (
            <>
              <input ref={file} type="file" multiple accept={PICTURE_FILES} className="sr-only" tabIndex={-1} aria-label="Add pictures" onChange={(e) => void add(e.target.files)} />
              <Button loading={!!adding} onClick={() => file.current?.click()}>
                {!adding && <Upload />}
                {adding ? (adding[1] > 1 ? `Adding ${adding[0]} of ${adding[1]}` : "Adding") : "Upload"}
              </Button>
            </>
          ) : undefined
        }
      />
      <Card
        className={cn(over && "outline-2 outline-dashed outline-primary")}
        onDragOver={(e) => {
          if (!canEdit || !e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
        onDrop={(e) => {
          if (!canEdit || !e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setOver(false);
          void add(e.dataTransfer.files);
        }}
      >
        {pictures.length === 0 ? (
          <EmptyState title="No pictures yet" description={canEdit ? "Drop some here or press Upload. Ones you add while writing a page or a post are kept here too." : "Ones added to a page or a post are kept here."} />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3">
              <div className="relative min-w-48 flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden />
                <Input
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setMany(STEP);
                  }}
                  placeholder="Search pictures"
                  aria-label="Search pictures"
                  className="pl-8"
                />
              </div>
              {unused.length > 0 && (
                <Button
                  size="sm"
                  variant={only ? "subtle" : "ghost"}
                  aria-pressed={only}
                  onClick={() => {
                    setLoose(!only);
                    setMany(STEP);
                  }}
                >
                  Not used ({unused.length})
                </Button>
              )}
              {canEdit && only && clear.length > 0 && (
                <Button
                  size="sm"
                  variant="danger-ghost"
                  className="sm:ml-auto"
                  disabled={pending}
                  onClick={() => confirm(clear.length === 1 ? "Delete this picture for good?" : `Delete these ${clear.length} pictures for good?`) && run(() => deletePicturesAction(clear.map((p) => p.id)), () => setLoose(false))}
                >
                  <Trash2 /> {clear.length === 1 ? "Delete it" : `Delete all ${clear.length}`}
                </Button>
              )}
              {canEdit && only && clear.length < shown.length && <p className="w-full text-[12.5px] text-muted-foreground">Pictures from the last day are left out of deleting them together, in case one is on a page that isn&apos;t saved yet.</p>}
            </div>
            {shown.length === 0 ? (
              <EmptyState title="No picture like that" description="Search for its name, what it shows or the page it's on." />
            ) : (
              <ul className="grid grid-cols-2 gap-x-4 gap-y-5 p-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {shown.slice(0, many).map((p) => (
                  <li key={p.id} className="min-w-0">
                    <button type="button" onClick={() => setOpen(p)} className="group block w-full rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                      <Thumb id={p.id} className="aspect-[4/3] rounded-md border border-border transition-colors group-hover:border-border-strong" />
                      <span className="mt-1.5 block truncate text-[13.5px] font-medium">{p.name || p.alt || "No name"}</span>
                      <span className="block truncate text-[12.5px] text-muted-foreground">{p.uses.length === 0 ? (p.sent ? sentWith(p.sent) : "Not used") : p.uses.length === 1 ? p.uses[0].name : `Used in ${p.uses.length} places`}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {shown.length > many && (
              <div className="border-t border-border p-3 text-center">
                <Button variant="ghost" onClick={() => setMany(many + STEP)}>
                  Show more
                </Button>
              </div>
            )}
          </>
        )}
      </Card>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        {open && <Details key={open.id} p={open} canEdit={canEdit} onClose={() => setOpen(null)} />}
      </Dialog>
    </>
  );
}

function Details({ p, canEdit, onClose }: { p: Row; canEdit: boolean; onClose: () => void }) {
  const { pending, run } = useRun();
  const [name, setName] = useState(p.name);
  const [alt, setAlt] = useState(p.alt);
  return (
    <DialogContent size="xl" title={p.name || "Picture"} description={`Added ${p.added}`}>
      <DialogBody className="gap-6 space-y-5 sm:grid sm:grid-cols-[1.1fr_1fr] sm:space-y-0">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/api/page-image/${p.id}`} alt={p.alt} className="mx-auto max-h-[36dvh] w-auto max-w-full self-start rounded-md bg-surface-2 object-contain sm:max-h-[56dvh]" />
        <div className="min-w-0 space-y-4">
          <fieldset disabled={!canEdit} className="space-y-4">
            <Field label="Name" htmlFor="pic-name" hint="Only your team sees this.">
              <Input id="pic-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Van in the driveway" />
            </Field>
            <Field label="What it shows" htmlFor="pic-alt" hint="Read out to people who can't see it. It's filled in for you the next time you use the picture.">
              <Textarea id="pic-alt" rows={2} value={alt} onChange={(e) => setAlt(e.target.value)} maxLength={200} placeholder="A white service van parked outside a brick house" />
            </Field>
          </fieldset>
          <div className="text-[13.5px]">
            <p className="mb-1 text-[13px] font-medium">Where it&apos;s used</p>
            {p.uses.length === 0 ? (
              <p className="text-muted-foreground">{p.sent ? sentWith(p.sent) : "Nowhere yet."}</p>
            ) : (
              <ul className="space-y-1">
                {p.uses.map((u) => (
                  <li key={`${u.kind}${u.id}`} className="break-words">
                    <Link href={pictureHref(u)} className="font-medium hover:underline">
                      {u.name}
                    </Link>{" "}
                    <span className="text-muted-foreground">{pictureKind(u)}</span>
                  </li>
                ))}
                {p.sent > 0 && <li className="text-muted-foreground">{sentWith(p.sent)}</li>}
              </ul>
            )}
          </div>
        </div>
      </DialogBody>
      {canEdit && (
        <DialogFooter>
          {p.uses.length === 0 ? (
            <Button variant="danger-ghost" className="mr-auto" disabled={pending} onClick={() => confirm(p.sent ? `${sentWith(p.sent)} still show${p.sent === 1 ? "s" : ""} this picture. If you delete it, people who open ${p.sent === 1 ? "it" : "them"} again see an empty space. Delete it for good?` : "Delete this picture for good?") && run(() => deletePicturesAction([p.id]), onClose)}>
              Delete
            </Button>
          ) : (
            <span className="mr-auto text-[12.5px] text-muted-foreground">You can delete it once nothing uses it.</span>
          )}
          <Button loading={pending} disabled={name.trim() === p.name && alt.trim() === p.alt} onClick={() => run(() => savePictureAction({ id: p.id, name, alt }), onClose)}>
            Save
          </Button>
        </DialogFooter>
      )}
    </DialogContent>
  );
}
