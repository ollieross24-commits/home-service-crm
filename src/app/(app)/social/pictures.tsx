"use client";
import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ImagePlus, Images, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { pairPhotos } from "@/lib/before-after";
import { MAX_PICTURES } from "@/lib/social";
import { beforeAfter, pictureSrc, toJpeg, uploadPicture } from "@/lib/social-picture";
import { cn } from "@/lib/utils";
import { jobPhotosAction } from "./actions";

type Job = { jobId: string; number: number; title: string | null; photos: { id: string; kind: string; createdAt: string }[] };
const KIND: Record<string, string> = { photo_before: "Before", photo_after: "After" };

/** The pictures on a post, in order. Uploads and job photos are copied, so the job keeps its own. */
export function Pictures({ value, onChange, jobs }: { value: string[]; onChange: (f: (v: string[]) => string[]) => void; jobs: boolean }) {
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState<Job[] | null>(null);
  const full = value.length >= MAX_PICTURES;

  const add = async (make: (() => Promise<Blob>)[]) => {
    setBusy(true);
    try {
      for (const m of make.slice(0, MAX_PICTURES - value.length)) {
        const id = await uploadPicture(
          await m().catch(() => {
            throw new Error("We couldn't read that picture. Try a JPG or PNG.");
          }),
        );
        onChange((v) => [...v, id]);
      }
      if (make.length > MAX_PICTURES - value.length) toast.error(`A post takes up to ${MAX_PICTURES} pictures.`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
    }
  };
  const move = (i: number, by: number) =>
    onChange((v) => {
      const n = [...v];
      [n[i], n[i + by]] = [n[i + by], n[i]];
      return n;
    });
  const openJobs = async () => {
    setBusy(true);
    const r = await jobPhotosAction();
    setBusy(false);
    if (r.ok) setPicking(r.data as Job[]);
    else toast.error(r.message ?? "Couldn't open your job photos.");
  };

  return (
    <div>
      {value.length > 0 && (
        <ul className="mb-3 flex flex-wrap gap-3">
          {value.map((id, i) => (
            <li key={id} className="w-28">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={pictureSrc(id)} alt={`Picture ${i + 1}`} className="aspect-square w-full rounded-md border border-border object-cover" />
              <div className="mt-1 flex justify-between">
                <Button type="button" variant="ghost" size="icon-sm" disabled={i === 0} aria-label={`Move picture ${i + 1} earlier`} onClick={() => move(i, -1)}>
                  <ArrowLeft />
                </Button>
                <Button type="button" variant="ghost" size="icon-sm" disabled={i === value.length - 1} aria-label={`Move picture ${i + 1} later`} onClick={() => move(i, 1)}>
                  <ArrowRight />
                </Button>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Take off picture ${i + 1}`} onClick={() => onChange((v) => v.filter((x) => x !== id))}>
                  <X />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <input ref={file} type="file" accept="image/*" multiple className="sr-only" aria-label="Picture files" onChange={(e) => void add([...(e.target.files ?? [])].map((f) => () => toJpeg(f)))} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" loading={busy} disabled={full} onClick={() => file.current?.click()}>
          <ImagePlus /> Upload
        </Button>
        {jobs && (
          <Button type="button" variant="secondary" disabled={busy || full} onClick={() => void openJobs()}>
            <Images /> From a job
          </Button>
        )}
      </div>
      {picking && (
        <JobPicker
          jobs={picking}
          room={MAX_PICTURES - value.length}
          onClose={() => setPicking(null)}
          onPick={(make) => {
            setPicking(null);
            void add(make);
          }}
        />
      )}
    </div>
  );
}

function JobPicker({ jobs, room, onClose, onPick }: { jobs: Job[]; room: number; onClose: () => void; onPick: (make: (() => Promise<Blob>)[]) => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg" title="Pick from your job photos" description="These are customers' homes. Check that they're happy for you to share them, and that no house number shows.">
        <DialogBody>
          {jobs.length === 0 && <p className="py-6 text-[13.5px] text-muted-foreground">No job photos yet. Photos your crew takes on a job show up here.</p>}
          <ul className="space-y-6">
            {jobs.map((j) => {
              const pairs = pairPhotos(j.photos);
              return (
                <li key={j.jobId}>
                  <div className="mb-2 flex min-h-8 flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[13.5px] font-medium">{j.title ? `${j.title} (job ${j.number})` : `Job ${j.number}`}</h3>
                    {pairs.length > 0 && (
                      <Button size="sm" variant="secondary" onClick={() => onPick(pairs.slice(0, room).map((p) => () => beforeAfter(pictureSrc(p.before), pictureSrc(p.after))))}>
                        {pairs.length === 1 ? "Use before and after as one picture" : `Use ${pairs.length} before and afters`}
                      </Button>
                    )}
                  </div>
                  <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                    {j.photos.map((p) => {
                      const on = picked.includes(p.id);
                      return (
                        <li key={p.id}>
                          <button type="button" aria-pressed={on} aria-label={`${KIND[p.kind] ?? "Photo"} from job ${j.number}`} disabled={!on && picked.length >= room} onClick={() => setPicked((x) => (on ? x.filter((i) => i !== p.id) : [...x, p.id]))} className={cn("relative block w-full overflow-hidden rounded-md outline-offset-2 disabled:opacity-40", on && "outline-2 outline-primary")}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={pictureSrc(p.id)} alt="" loading="lazy" className="aspect-square w-full object-cover" />
                            {KIND[p.kind] && <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white">{KIND[p.kind]}</span>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              );
            })}
          </ul>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!picked.length} onClick={() => onPick(picked.map((id) => () => toJpeg(pictureSrc(id))))}>
            {picked.length ? `Add ${picked.length}` : "Add"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
