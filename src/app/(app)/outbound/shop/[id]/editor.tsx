"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Copy, ExternalLink, MoreHorizontal, Trash2, Undo2 } from "lucide-react";
import { ProductView, type SellerFace, type ShopFaceProps } from "@/components/shop/view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Alert, PageHeader } from "@/components/ui/misc";
import { Checkbox } from "@/components/ui/switch";
import { formatMoney, parseMoneyToCents } from "@/lib/money";
import { MAX_PAYMENTS, productProblem, type Every } from "@/lib/shop";
import { leftInAll, shownOptions, type DraftChoice, type Option, type ShownChoice } from "@/lib/shop-options";
import { useRun } from "@/lib/use-run";
import { Picture } from "../../pages/pictures/picture";
import { deleteProductAction, saveProductAction, setProductLiveAction } from "../actions";
import { copyLink } from "../parts";
import { ProductOptions } from "./options";

type Draft = { name: string; slug: string; summary: string; body: string; imageId: string; imageAlt: string; price: string; every: "" | Every; payments: string; taxable: boolean; ships: boolean; stock: string; /** What the stock was when the page opened. */ stockWas: string; options: Option[]; choices: DraftChoice[]; listed: boolean; thanks: string; link: string; linkLabel: string; courseId: string; bookingId: string; tag: string; addonId: string; addonText: string };
type Named = { id: string; name: string };
type Props = { id: string | null; live: boolean; sold: number; base: string; canEdit: boolean; chargesTax: boolean; shop: ShopFaceProps; org: SellerFace; till: { shopId: string; currency: string; shippingCents: number; terms: string | null }; courses: Named[]; bookings: Named[]; others: Named[]; tags: string[]; start: Draft };

export function ProductEditor({ id, live, sold, base, canEdit, chargesTax, shop, org, till, courses, bookings, others, tags, start }: Props) {
  const router = useRouter();
  const { pending, run } = useRun();
  const [v, setV] = useState(start);
  const [saved, setSaved] = useState(id ? JSON.stringify(start) : "");
  const [deleting, setDeleting] = useState(false);
  const set = (p: Partial<Draft>) => setV((x) => ({ ...x, ...p }));
  const dirty = JSON.stringify(v) !== saved;
  const whole = (t: string) => (/^\d+$/.test(t.trim()) ? Number(t) : null);
  const kinds = v.choices.map((c) => ({ id: c.id, values: c.at.map((x, i) => v.options[i].values[x].trim()), priceCents: parseMoneyToCents(c.price) ?? 0, left: whole(c.stock), on: c.on }));
  const forSale: ShownChoice[] = kinds.filter((c) => c.on);
  // The preview waits for a name before it shows one.
  const named = forSale.filter((c) => c.values.every(Boolean));
  const cents = v.options.length ? Math.min(...(forSale.length ? forSale : kinds).map((c) => c.priceCents)) : parseMoneyToCents(v.price) ?? 0;
  const problem = productProblem({ name: v.name, priceCents: cents, summary: v.summary, body: v.body, every: v.every, ships: v.ships, options: v.options, choices: kinds });
  const priced = v.options.length ? v.choices.every((c) => c.price.trim()) : !!v.price.trim();
  const times = v.every && /^\d+$/.test(v.payments.trim()) && Number(v.payments) > 1 ? Number(v.payments) : null;
  const link = `${base}/${v.slug}`;
  const gives = !!(v.thanks.trim() || v.link.trim() || v.courseId || v.bookingId || v.ships);

  useEffect(() => {
    if (!dirty || !canEdit) return;
    const stop = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stop);
    return () => window.removeEventListener("beforeunload", stop);
  }, [dirty, canEdit]);

  const save = (then?: (id: string) => void) =>
    run(
      () => saveProductAction({ id: id ?? undefined, ...v, price: v.choices[0]?.price ?? v.price, choices: v.choices.map(({ at, ...c }) => ({ ...c, values: at.map((x, i) => v.options[i].values[x]) })) }, !!then),
      (r) => {
        const d = r.data as { id: string; slug: string; stock: number | null; choices: { id: string; stock: number | null }[] };
        const typed = (n: number | null | undefined) => (n == null ? "" : String(n));
        // Some may have sold since the page opened, so the stock is what the server says it is now.
        const stock = v.options.length ? v.stock : typed(d.stock);
        const next = { ...v, slug: d.slug, stock, stockWas: stock, choices: v.choices.map((c) => { const now = typed(d.choices.find((x) => x.id === c.id)?.stock); return { ...c, stock: now, was: now }; }) };
        setV(next);
        setSaved(JSON.stringify(next));
        if (then) then(d.id);
        else if (!id) router.replace(`/outbound/shop/${d.id}`);
      },
    );
  const sell = (on: boolean) => {
    const go = (pid: string) => run(() => setProductLiveAction(pid, on), () => { if (!id) router.replace(`/outbound/shop/${pid}`); });
    if (on && (dirty || !id)) save(go);
    else go(id!);
  };
  const pick = (k: "courseId" | "bookingId" | "addonId", label: string, none: string, list: Named[], hint?: string) => (
    <Field label={label} htmlFor={`pr-${k}`} hint={hint}>
      <Select id={`pr-${k}`} value={v[k]} onChange={(e) => set({ [k]: e.target.value })}>
        <option value="">{none}</option>
        {list.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </Select>
    </Field>
  );
  const tick = (k: "taxable" | "ships" | "listed", label: ReactNode) => (
    <label className="flex items-start gap-2.5 text-[13.5px] leading-snug">
      <Checkbox checked={v[k]} onCheckedChange={(c) => set({ [k]: c === true })} className="mt-px" /> <span>{label}</span>
    </label>
  );

  return (
    <>
      <PageHeader
        title={v.name || "New product"}
        description={live ? `On sale. ${sold} sold.` : sold ? `Off sale. ${sold} sold so far.` : "Not on sale. Only your team can see it."}
        actions={
          canEdit ? (
            <>
              <Button variant={live ? "primary" : "secondary"} onClick={() => save()} loading={pending} disabled={!dirty || !v.name.trim() || !priced}>
                {dirty ? "Save" : "Saved"}
              </Button>
              {!live && (
                <Button onClick={() => sell(true)} disabled={pending || !!problem}>
                  Put on sale
                </Button>
              )}
              {id && (
                <Dropdown>
                  <DropdownTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="More">
                      <MoreHorizontal />
                    </Button>
                  </DropdownTrigger>
                  <DropdownContent>
                    {live && (
                      <>
                        <DropdownItem onSelect={() => window.open(link, "_blank", "noopener")}>
                          <ExternalLink /> See it
                        </DropdownItem>
                        <DropdownItem onSelect={() => copyLink(link)}>
                          <Copy /> Copy link
                        </DropdownItem>
                        <DropdownItem onSelect={() => sell(false)}>
                          <Undo2 /> Take off sale
                        </DropdownItem>
                      </>
                    )}
                    <DropdownItem onSelect={() => setDeleting(true)}>
                      <Trash2 /> Delete
                    </DropdownItem>
                  </DropdownContent>
                </Dropdown>
              )}
            </>
          ) : (
            <Badge tone={live ? "success" : "neutral"}>{live ? "On sale" : "Off sale"}</Badge>
          )
        }
      />
      {canEdit && problem && (v.name || v.body) && (
        <Alert tone="warning" title={live ? "Before you can save" : "Before it can go on sale"} className="mb-4">
          {problem}.
        </Alert>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <fieldset disabled={!canEdit} className="min-w-0 space-y-4">
          <Card>
            <CardBody className="space-y-5">
              <Field label="Name" htmlFor="pr-name" required>
                <Input id="pr-name" value={v.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} placeholder="Google listing tune-up" />
              </Field>
              {!v.options.length && <div className="grid gap-4 sm:grid-cols-2">
                <Field label={`Price (${till.currency.toUpperCase()})`} htmlFor="pr-price" required>
                  <Input id="pr-price" inputMode="decimal" value={v.price} onChange={(e) => set({ price: e.target.value })} maxLength={12} placeholder="249.00" />
                </Field>
                <Field label="How many you have" htmlFor="pr-stock" hint="Empty means no limit.">
                  <Input id="pr-stock" inputMode="numeric" value={v.stock} onChange={(e) => set({ stock: e.target.value })} maxLength={7} />
                </Field>
              </div>}
              <ProductOptions
                value={{ options: v.options, choices: v.choices }}
                price={v.price}
                stock={v.stock}
                currency={till.currency}
                // Without options the first choice's price and stock go on as the product's own.
                onChange={(d) => set(d.options.length ? d : { ...d, price: v.choices[0]?.price ?? v.price, stock: v.choices[0]?.stock ?? v.stock })}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="They pay" htmlFor="pr-every" hint={v.every ? "Their card is charged by itself each time." : undefined}>
                  <Select id="pr-every" value={v.every} onChange={(e) => set({ every: e.target.value as Draft["every"], ...(e.target.value ? { ships: false } : {}) })}>
                    <option value="">Once</option>
                    <option value="month">Every month</option>
                    <option value="year">Every year</option>
                  </Select>
                </Field>
                {v.every && (
                  <Field label="Number of payments" htmlFor="pr-payments" hint={times ? `${formatMoney(cents * times, till.currency)} in all${v.options.length ? " for the lowest price" : ""}. Buyers can't stop halfway on their own.` : "Empty means until they stop. They can do that themselves on their order page."}>
                    <Input id="pr-payments" inputMode="numeric" value={v.payments} onChange={(e) => set({ payments: e.target.value })} maxLength={String(MAX_PAYMENTS).length} placeholder="Until they stop" />
                  </Field>
                )}
              </div>
              {live && sold > 0 && <p className="text-[13px] text-muted-foreground">A new price is only for new buyers. Whoever already pays every month or year keeps paying what they agreed to.</p>}
              <Field label="In one line" htmlFor="pr-sum">
                <Textarea id="pr-sum" rows={2} value={v.summary} onChange={(e) => set({ summary: e.target.value })} maxLength={240} />
              </Field>
              <Field label="What they get" htmlFor="pr-body" hint="Start a line with # for a heading, or - for a list.">
                <Textarea id="pr-body" rows={8} value={v.body} onChange={(e) => set({ body: e.target.value })} maxLength={8000} />
              </Field>
              <div className="space-y-3">
                <Picture value={v.imageId} onChange={(imageId, alt) => set({ imageId, imageAlt: alt || v.imageAlt })} />
                {v.imageId && (
                  <Field label="What's in the picture" htmlFor="pr-alt" hint="Read aloud to people who can't see it.">
                    <Input id="pr-alt" value={v.imageAlt} onChange={(e) => set({ imageAlt: e.target.value })} maxLength={200} />
                  </Field>
                )}
              </div>
              <div className="space-y-3">
                {tick("taxable", chargesTax ? "Charge tax on it" : "Charge tax on it (your business doesn't charge tax right now, so nothing is added)")}
                {!v.every && tick("ships", "It has to be sent. Buyers give their address, and shipping is added")}
                {tick("listed", "Show it in the shop. Without this, only people with the link can buy it")}
              </div>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="After they pay" description="This shows on their order page, and the page is linked in their receipt." />
            <CardBody className="space-y-5">
              {canEdit && !gives && <p className="text-[13px] text-muted-foreground">Nothing is set yet, so buyers only get a receipt.</p>}
              <Field label="What happens next" htmlFor="pr-thanks">
                <Textarea id="pr-thanks" rows={3} value={v.thanks} onChange={(e) => set({ thanks: e.target.value })} maxLength={2000} placeholder="We start within two working days and email you when it's done." />
              </Field>
              <div className="grid gap-4 sm:grid-cols-[1.6fr_1fr]">
                <Field label="Link to a file or page" htmlFor="pr-link" hint="Only buyers see it, but anyone they pass it to can open it.">
                  <Input id="pr-link" type="url" value={v.link} onChange={(e) => set({ link: e.target.value })} maxLength={1000} placeholder="https://" />
                </Field>
                <Field label="Words on the button" htmlFor="pr-linkLabel">
                  <Input id="pr-linkLabel" value={v.linkLabel} onChange={(e) => set({ linkLabel: e.target.value })} maxLength={60} placeholder="Open it" />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {pick("courseId", "Gives a place in", "No course", courses)}
                {pick("bookingId", "Lets them pick a time", "No", bookings)}
              </div>
              <Field label="Tag the buyer" htmlFor="pr-tag">
                <Input id="pr-tag" list="pr-tags" value={v.tag} onChange={(e) => set({ tag: e.target.value })} maxLength={40} />
                <datalist id="pr-tags">
                  {tags.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              </Field>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Offer something with it" description="Shows on the order form, with a button to add it." />
            <CardBody className="space-y-5">
              {pick("addonId", "Product", "Nothing", others)}
              {v.addonId && (
                <Field label="Why they'd want it" htmlFor="pr-addonText">
                  <Textarea id="pr-addonText" rows={2} value={v.addonText} onChange={(e) => set({ addonText: e.target.value })} maxLength={200} />
                </Field>
              )}
              <Field label="Address" htmlFor="pr-slug" hint={v.slug ? `${link.replace(/^https?:\/\//, "")}${live ? ". Changing it breaks links you've already shared." : ""}` : "Made from the name when you save."}>
                <Input id="pr-slug" value={v.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })} maxLength={60} />
              </Field>
            </CardBody>
          </Card>
        </fieldset>
        <div className="lg:sticky lg:top-20">
          <div className="max-h-[82dvh] overflow-auto rounded-lg border border-border" aria-label="The product as visitors see it" role="region" tabIndex={0}>
            <div inert>
              <ProductView
                preview
                shop={shop}
                org={org}
                till={till}
                listed={v.listed}
                product={{ id: id ?? "new", slug: v.slug, name: v.name || "Its name", summary: v.summary || null, body: v.body, imageId: v.imageId || null, imageAlt: v.imageAlt, priceCents: cents, every: v.every || null, payments: times, taxBps: v.taxable && chargesTax ? 1 : null, ships: v.ships, options: shownOptions(named.length ? v.options.map((o) => ({ name: o.name, values: o.values.map((x) => x.trim()) })) : [], named), choices: named, left: named.length ? leftInAll(named) : whole(v.stock) }}
              />
            </div>
          </div>
        </div>
      </div>

      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent size="sm" title="Delete this product?" description="Links to it stop working, and it can't be brought back.">
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDeleting(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={pending} onClick={() => run(() => deleteProductAction(id!), () => router.push("/outbound/shop?tab=products"))}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
