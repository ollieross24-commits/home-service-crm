"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppWindow, Copy, ExternalLink, MoreHorizontal, QrCode, Trash2 } from "lucide-react";
import { QrDialog } from "@/components/crm/qr-dialog";
import { toast } from "sonner";
import { PageView, type ViewData } from "@/components/landing/page-view";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { PopupCode } from "@/components/crm/popup-code";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Alert, PageHeader } from "@/components/ui/misc";
import { Switch, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/switch";
import { formatInTz } from "@/lib/dates";
import { LOOKS, TYPES, fillBlocks, pageProblem, pointsRange, resultsOf, showsForm, stepsOf, type Block, type PageForm, type PageStyle } from "@/lib/landing-pages";
import { fillSaved } from "@/lib/saved-details";
import { useRun } from "@/lib/use-run";
import { cn } from "@/lib/utils";
import { copyPageAction, deletePageAction, savePageAction, setPageLiveAction } from "../actions";
import { SavedCodes } from "../../saved-codes";
import { BlockList } from "./blocks";
import { FormEditor } from "./form-editor";
import { SplitTest, type PastTest, type Test } from "./split-test";

type Named = { id: string; name: string };
type Draft = { kind: "page" | "form"; name: string; slug: string; blocks: Block[]; form: PageForm; style: PageStyle; listed: boolean; description: string; pixelId: string; tag: string; listId: string; ownerId: string };
type Person = { id: string; prospectId: string | null; company: string | null; name: string | null; answers: { label: string; answer: string; files?: { id: string; name: string; gone: boolean }[] }[]; points: number | null; result: string | null; from: { source?: string; medium?: string; campaign?: string }; isNew: boolean; createdAt: string };

export function Editor({ id, live, savedSlug, start, base, at, tz, canEdit, org, lists, owners, tags, fields, bookings, products, sells, pages, stats, people, test, past, versionOf, saved: details }: { saved: { key: string; name: string; value: string }[]; id: string | null; live: boolean; savedSlug: string | null; start: Draft; base: string; /** What comes before a page's own part of the address. */ at: string; tz: string; canEdit: boolean; org: ViewData["org"]; lists: Named[]; owners: Named[]; tags: string[]; fields: { key: string; label: string; type: string }[]; bookings: Named[]; products: Named[]; sells: ViewData["sells"]; pages: Named[]; stats: { views: number; sentIn: number }; people: Person[]; test: Test | null; past: PastTest[]; versionOf: (Named & { running: boolean }) | null }) {
  const router = useRouter();
  const { pending, run } = useRun();
  const [v, setV] = useState(start);
  const [saved, setSaved] = useState(id ? JSON.stringify(start) : "");
  const [phone, setPhone] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [qr, setQr] = useState(false);
  const [popup, setPopup] = useState(false);
  const set = (p: Partial<Draft>) => setV((x) => ({ ...x, ...p }));
  const dirty = JSON.stringify(v) !== saved;
  const words = Object.fromEntries(details.map((d) => [d.key, d.value]));
  const problem = pageProblem(v, Object.keys(words));
  const isForm = v.kind === "form";
  // A look at one of the quiz results, with the points it starts at.
  const [looking, setLooking] = useState("");
  const results = isForm || showsForm(v.blocks) ? resultsOf(v.form) : [];
  const look = results.find((r) => r.id === looking);
  const most = pointsRange(v.form.fields)[1];
  const shown = look
    ? {
        title: fillSaved(look.title, words) || "No title yet",
        body: fillSaved(look.body, words),
        points: v.form.showPoints && most > 0 ? { got: Math.max(0, look === results[0] ? Math.floor(Math.max(0, (results[1]?.from ?? 0) - 1) / 2) : look.from), most } : null,
        button: look.to && look.button ? { label: fillSaved(look.button, words), go: "#" } : null,
      }
    : null;
  // A form sits inside another website, and only Squall's own address may be shown that way.
  const link = savedSlug ? (isForm ? `${base}/l/${savedSlug}` : `${at}${savedSlug}`) : null;
  const copy = (text: string, what: string) => void navigator.clipboard.writeText(text).then(() => toast.success(`${what} copied`), () => toast.error("Couldn't copy. Select the address instead."));
  // As tall as the longest step, so nothing scrolls inside the frame.
  const steps = stepsOf(v.form.fields).map((s) => s.reduce((n, f) => n + (f.kind === "long" ? 150 : f.kind === "checks" || f.kind === "choice" ? 60 + f.options.length * 36 : 92), 0));
  const tall = 220 + (steps.length > 1 ? 50 : 0) + Math.max(0, ...steps);
  const code = `<iframe src="${link}" title="${v.name.replace(/["<>&]/g, "")}" style="width:100%;height:${tall}px;border:0"></iframe>`;

  const save = (then?: (id: string) => void) =>
    run(
      () => savePageAction({ id: id ?? undefined, ...v }),
      (r) => {
        const d = r.data as { id: string; slug: string };
        const now = { ...v, slug: d.slug };
        setV(now);
        setSaved(JSON.stringify(now));
        if (then) then(d.id);
        else if (!id) router.replace(`/outbound/pages/${d.id}`);
      },
    );
  const turn = (to: boolean) => {
    const go = (pid: string) => run(() => setPageLiveAction(pid, to), () => { if (!id) router.replace(`/outbound/pages/${pid}`); });
    if (to && (dirty || !id)) save(go);
    else go(id!);
  };

  const answers = (
    <div className="space-y-4">
      <p className="text-[13.5px] text-muted-foreground">
        {stats.views} {stats.views === 1 ? "visit" : "visits"}, {stats.sentIn} filled in.{" "}
        <Link href={`/outbound/pages/${id}/numbers`} className="font-medium text-foreground underline underline-offset-4">
          See where they came from
        </Link>
      </p>
      {people.length > 0 && (
        <ul className="divide-y divide-border border-y border-border">
          {people.map((p) => (
            <li key={p.id} className="py-3 text-[13.5px]">
              <div className="flex items-baseline justify-between gap-3">
                {p.prospectId ? (
                  <Link href={`/outbound/prospects/${p.prospectId}`} className="font-medium hover:underline">
                    {p.name ?? p.company}
                  </Link>
                ) : (
                  <span className="font-medium">Deleted</span>
                )}
                <span className="shrink-0 text-[12.5px] tabular-nums text-muted-foreground">{formatInTz(p.createdAt, tz, "MMM d, h:mm a")}</span>
              </div>
              <p className="text-[12.5px] text-muted-foreground">{[p.isNew ? "New prospect" : "Already a prospect", [p.from.source, p.from.campaign].filter(Boolean).join(", ")].filter(Boolean).join(". From ")}{p.points === null ? "" : `. ${p.points} ${Math.abs(p.points) === 1 ? "point" : "points"}`}</p>
              <dl className="mt-1.5 space-y-0.5 text-[13px]">
                {[...(p.result ? [{ label: "Result", answer: p.result, files: undefined }] : []), ...p.answers].map((a, i) => (
                  <div key={i} className="flex gap-2">
                    <dt className="w-32 shrink-0 truncate text-muted-foreground">{a.label}</dt>
                    <dd className="min-w-0 whitespace-pre-wrap break-words">
                      {a.files
                        ? a.files.map((f) => f.gone ? <span key={f.id} className="block text-muted-foreground">{f.name}, deleted</span> : (
                            <a key={f.id} href={`/api/files/${f.id}`} target="_blank" rel="noreferrer" className="block underline underline-offset-4">
                              {f.name}
                            </a>
                          ))
                        : a.answer}
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <>
      <PageHeader
        title={v.name || (isForm ? "New form" : "New page")}
        description={
          live && link ? (
            <a href={link} target="_blank" rel="noreferrer" className="break-all underline underline-offset-4 hover:text-foreground">
              {link.replace(/^https?:\/\//, "")}
            </a>
          ) : undefined
        }
        actions={
          canEdit ? (
            <>
              {!versionOf && (
                <label className="mr-2 flex items-center gap-2 text-[13.5px]">
                  <Switch checked={live} disabled={pending} onCheckedChange={turn} aria-label="Live" /> {live ? "Live" : "Not live"}
                </label>
              )}
              {live && link && (
                <Button variant="secondary" onClick={() => (isForm ? copy(code, "Code for your site") : copy(link, "Link"))}>
                  <Copy /> {isForm ? "Copy code" : "Copy link"}
                </Button>
              )}
              <Button onClick={() => save()} loading={pending} disabled={!dirty || !v.name.trim()}>
                {dirty ? "Save" : "Saved"}
              </Button>
              {id && (
                <Dropdown>
                  <DropdownTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="More">
                      <MoreHorizontal />
                    </Button>
                  </DropdownTrigger>
                  <DropdownContent>
                    {live && !isForm && (
                      <DropdownItem onSelect={() => copy(code.replace(/height:\d+px/, "height:900px"), "Code for your site")}>
                        <ExternalLink /> Copy code for a site
                      </DropdownItem>
                    )}
                    {live && savedSlug && isForm && (
                      <DropdownItem onSelect={() => setPopup(true)}>
                        <AppWindow /> Pop-up for a site
                      </DropdownItem>
                    )}
                    {live && link && (
                      <DropdownItem onSelect={() => setQr(true)}>
                        <QrCode /> QR code
                      </DropdownItem>
                    )}
                    <DropdownItem onSelect={() => run(() => copyPageAction(id), (r) => router.push(`/outbound/pages/${(r.data as { id: string }).id}`))}>
                      <Copy /> Make a copy
                    </DropdownItem>
                    <DropdownItem onSelect={() => setDeleting(true)}>
                      <Trash2 /> Delete
                    </DropdownItem>
                  </DropdownContent>
                </Dropdown>
              )}
            </>
          ) : (
            <Badge tone={live ? "success" : "neutral"}>{live ? "Live" : "Not live"}</Badge>
          )
        }
      />
      {versionOf && (
        <Alert tone="info" className="mb-4">
          This is version B of{" "}
          <Link href={`/outbound/pages/${versionOf.id}`} className="font-medium underline underline-offset-4">
            {versionOf.name}
          </Link>
          {versionOf.running ? ". Half the visitors see it now, so changing it mixes up the numbers." : ". Change its sections, form and look here, then start the test on that page. Everything else, like the address, tag and owner, comes from there."}
        </Alert>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <Card>
          <Tabs defaultValue={people.length ? "answers" : isForm ? "form" : "content"}>
            <TabsList className="px-3 pt-1">
              {!isForm && <TabsTrigger value="content">Sections</TabsTrigger>}
              <TabsTrigger value="form">Form</TabsTrigger>
              <TabsTrigger value="look">Look</TabsTrigger>
              {!versionOf && <TabsTrigger value="settings">Settings</TabsTrigger>}
              {id && !versionOf && <TabsTrigger value="answers">Answers</TabsTrigger>}
              {id && !versionOf && !isForm && <TabsTrigger value="test">Test</TabsTrigger>}
            </TabsList>
            <CardBody>
              {canEdit && !live && problem && <Alert tone="warning" title="Before it goes live" className="mb-4">{problem}.</Alert>}
              <fieldset disabled={!canEdit} className="min-w-0">
                {!isForm && (
                  <TabsContent value="content">
                    <BlockList blocks={v.blocks} onChange={(blocks) => set({ blocks })} bookings={bookings} products={products} tz={tz} readOnly={!canEdit} />
                    {canEdit && <SavedCodes saved={details} className="mt-5" />}
                  </TabsContent>
                )}
                <TabsContent value="form">
                  {!isForm && !showsForm(v.blocks) && <p className="mb-4 text-[13.5px] text-muted-foreground">This page doesn&apos;t show a form. Add a Form section, or put it beside the opening.</p>}
                  <FormEditor form={v.form} onChange={(form) => set({ form })} fields={fields} bookings={bookings} pages={pages} readOnly={!canEdit} />
                  {canEdit && isForm && <SavedCodes saved={details} className="mt-5" />}
                </TabsContent>
                <TabsContent value="look" className="space-y-5">
                  <Choices label="Background" name="look" options={isForm ? { light: LOOKS.light, dark: LOOKS.dark } : LOOKS} value={v.style.look} onChange={(look) => set({ style: { ...v.style, look } })} />
                  {!isForm && <Choices label="Headlines" name="type" options={TYPES} value={v.style.type} onChange={(type) => set({ style: { ...v.style, type } })} />}
                  <Field label="Your color" htmlFor="pg-accent" hint="Used for buttons and numbers. It's darkened where it would be hard to read.">
                    <div className="flex items-center gap-2">
                      <input type="color" aria-label="Pick your color" value={v.style.accent} onChange={(e) => set({ style: { ...v.style, accent: e.target.value } })} className="h-9 w-12 cursor-pointer rounded-md border border-border-strong bg-surface p-1" />
                      <Input id="pg-accent" className="w-28" value={v.style.accent} onChange={(e) => /^#[0-9a-f]{0,6}$/i.test(e.target.value) && e.target.value.length === 7 && set({ style: { ...v.style, accent: e.target.value.toLowerCase() } })} />
                    </div>
                  </Field>
                </TabsContent>
                <TabsContent value="settings" className="space-y-4">
                  <Field label="Name" htmlFor="pg-name" hint={isForm ? "Only your team sees this." : "Your team sees this, and it's the source on new prospects."}>
                    <Input id="pg-name" value={v.name} onChange={(e) => set({ name: e.target.value })} maxLength={100} />
                  </Field>
                  {!isForm && (
                    <Field label="Address" htmlFor="pg-slug" hint={live ? "Changing it breaks links you've already shared." : `${(isForm ? `${base}/l/` : at).replace(/^https?:\/\//, "")}${v.slug || "your-page"}`}>
                      <Input id="pg-slug" value={v.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })} maxLength={60} placeholder="free-website-review" />
                    </Field>
                  )}
                  <Field label="Tag new answers" htmlFor="pg-tag">
                    <Input id="pg-tag" list="pg-tags" value={v.tag} onChange={(e) => set({ tag: e.target.value })} maxLength={40} />
                  </Field>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Pick id="pg-list" label="Add to call list" none="No list" rows={lists} value={v.listId} onChange={(listId) => set({ listId })} />
                    <Pick id="pg-owner" label="New ones go to" none="Whoever made this" rows={owners} value={v.ownerId} onChange={(ownerId) => set({ ownerId })} />
                  </div>
                  {!isForm && (
                    <>
                      <Field label="Description" htmlFor="pg-desc" hint="Shown under the title when someone shares the link.">
                        <Textarea id="pg-desc" rows={2} value={v.description} onChange={(e) => set({ description: e.target.value })} maxLength={300} />
                      </Field>
                      <label className="flex items-start justify-between gap-4">
                        <span>
                          <span className="block text-[13.5px] font-medium">Show on Google</span>
                          <span className="block text-[12.5px] text-muted-foreground">Leave off for pages only your ads should reach.</span>
                        </span>
                        <Switch checked={v.listed} disabled={!canEdit} onCheckedChange={(listed) => set({ listed })} aria-label="Show on Google" />
                      </label>
                    </>
                  )}
                  <Field label="Meta Pixel ID" htmlFor="pg-pixel" hint="For Facebook and Instagram ads. It tells Meta who visited and who filled in the form.">
                    <Input id="pg-pixel" inputMode="numeric" value={v.pixelId} onChange={(e) => set({ pixelId: e.target.value.replace(/\D/g, "") })} maxLength={20} />
                  </Field>
                </TabsContent>
              </fieldset>
              {id && <TabsContent value="answers">{answers}</TabsContent>}
              {id && !versionOf && !isForm && (
                <TabsContent value="test">
                  <SplitTest pageId={id} live={live} dirty={dirty} canEdit={canEdit} tz={tz} test={test} past={past} />
                </TabsContent>
              )}
            </CardBody>
          </Tabs>
        </Card>

        <div className="lg:sticky lg:top-20">
          <datalist id="pg-tags">
            {tags.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <div className={cn("flex flex-wrap items-center gap-2", (!isForm || results.length > 0) && "mb-2")}>
          {results.length > 0 && (
            <Select aria-label="What the preview shows" className="w-auto min-w-0 max-w-64" value={look?.id ?? ""} onChange={(e) => setLooking(e.target.value)}>
              <option value="">The questions</option>
              {results.map((r, i) => (
                <option key={r.id} value={r.id}>
                  Result: {r.title || i + 1}
                </option>
              ))}
            </Select>
          )}
          {!isForm && (
            <div role="group" aria-label="Preview size" className="inline-flex rounded-lg bg-surface-2 p-0.5">
              {[false, true].map((p) => (
                <button key={String(p)} type="button" aria-pressed={phone === p} onClick={() => setPhone(p)} className={cn("h-8 rounded-md px-3 text-[13px] text-muted-foreground", phone === p && "bg-surface font-medium text-foreground shadow-sm")}>
                  {p ? "Phone" : "Computer"}
                </button>
              ))}
            </div>
          )}
          </div>
          <div className="max-h-[78dvh] overflow-auto rounded-lg border border-border bg-surface-2" role="img" aria-label="Preview of the page">
            <div inert className={cn("mx-auto", (phone || isForm) && "max-w-[390px]")} style={phone || isForm ? undefined : { width: 1080, zoom: 0.62 }}>
              <PageView preview page={{ kind: v.kind, name: v.name, slug: v.slug, blocks: fillBlocks(v.blocks, words), form: { ...v.form, button: fillSaved(v.form.button, words) }, style: v.style, org, sells }} shown={shown} />
            </div>
          </div>
        </div>
      </div>

      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent size="sm" title={isForm ? "Delete this form?" : "Delete this page?"} description="Its address stops working and its answers are deleted. The prospects stay.">
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDeleting(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={pending} onClick={() => run(() => deletePageAction(id!), () => router.push("/outbound/pages"))}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={popup} onOpenChange={setPopup}>
        {popup && savedSlug && (
          <DialogContent title="Pop-up for a site" description="The form opens over the page it's on. Paste the code on any website where you can add a script.">
            <DialogBody>
              <PopupCode id="popup" of={{ page: savedSlug, height: tall }} script={`${base}/embed.js`} title={v.name} />
            </DialogBody>
          </DialogContent>
        )}
      </Dialog>
      {qr && link && <QrDialog url={`${link}?utm_source=QR%20code`} name={v.name} hint="Print it on a flyer, a truck or a door hanger. Answers that come in through it are marked QR code." onClose={() => setQr(false)} />}
      {live && link && (
        <a href={link} target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "mt-3")}>
          <ExternalLink /> Open it
        </a>
      )}
    </>
  );
}

function Pick({ id, label, none, rows, value, onChange }: { id: string; label: string; none: string; rows: Named[]; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label} htmlFor={id}>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{none}</option>
        {rows.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </Select>
    </Field>
  );
}

function Choices<K extends string>({ label, name, options, value, onChange }: { label: string; name: string; options: Partial<Record<K, string>>; value: K; onChange: (k: K) => void }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] font-medium">{label}</legend>
      <div className="space-y-1.5">
        {(Object.entries(options) as [K, string][]).map(([k, text]) => (
          <label key={k} className="flex items-center gap-2.5 text-[13.5px]">
            <input type="radio" name={name} checked={value === k} onChange={() => onChange(k)} className="size-4 accent-[var(--primary)]" /> {text}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
