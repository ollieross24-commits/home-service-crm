"use client";
import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, MoreHorizontal, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { BLOCK_INFO, BLOCK_TYPES, newBlock, type Block, type BlockType } from "@/lib/landing-pages";
import { newId } from "@/lib/outbound-workflows";
import { toSmallImage } from "@/lib/small-image";
import { isoToLocalInput, localInputToIso } from "@/lib/tz-input";
import { cn } from "@/lib/utils";
import { addPageImageAction } from "../actions";

type Named = { id: string; name: string };

/** The page as a list of sections. Tap one to change its words. */
export function BlockList({ blocks, onChange, bookings, products, tz, readOnly }: { tz: string; blocks: Block[]; onChange: (b: Block[]) => void; bookings: Named[]; products: Named[]; readOnly: boolean }) {
  const [open, setOpen] = useState<string | null>(blocks.length === 1 ? blocks[0].id : null);
  const move = (i: number, by: number) => {
    const n = [...blocks];
    [n[i], n[i + by]] = [n[i + by], n[i]];
    onChange(n);
  };
  const add = (type: BlockType) => {
    const b = newBlock(type, newId());
    onChange([...blocks, b]);
    setOpen(b.id);
  };
  // One opening, one form and one calendar are enough for a page.
  const once = (t: BlockType) => (t === "hero" || t === "booking" || t === "form") && (blocks.some((b) => b.type === t) || (t === "form" && blocks.some((b) => b.type === "hero" && b.side === "form")));
  return (
    <div className="space-y-2">
      <ol className="space-y-2">
        {blocks.map((b, i) => (
          <li key={b.id} className={cn("rounded-md border", open === b.id ? "border-border-strong" : "border-border")}>
            <div className="flex items-center gap-1 pr-1.5">
              <button type="button" aria-expanded={open === b.id} onClick={() => setOpen(open === b.id ? null : b.id)} className="min-w-0 flex-1 rounded-md px-3 py-2.5 text-left hover:bg-surface-2/60">
                <span className="block text-[13.5px] font-medium">{BLOCK_INFO[b.type]}</span>
                {open !== b.id && <span className="block truncate text-[12.5px] text-muted-foreground">{gist(b) || "Empty"}</span>}
              </button>
              {!readOnly && (
                <Dropdown>
                  <DropdownTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`Change section ${i + 1}, ${BLOCK_INFO[b.type]}`}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownTrigger>
                  <DropdownContent>
                    <DropdownItem disabled={i === 0} onSelect={() => move(i, -1)}>
                      <ArrowUp /> Move up
                    </DropdownItem>
                    <DropdownItem disabled={i === blocks.length - 1} onSelect={() => move(i, 1)}>
                      <ArrowDown /> Move down
                    </DropdownItem>
                    <DropdownItem onSelect={() => onChange(blocks.filter((x) => x.id !== b.id))}>
                      <Trash2 /> Delete
                    </DropdownItem>
                  </DropdownContent>
                </Dropdown>
              )}
            </div>
            {open === b.id && (
              <div className="space-y-3 border-t border-border px-3 py-3">
                <BlockFields tz={tz} b={b} set={(x) => onChange(blocks.map((y) => (y.id === b.id ? x : y)))} bookings={bookings} products={products} />
              </div>
            )}
          </li>
        ))}
      </ol>
      {!readOnly && blocks.length < 30 && (
        <Dropdown>
          <DropdownTrigger asChild>
            <Button type="button" size="sm" variant="secondary">
              <Plus /> Add a section
            </Button>
          </DropdownTrigger>
          <DropdownContent align="start">
            {BLOCK_TYPES.map((t) => (
              <DropdownItem key={t} disabled={once(t)} onSelect={() => add(t)}>
                {BLOCK_INFO[t]}
              </DropdownItem>
            ))}
          </DropdownContent>
        </Dropdown>
      )}
    </div>
  );
}

const gist = (b: Block): string => ("heading" in b && b.heading) || (b.type === "quote" ? b.body : b.type === "image" ? b.caption || b.alt : b.type === "video" ? b.url : b.type === "button" ? b.label : b.type === "text" ? b.body : "");

/** Keeps what's typed as it is: halfway through a year it's still "0002", which isn't a moment yet. */
function Moment({ id, value, tz, onChange }: { id: string; value: string; tz: string; onChange: (iso: string) => void }) {
  const [text, setText] = useState(() => isoToLocalInput(value, tz));
  return (
    <Input
      id={id}
      type="datetime-local"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(/^20\d\d-/.test(e.target.value) ? (localInputToIso(e.target.value, tz) ?? "") : "");
      }}
    />
  );
}

function BlockFields({ b, set, bookings, products, tz }: { tz: string; b: Block; set: (b: Block) => void; bookings: Named[]; products: Named[] }) {
  const id = `bk-${b.id}`;
  const input = (k: string, label: string, o: { max?: number; rows?: number; hint?: string; placeholder?: string } = {}) => {
    const value = String((b as unknown as Record<string, unknown>)[k] ?? "");
    const change = (v: string) => set({ ...b, [k]: v } as Block);
    return (
      <Field key={k} label={label} htmlFor={`${id}-${k}`} hint={o.hint}>
        {o.rows ? <Textarea id={`${id}-${k}`} rows={o.rows} value={value} onChange={(e) => change(e.target.value)} maxLength={o.max ?? 500} /> : <Input id={`${id}-${k}`} value={value} onChange={(e) => change(e.target.value)} maxLength={o.max ?? 160} placeholder={o.placeholder} />}
      </Field>
    );
  };
  switch (b.type) {
    case "hero":
      return (
        <>
          {input("heading", "Headline", { rows: 2, max: 160 })}
          {input("sub", "Under it", { rows: 3 })}
          <Field label="Beside it" htmlFor={`${id}-side`}>
            <Select id={`${id}-side`} value={b.side} onChange={(e) => set({ ...b, side: e.target.value as "form" })}>
              <option value="form">The form</option>
              <option value="image">A picture</option>
              <option value="none">Nothing</option>
            </Select>
          </Field>
          {b.side === "image" && <Picture value={b.image} onChange={(image) => set({ ...b, image })} />}
          {b.side === "image" && input("alt", "What the picture shows", { max: 200, hint: "Read out to people who can't see it." })}
          {b.side !== "form" && input("button", "Button", { max: 40, hint: "Jumps to the form or your free times. Leave empty for no button." })}
        </>
      );
    case "text":
      return (
        <>
          {input("heading", "Heading")}
          {input("body", "Text", { rows: 6, max: 5000 })}
        </>
      );
    case "points":
    case "steps":
    case "faq":
      return (
        <>
          {input("heading", "Heading")}
          {b.items.map((it, i) => (
            <div key={i} className="space-y-2 rounded-md bg-surface-2/60 p-2.5">
              <div className="flex gap-1.5">
                <Input aria-label={b.type === "faq" ? `Question ${i + 1}` : `Line ${i + 1}`} placeholder={b.type === "faq" ? "Question" : "Title"} value={it.title} maxLength={160} onChange={(e) => set({ ...b, items: b.items.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} />
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${b.type === "faq" ? "question" : "line"} ${i + 1}`} onClick={() => set({ ...b, items: b.items.filter((_, j) => j !== i) })}>
                  <X />
                </Button>
              </div>
              <Textarea aria-label={b.type === "faq" ? `Answer ${i + 1}` : `More on line ${i + 1}`} placeholder={b.type === "faq" ? "Answer" : "A sentence about it"} rows={2} value={it.body} maxLength={600} onChange={(e) => set({ ...b, items: b.items.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)) })} />
            </div>
          ))}
          {b.items.length < 12 && (
            <Button type="button" size="sm" variant="ghost" className="-ml-2" onClick={() => set({ ...b, items: [...b.items, { title: "", body: "" }] })}>
              <Plus /> Add another
            </Button>
          )}
        </>
      );
    case "quote":
      return (
        <>
          {input("body", "What they said", { rows: 3, max: 800, hint: "Only use a real customer's own words, with their okay." })}
          {input("name", "Who said it", { max: 100 })}
          {input("role", "Their business or town", { max: 120 })}
        </>
      );
    case "image":
      return (
        <>
          <Picture value={b.image} onChange={(image) => set({ ...b, image })} />
          {input("alt", "What the picture shows", { max: 200, hint: "Read out to people who can't see it." })}
          {input("caption", "Caption", { max: 200 })}
        </>
      );
    case "video":
      return (
        <>
          {input("url", "YouTube or Vimeo link", { max: 300, placeholder: "https://youtu.be/…" })}
          {input("title", "What it's about")}
        </>
      );
    case "form":
      return (
        <>
          {input("heading", "Heading")}
          {input("body", "Under it", { rows: 2 })}
          <p className="text-[12.5px] text-muted-foreground">Change the questions in the Form tab.</p>
        </>
      );
    case "booking":
      return (
        <>
          {input("heading", "Heading")}
          <Field label="Booking page" htmlFor={`${id}-booking`} hint={bookings.length ? undefined : "Make one under Meetings first."}>
            <Select id={`${id}-booking`} value={b.bookingId} onChange={(e) => set({ ...b, bookingId: e.target.value })}>
              <option value="">Choose</option>
              {bookings.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
          </Field>
        </>
      );
    case "buy":
      return (
        <>
          <Field label="Product" htmlFor={`${id}-product`} hint={products.length ? "People order and pay right here." : "Add one under Shop first."}>
            <Select id={`${id}-product`} value={b.productId} onChange={(e) => set({ ...b, productId: e.target.value })}>
              <option value="">Choose</option>
              {products.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
          </Field>
          {input("heading", "Heading", { hint: "Leave it empty to use the product's name." })}
          {input("body", "Under it", { rows: 3 })}
        </>
      );
    case "countdown":
      return (
        <>
          {input("heading", "Heading", { max: 160, placeholder: "No setup fee until the end of March" })}
          <Field label="Ends" htmlFor={`${id}-until`} hint="Use a real deadline. It's the same for everybody and doesn't start over.">
            <Moment id={`${id}-until`} value={b.until} tz={tz} onChange={(until) => set({ ...b, until })} />
          </Field>
          {input("done", "Once it's over", { rows: 2, max: 300, hint: "Leave it empty to hide the section then." })}
        </>
      );
    case "button":
      return (
        <>
          {input("label", "Words on it", { max: 40 })}
          {input("url", "Goes to", { max: 500, placeholder: "https://" })}
        </>
      );
  }
}

export function Picture({ value, onChange, label = "Picture" }: { value: string; onChange: (id: string) => void; label?: string }) {
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const take = async (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) return void toast.error("Choose a PNG, JPG or WebP picture.");
    setBusy(true);
    try {
      const r = await addPageImageAction(await toSmallImage(f, 1600));
      if (r.ok) onChange((r.data as { id: string }).id);
      else toast.error(r.message ?? "Couldn't save the picture.");
    } catch {
      toast.error("We couldn't read that picture. Try a PNG or JPG.");
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
    }
  };
  return (
    <div>
      <p className="mb-1.5 text-[13px] font-medium">{label}</p>
      <div className="flex items-center gap-3">
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/page-image/${value}`} alt="" className="h-16 w-24 rounded-md border border-border object-cover" />
        ) : (
          <span className="grid h-16 w-24 place-items-center rounded-md border border-dashed border-border-strong text-muted-foreground">
            <ImagePlus className="size-5" aria-hidden />
          </span>
        )}
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Picture file" onChange={(e) => void take(e.target.files?.[0])} />
        <Button type="button" size="sm" variant="secondary" loading={busy} onClick={() => file.current?.click()}>
          {value ? "Replace" : "Upload"}
        </Button>
        {value && (
          <Button type="button" size="sm" variant="ghost" onClick={() => onChange("")}>
            Remove
          </Button>
        )}
      </div>
    </div>
  );
}
