"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Download, ImagePlus, Pencil, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/misc";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { PALETTES, PALETTE_KEYS, PATTERNS, PATTERN_LABEL, STRAND_STYLES, STYLE_LABEL, renderMockup, type MockupDesign, type Palette, type Pattern, type Pt, type Strand, type StrandStyle } from "@/lib/mockup";
import { attachMockupAction, deleteMockupAction, saveMockupAction, setMockupPhotoAction } from "../actions";

export type MockupInitial = {
  id: string;
  label: string;
  photoFileId: string | null;
  design: MockupDesign;
  owner: { kind: "customer" | "lead"; id: string; name: string } | null;
  estimate: { id: string; number: number } | null;
  quotes: { id: string; number: number; title: string | null; status: string }[];
};

const MAX_W = 1600;
const newId = () => Math.random().toString(36).slice(2, 10);
const selectCls = "rounded-md border border-border bg-surface px-2 py-1 text-[13px]";

/** Uploads a picture for this mockup through the regular upload route; returns the file id. */
async function upload(mockupId: string, blob: Blob, name: string) {
  const fd = new FormData();
  fd.set("file", new File([blob], name, { type: blob.type }));
  fd.set("kind", "photo");
  fd.set("entityType", "light_mockup");
  fd.set("entityId", mockupId);
  const r = await fetch("/api/files", { method: "POST", body: fd });
  const j = (await r.json().catch(() => ({}))) as { id?: string; error?: string };
  if (!r.ok || !j.id) throw new Error(j.error ?? "Upload failed");
  return j.id;
}

export function MockupEditor({ initial, canAttach }: { initial: MockupInitial; canAttach: boolean }) {
  const router = useRouter();
  const [label, setLabel] = useState(initial.label);
  const [design, setDesign] = useState<MockupDesign>(initial.design);
  const [photoId, setPhotoId] = useState(initial.photoFileId);
  const [drawing, setDrawing] = useState<Pt[] | null>(null);
  const [brush, setBrush] = useState<{ style: StrandStyle; palette: Palette; pattern: Pattern; custom: string | null; size: number }>({ style: "c9", palette: "warm", pattern: "solid", custom: null, size: 1 });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const img = useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = useState(false);

  const change = (fn: (d: MockupDesign) => MockupDesign) => {
    setDesign(fn);
    setDirty(true);
  };

  // Load the photo (same origin, so the canvas can be saved).
  useEffect(() => {
    if (!photoId) return;
    const i = new Image();
    i.onload = () => {
      img.current = i;
      const c = canvas.current!;
      const scale = Math.min(1, MAX_W / i.naturalWidth);
      c.width = Math.round(i.naturalWidth * scale);
      c.height = Math.round(i.naturalHeight * scale);
      setLoaded(true);
    };
    i.onerror = () => toast.error("Couldn't load the photo");
    i.src = `/api/files/${photoId}`;
  }, [photoId]);

  // Redraw on every change; the strand being drawn shows as a dashed guide.
  useEffect(() => {
    const c = canvas.current;
    if (!loaded || !c || !img.current) return;
    const ctx = c.getContext("2d")!;
    const preview = drawing && drawing.length >= 2 ? [...design.strands, { id: "_", points: drawing, ...brush }] : design.strands;
    renderMockup(ctx as never, img.current, { ...design, strands: preview });
    if (drawing?.length) {
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      drawing.forEach(([x, y], i) => (i ? ctx.lineTo(x * c.width, y * c.height) : ctx.moveTo(x * c.width, y * c.height)));
      ctx.stroke();
      for (const [x, y] of drawing) {
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(x * c.width, y * c.height, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }, [design, drawing, brush, loaded]);

  const point = (e: React.MouseEvent<HTMLCanvasElement>): Pt => {
    const r = e.currentTarget.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  const finish = () => {
    if (drawing && drawing.length >= 2) change((d) => ({ ...d, strands: [...d.strands, { id: newId(), points: drawing, ...brush }] }));
    setDrawing(null);
  };
  const updateStrand = (id: string, patch: Partial<Strand>) => change((d) => ({ ...d, strands: d.strands.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));

  const pickPhoto = async (f: File) => {
    setBusy("photo");
    try {
      const fileId = await upload(initial.id, f, f.name);
      const r = await setMockupPhotoAction(initial.id, fileId);
      if (!r.ok) throw new Error(r.message);
      setLoaded(false);
      setPhotoId(fileId);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(null);
  };

  const save = async () => {
    finish();
    const c = canvas.current;
    if (!c || !loaded) return null;
    setBusy("save");
    try {
      const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/jpeg", 0.9));
      if (!blob) throw new Error("Couldn't make the picture");
      const imageFileId = await upload(initial.id, blob, "lights-mockup.jpg");
      const r = await saveMockupAction({ id: initial.id, label: label.trim() || initial.label, design, imageFileId });
      if (!r.ok) throw new Error(r.message);
      setDirty(false);
      toast.success("Mockup saved");
      setBusy(null);
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(null);
      return null;
    }
  };

  const attach = async (estimateId: string | null) => {
    if (estimateId && dirty && !(await save())) return;
    const r = await attachMockupAction(initial.id, estimateId);
    if (!r.ok) return toast.error(r.message);
    toast.success(estimateId ? "Shown on the quote" : "Taken off the quote");
    router.refresh();
  };

  if (!photoId)
    return (
      <Card>
        <CardBody className="space-y-3 py-10 text-center">
          <p className="text-[14px]">Take or choose a photo of the front of the house. Daytime photos work; the editor turns them to evening.</p>
          <label className={cn("inline-flex cursor-pointer items-center gap-2 rounded-md bg-primary px-4 py-2 text-[14px] font-medium text-primary-foreground", busy && "opacity-60")}>
            <ImagePlus className="size-4" /> {busy ? "Uploading…" : "Choose a photo"}
            <input type="file" accept="image/*" capture="environment" className="sr-only" aria-label="House photo" disabled={!!busy} onChange={(e) => e.target.files?.[0] && pickPhoto(e.target.files[0])} />
          </label>
        </CardBody>
      </Card>
    );

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <select aria-label="Light style" value={brush.style} onChange={(e) => setBrush({ ...brush, style: e.target.value as StrandStyle })} className={selectCls}>
            {STRAND_STYLES.map((s) => (
              <option key={s} value={s}>
                {STYLE_LABEL[s]}
              </option>
            ))}
          </select>
          <select aria-label="Colours" value={brush.custom ? "custom" : brush.palette} onChange={(e) => (e.target.value === "custom" ? setBrush({ ...brush, custom: brush.custom ?? "#ffd9a0" }) : setBrush({ ...brush, palette: e.target.value as Palette, custom: null }))} className={selectCls}>
            {PALETTE_KEYS.map((p) => (
              <option key={p} value={p}>
                {PALETTES[p].label}
              </option>
            ))}
            <option value="custom">Any colour…</option>
          </select>
          {brush.custom && <input type="color" aria-label="Custom colour" value={brush.custom} onChange={(e) => setBrush({ ...brush, custom: e.target.value })} className="h-7 w-9 rounded border border-border" />}
          <select aria-label="Pattern" value={brush.pattern} onChange={(e) => setBrush({ ...brush, pattern: e.target.value as Pattern })} className={selectCls}>
            {PATTERNS.map((p) => (
              <option key={p} value={p}>
                {PATTERN_LABEL[p]}
              </option>
            ))}
          </select>
          {drawing ? (
            <>
              <Button type="button" size="sm" variant="secondary" onClick={() => setDrawing(drawing.length > 1 ? drawing.slice(0, -1) : null)}>
                <Undo2 /> Undo
              </Button>
              <Button type="button" size="sm" onClick={finish} disabled={drawing.length < 2}>
                <Check /> Done
              </Button>
            </>
          ) : (
            <Button type="button" size="sm" onClick={() => setDrawing([])}>
              <Pencil /> Draw lights
            </Button>
          )}
        </div>
        {drawing && <Alert tone="info">Tap along the roofline, corner by corner. Double-tap or press Done to finish the strand.</Alert>}
        <canvas
          ref={canvas}
          aria-label="House photo with lights"
          role="img"
          className={cn("w-full rounded-lg border border-border bg-surface-2", drawing && "cursor-crosshair")}
          onClick={(e) => drawing && setDrawing([...drawing, point(e)])}
          onDoubleClick={finish}
        />
      </div>

      <div className="space-y-4">
        <Card>
          <CardBody className="space-y-3 text-[13.5px]">
            <label className="block">
              <span className="font-medium">Name</span>
              <Input value={label} onChange={(e) => (setLabel(e.target.value), setDirty(true))} className="mt-1" />
            </label>
            {initial.owner && (
              <p>
                For{" "}
                <Link href={`/${initial.owner.kind === "customer" ? "customers" : "leads"}/${initial.owner.id}`} className="font-medium hover:underline">
                  {initial.owner.name}
                </Link>
              </p>
            )}
            {(
              [
                ["night", "Evening", 0, 1],
                ["brightness", "Photo brightness", 0.5, 1.5],
                ["glow", "Light glow", 0, 1],
              ] as const
            ).map(([k, name, min, max]) => (
              <label key={k} className="block">
                <span className="flex justify-between font-medium">
                  {name} <span className="tabular-nums text-muted-foreground">{Math.round(design[k] * 100)}%</span>
                </span>
                <input type="range" min={min} max={max} step={0.05} value={design[k]} onChange={(e) => change((d) => ({ ...d, [k]: Number(e.target.value) }))} className="w-full" aria-label={name} />
              </label>
            ))}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={`Strands (${design.strands.length})`} />
          <CardBody className="space-y-2 text-[13px]">
            {design.strands.length === 0 && <p className="text-muted-foreground">Press Draw lights and tap along the roofline.</p>}
            {design.strands.map((s, i) => (
              <div key={s.id} className="flex flex-wrap items-center gap-1.5 border-b border-border pb-2 last:border-0">
                <span className="w-5 text-muted-foreground">{i + 1}</span>
                <select aria-label={`Strand ${i + 1} style`} value={s.style} onChange={(e) => updateStrand(s.id, { style: e.target.value as StrandStyle })} className={selectCls}>
                  {STRAND_STYLES.map((x) => (
                    <option key={x} value={x}>
                      {STYLE_LABEL[x]}
                    </option>
                  ))}
                </select>
                <select aria-label={`Strand ${i + 1} colours`} value={s.custom ? "custom" : s.palette} onChange={(e) => updateStrand(s.id, e.target.value === "custom" ? { custom: s.custom ?? "#ffd9a0" } : { palette: e.target.value as Palette, custom: null })} className={selectCls}>
                  {PALETTE_KEYS.map((p) => (
                    <option key={p} value={p}>
                      {PALETTES[p].label}
                    </option>
                  ))}
                  <option value="custom">Any colour…</option>
                </select>
                {s.custom && <input type="color" aria-label={`Strand ${i + 1} colour`} value={s.custom} onChange={(e) => updateStrand(s.id, { custom: e.target.value })} className="h-7 w-9 rounded border border-border" />}
                <input type="range" min={0.5} max={2} step={0.1} value={s.size} aria-label={`Strand ${i + 1} bulb size`} onChange={(e) => updateStrand(s.id, { size: Number(e.target.value) })} className="w-20" />
                <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove strand ${i + 1}`} onClick={() => change((d) => ({ ...d, strands: d.strands.filter((x) => x.id !== s.id) }))}>
                  <Trash2 />
                </Button>
              </div>
            ))}
          </CardBody>
        </Card>

        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={save} disabled={!!busy || !loaded}>
            {busy === "save" ? "Saving…" : "Save mockup"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={!loaded}
            onClick={() => {
              const a = document.createElement("a");
              a.href = canvas.current!.toDataURL("image/jpeg", 0.92);
              a.download = `${label || "lights-mockup"}.jpg`;
              a.click();
            }}
          >
            <Download /> Download
          </Button>
          <label className={cn("inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium hover:bg-surface-2")}>
            <ImagePlus className="size-4" /> New photo
            <input type="file" accept="image/*" className="sr-only" aria-label="Replace photo" onChange={(e) => e.target.files?.[0] && pickPhoto(e.target.files[0])} />
          </label>
        </div>

        {canAttach && (
          <Card>
            <CardHeader title="Show on a quote" description="The customer sees the mockup at the top of their online quote." />
            <CardBody className="space-y-2 text-[13.5px]">
              {initial.estimate ? (
                <div className="flex items-center justify-between gap-2">
                  <Link href={`/estimates/${initial.estimate.id}`} className="font-medium hover:underline">
                    Shown on estimate #{initial.estimate.number}
                  </Link>
                  <Button type="button" size="sm" variant="ghost" onClick={() => attach(null)}>
                    Remove
                  </Button>
                </div>
              ) : initial.quotes.length ? (
                initial.quotes.map((q) => (
                  <div key={q.id} className="flex items-center justify-between gap-2">
                    <span>
                      #{q.number} {q.title ?? ""} <span className="text-muted-foreground">({q.status})</span>
                    </span>
                    <Button type="button" size="sm" variant="secondary" onClick={() => attach(q.id)} aria-label={`Show on estimate #${q.number}`}>
                      Show on it
                    </Button>
                  </div>
                ))
              ) : (
                <p className="text-muted-foreground">{initial.owner ? "No quotes for them yet. Make one from a measurement or Estimates, then come back." : "Pick a customer when you start a mockup to show it on their quote."}</p>
              )}
            </CardBody>
          </Card>
        )}
        <Button
          type="button"
          variant="ghost"
          className="text-danger"
          onClick={async () => {
            if (!confirm("Delete this mockup?")) return;
            const r = await deleteMockupAction(initial.id);
            if (!r.ok) return toast.error(r.message);
            router.push("/lighting");
          }}
        >
          <Trash2 /> Delete mockup
        </Button>
      </div>
    </div>
  );
}
