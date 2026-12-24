"use client";
import { useState } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { LOOKS, TYPES, type PageStyle } from "@/lib/landing-pages";
import { useRun } from "@/lib/use-run";
import { saveBlogAction } from "./actions";

type Blog = { title: string; slug: string; intro: string; style: PageStyle; next: string; nextTitle: string; nextBody: string; nextButton: string };
type Target = { id: string; name: string; live: boolean };
type Props = { base: string; live: boolean; canEdit: boolean; blog: Blog; pages: (Target & { kind: string })[]; books: Target[] };

/** Its address, and how the public side looks. */
export function YourBlog({ base, live, canEdit, blog, pages, books }: Props) {
  const [open, setOpen] = useState(false);
  const link = `${base}/blog/${blog.slug}`;
  const next = [...pages.map((p) => ({ ...p, value: `page:${p.id}` })), ...books.map((b) => ({ ...b, value: `book:${b.id}` }))].find((x) => x.value === blog.next);
  return (
    <Card>
      <CardHeader title="Your blog" />
      <CardBody className="space-y-3 text-[13.5px]">
        <div>
          <p className="font-medium">{blog.title}</p>
          <p className="break-all text-[12.5px] text-muted-foreground">{link.replace(/^https?:\/\//, "")}</p>
        </div>
        <p className="text-muted-foreground">{next ? `After each post: ${next.name}${next.live ? "." : ". It's switched off, so nothing shows."}` : "Nothing comes after a post yet. Add a form or a booking page, so a reader can turn into a prospect."}</p>
        <div className="flex flex-wrap gap-2">
          {canEdit && (
            <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
              Change
            </Button>
          )}
          {live && (
            <>
              <Button size="sm" variant="ghost" onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success("Link copied"), () => toast.error("Couldn't copy. Select the address instead."))}>
                <Copy /> Copy link
              </Button>
              <a href={link} target="_blank" rel="noreferrer" className={buttonVariants({ size: "sm", variant: "ghost" })}>
                See it
              </a>
            </>
          )}
        </div>
      </CardBody>
      {open && <Settings blog={blog} pages={pages} books={books} base={base} live={live} onClose={() => setOpen(false)} />}
    </Card>
  );
}

function Settings({ blog, pages, books, base, live, onClose }: { blog: Blog; pages: Props["pages"]; books: Target[]; base: string; live: boolean; onClose: () => void }) {
  const { pending, run } = useRun();
  const [v, setV] = useState(blog);
  const set = (p: Partial<Blog>) => setV((x) => ({ ...x, ...p }));
  const forms = pages.filter((p) => p.kind === "form");
  const landing = pages.filter((p) => p.kind !== "form");
  const isForm = forms.some((p) => `page:${p.id}` === v.next);
  const name = (t: Target) => `${t.name}${t.live ? "" : " (off)"}`;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Your blog">
        <DialogBody className="space-y-5">
          <Field label="Name" htmlFor="bl-title" required>
            <Input id="bl-title" value={v.title} onChange={(e) => set({ title: e.target.value })} maxLength={100} />
          </Field>
          <Field label="What it's about" htmlFor="bl-intro" hint="Shown under the name, and on Google.">
            <Textarea id="bl-intro" rows={2} value={v.intro} onChange={(e) => set({ intro: e.target.value })} maxLength={400} />
          </Field>
          <Field label="Address" htmlFor="bl-slug" hint={live ? "Changing it breaks every link you've already shared." : `${base.replace(/^https?:\/\//, "")}/blog/${v.slug || "your-name"}`}>
            <Input id="bl-slug" value={v.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })} maxLength={48} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Background" htmlFor="bl-look">
              <Select id="bl-look" value={v.style.look} onChange={(e) => set({ style: { ...v.style, look: e.target.value as PageStyle["look"] } })}>
                {Object.entries(LOOKS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Headlines" htmlFor="bl-type">
              <Select id="bl-type" value={v.style.type} onChange={(e) => set({ style: { ...v.style, type: e.target.value as PageStyle["type"] } })}>
                {Object.entries(TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Color" htmlFor="bl-color">
              <Input id="bl-color" type="color" className="cursor-pointer p-1" value={v.style.accent} onChange={(e) => set({ style: { ...v.style, accent: e.target.value } })} />
            </Field>
          </div>
          <Field label="What comes after each post" htmlFor="bl-next" hint={isForm ? "The form sits right under the post. Whoever fills it in becomes a prospect, with the post they came from." : undefined}>
            <Select id="bl-next" value={v.next} onChange={(e) => set({ next: e.target.value })}>
              <option value="">Nothing</option>
              {forms.length > 0 && <optgroup label="A form">{forms.map((p) => <option key={p.id} value={`page:${p.id}`}>{name(p)}</option>)}</optgroup>}
              {books.length > 0 && <optgroup label="A button to pick a time">{books.map((b) => <option key={b.id} value={`book:${b.id}`}>{name(b)}</option>)}</optgroup>}
              {landing.length > 0 && <optgroup label="A button to a page">{landing.map((p) => <option key={p.id} value={`page:${p.id}`}>{name(p)}</option>)}</optgroup>}
            </Select>
          </Field>
          {v.next && (
            <>
              <Field label="Heading above it" htmlFor="bl-nt">
                <Input id="bl-nt" value={v.nextTitle} onChange={(e) => set({ nextTitle: e.target.value })} maxLength={120} placeholder="Want us to look at yours?" />
              </Field>
              <Field label="A line under the heading" htmlFor="bl-nb">
                <Textarea id="bl-nb" rows={2} value={v.nextBody} onChange={(e) => set({ nextBody: e.target.value })} maxLength={400} />
              </Field>
              {!isForm && (
                <Field label="Words on the button" htmlFor="bl-nx">
                  <Input id="bl-nx" value={v.nextButton} onChange={(e) => set({ nextButton: e.target.value })} maxLength={40} placeholder={v.next.startsWith("book:") ? "Pick a time" : "Take a look"} />
                </Field>
              )}
            </>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={pending} disabled={!v.title.trim()} onClick={() => run(() => saveBlogAction(v), onClose)}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
