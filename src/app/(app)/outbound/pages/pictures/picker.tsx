"use client";
import { useEffect, useRef, useState } from "react";
import { Search, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { EmptyState, Skeleton } from "@/components/ui/misc";
import { findPictures, type LibraryPicture } from "@/lib/pictures";
import { listPicturesAction } from "../actions";
import { Thumb } from "./thumb";
import { PICTURE_FILES, keepPicture } from "./upload";

const STEP = 30;
type Picked = { id: string; alt: string; /** It has a copy for emails already. */ mail?: boolean };

/** Everything in the library, to use one of them again. `after` runs once the dialog is gone, in place of moving the focus back. */
export function PicturePicker({ open, onClose, onPick, after }: { open: boolean; onClose: () => void; onPick: (p: Picked) => void; after?: () => void }) {
  const picked = useRef(false);
  const pick = (p: Picked) => {
    picked.current = true;
    onPick(p);
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      {open && (
        <DialogContent
          size="lg"
          title="Choose a picture"
          onCloseAutoFocus={(e) => {
            if (!picked.current || !after) return;
            picked.current = false;
            e.preventDefault();
            after();
          }}
        >
          <DialogBody>
            <Choose onPick={pick} />
          </DialogBody>
        </DialogContent>
      )}
    </Dialog>
  );
}

function Choose({ onPick }: { onPick: (p: Picked) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [all, setAll] = useState<LibraryPicture[] | null>(null);
  const [problem, setProblem] = useState("");
  const [q, setQ] = useState("");
  const [many, setMany] = useState(STEP);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let here = true;
    void listPicturesAction().then(
      (r) => here && (r.ok ? setAll(r.data as LibraryPicture[]) : setProblem(r.message ?? "Couldn't load your pictures. Close this and try again.")),
      () => here && setProblem("Couldn't load your pictures. Check your connection and try again."),
    );
    return () => {
      here = false;
    };
  }, []);
  const upload = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    const r = await keepPicture(f);
    setBusy(false);
    if (file.current) file.current.value = "";
    if ("problem" in r) toast.error(r.problem);
    else onPick(r);
  };
  const found = findPictures(all ?? [], q);
  return (
    <>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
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
        <input ref={file} type="file" accept={PICTURE_FILES} className="sr-only" tabIndex={-1} aria-label="New picture" onChange={(e) => void upload(e.target.files?.[0])} />
        <Button type="button" variant="secondary" loading={busy} onClick={() => file.current?.click()}>
          <Upload /> Upload
        </Button>
      </div>
      {problem ? (
        <p role="alert" className="py-8 text-center text-[13.5px] text-muted-foreground">
          {problem}
        </p>
      ) : !all ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" role="status" aria-label="Loading your pictures">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="aspect-[4/3] rounded-md" />
          ))}
        </div>
      ) : found.length === 0 ? (
        <EmptyState title={all.length ? "No picture like that" : "No pictures yet"} description={all.length ? "Search for its name, what it shows or the page it's on." : "Upload the first one. After that it's here for every page, post, course, product and email."} />
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {found.slice(0, many).map((p) => (
              <li key={p.id} className="min-w-0">
                <button type="button" onClick={() => onPick({ id: p.id, alt: p.alt, mail: p.mail })} className="group block w-full rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  <Thumb id={p.id} className="aspect-[4/3] rounded-md border border-border transition-colors group-hover:border-primary" />
                  <span className="mt-1 block truncate text-[12.5px]">{p.name || p.alt || "No name"}</span>
                </button>
              </li>
            ))}
          </ul>
          {found.length > many && (
            <Button type="button" variant="ghost" className="w-full" onClick={() => setMany(many + STEP)}>
              Show more
            </Button>
          )}
        </>
      )}
    </>
  );
}
