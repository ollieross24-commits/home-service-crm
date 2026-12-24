"use client";
import { useState } from "react";
import { ArrowDown, ArrowUp, Copy, ExternalLink, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { LOOKS, TYPES, type PageStyle } from "@/lib/landing-pages";
import { cleanCode, couponWords } from "@/lib/shop";
import { useRun } from "@/lib/use-run";
import { deleteCouponAction, deleteProductAction, moveProductAction, saveCouponAction, saveShopAction, setCouponActiveAction, setProductLiveAction, setShopLiveAction } from "./actions";

export const copyLink = (link: string) => void navigator.clipboard.writeText(link).then(() => toast.success("Link copied"), () => toast.error("Couldn't copy. Open the page and copy its address."));

type Shop = { title: string; slug: string; intro: string; style: PageStyle; shipping: string; terms: string };

/** The public page: whether it's open, where it is, and how it looks. */
export function YourShop({ base, canEdit, canOpen, currency, live, shop }: { base: string; canEdit: boolean; canOpen: boolean; currency: string; live: boolean; shop: Shop }) {
  const { pending, run } = useRun();
  const [open, setOpen] = useState(false);
  const link = `${base}/shop/${shop.slug}`;
  return (
    <Card className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4">
      <div className="min-w-0">
        <p className="text-[14px] font-medium">{shop.title}</p>
        <p className="break-all text-[12.5px] text-muted-foreground">{live ? link.replace(/^https?:\/\//, "") : canOpen ? "Closed. Products can still be bought from their own links." : "Closed. Put a product on sale to open it."}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {live && (
          <>
            <Button size="sm" variant="ghost" onClick={() => copyLink(link)}>
              <Copy /> Copy link
            </Button>
            <a href={link} target="_blank" rel="noreferrer" className={buttonVariants({ size: "sm", variant: "ghost" })}>
              See it
            </a>
          </>
        )}
        {canEdit && (
          <>
            <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
              Change
            </Button>
            <label className="ml-2 flex items-center gap-2 text-[13.5px]">
              <Switch checked={live} disabled={pending || (!live && !canOpen)} onCheckedChange={(on) => run(() => setShopLiveAction(on))} /> Open
            </label>
          </>
        )}
      </div>
      {open && <Settings shop={shop} base={base} live={live} currency={currency} onClose={() => setOpen(false)} />}
    </Card>
  );
}

function Settings({ shop, base, live, currency, onClose }: { shop: Shop; base: string; live: boolean; currency: string; onClose: () => void }) {
  const { pending, run } = useRun();
  const [v, setV] = useState(shop);
  const set = (p: Partial<Shop>) => setV((x) => ({ ...x, ...p }));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Your shop">
        <DialogBody className="space-y-5">
          <Field label="Name" htmlFor="sh-title" required>
            <Input id="sh-title" value={v.title} onChange={(e) => set({ title: e.target.value })} maxLength={100} />
          </Field>
          <Field label="What you sell" htmlFor="sh-intro" hint="Shown under the name, and on Google.">
            <Textarea id="sh-intro" rows={2} value={v.intro} onChange={(e) => set({ intro: e.target.value })} maxLength={400} />
          </Field>
          <Field label="Address" htmlFor="sh-slug" hint={live ? "Changing it breaks every link you've already shared." : `${base.replace(/^https?:\/\//, "")}/shop/${v.slug || "your-name"}`}>
            <Input id="sh-slug" value={v.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })} maxLength={60} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Background" htmlFor="sh-look">
              <Select id="sh-look" value={v.style.look} onChange={(e) => set({ style: { ...v.style, look: e.target.value as PageStyle["look"] } })}>
                {Object.entries(LOOKS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Headlines" htmlFor="sh-type">
              <Select id="sh-type" value={v.style.type} onChange={(e) => set({ style: { ...v.style, type: e.target.value as PageStyle["type"] } })}>
                {Object.entries(TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Color" htmlFor="sh-color">
              <Input id="sh-color" type="color" className="cursor-pointer p-1" value={v.style.accent} onChange={(e) => set({ style: { ...v.style, accent: e.target.value } })} />
            </Field>
          </div>
          <Field label={`Shipping per order (${currency.toUpperCase()})`} htmlFor="sh-ship" hint="Added once, and only when something in the order has to be sent. 0 means free.">
            <Input id="sh-ship" inputMode="decimal" value={v.shipping} onChange={(e) => set({ shipping: e.target.value })} maxLength={12} />
          </Field>
          <Field label="Refunds and delivery" htmlFor="sh-terms" hint="Say when they get it and when they can have their money back. It shows on every product and next to the pay button.">
            <Textarea id="sh-terms" rows={4} value={v.terms} onChange={(e) => set({ terms: e.target.value })} maxLength={1500} />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={pending} disabled={!v.title.trim()} onClick={() => run(() => saveShopAction(v), onClose)}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ProductMenu({ id, name, live, first, last, link }: { id: string; name: string; live: boolean; first: boolean; last: boolean; link: string }) {
  const { pending, run } = useRun();
  const [deleting, setDeleting] = useState(false);
  return (
    <>
      <Dropdown>
        <DropdownTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`More for ${name}`}>
            <MoreHorizontal />
          </Button>
        </DropdownTrigger>
        <DropdownContent>
          {live && (
            <>
              <DropdownItem onSelect={() => copyLink(link)}>
                <Copy /> Copy link
              </DropdownItem>
              <DropdownItem onSelect={() => window.open(link, "_blank", "noopener")}>
                <ExternalLink /> See it
              </DropdownItem>
            </>
          )}
          <DropdownItem disabled={first} onSelect={() => run(() => moveProductAction(id, -1))}>
            <ArrowUp /> Move up
          </DropdownItem>
          <DropdownItem disabled={last} onSelect={() => run(() => moveProductAction(id, 1))}>
            <ArrowDown /> Move down
          </DropdownItem>
          <DropdownItem onSelect={() => run(() => setProductLiveAction(id, !live))}>{live ? "Take off sale" : "Put on sale"}</DropdownItem>
          <DropdownItem onSelect={() => setDeleting(true)}>
            <Trash2 /> Delete
          </DropdownItem>
        </DropdownContent>
      </Dropdown>
      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent size="sm" title={`Delete ${name}?`} description="Links to it stop working, and it can't be brought back.">
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDeleting(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={pending} onClick={() => run(() => deleteProductAction(id), () => setDeleting(false))}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

type Coupon = { id: string; code: string; percent: number | null; amountCents: number | null; productId: string | null; maxUses: number | null; endsOn: string | null; active: boolean; used: number };
type Named = { id: string; name: string };

export function Coupons({ canEdit, currency, coupons, products }: { canEdit: boolean; currency: string; coupons: Coupon[]; products: Named[] }) {
  const { pending, run } = useRun();
  const [editing, setEditing] = useState<Coupon | "new" | null>(null);
  const add = canEdit && (
    <Button variant="secondary" onClick={() => setEditing("new")}>
      <Plus /> Make a code
    </Button>
  );
  return (
    <>
      <Card>
        {coupons.length === 0 ? (
          <EmptyState title="No codes yet" description="Give one to somebody on a call, or put it in an email. They type it in when they order." action={add} />
        ) : (
          <>
            {canEdit && <div className="border-b border-border p-3">{add}</div>}
            <Table>
              <THead>
                <TR>
                  <TH>Code</TH>
                  <TH className="max-sm:hidden">For</TH>
                  <TH className="text-right">Used</TH>
                  <TH />
                  {canEdit && <TH />}
                </TR>
              </THead>
              <TBody>
                {coupons.map((c) => (
                  <TR key={c.id}>
                    <TD>
                      <p className="font-medium">{c.code}</p>
                      <p className="text-[12.5px] text-muted-foreground">
                        {couponWords(c, currency)}
                        {c.endsOn && `, until ${c.endsOn}`}
                      </p>
                    </TD>
                    <TD className="max-sm:hidden">{c.productId ? products.find((p) => p.id === c.productId)?.name : "Everything"}</TD>
                    <TD className="text-right tabular-nums">{c.maxUses ? `${c.used} of ${c.maxUses}` : c.used}</TD>
                    <TD className="text-right">
                      <Badge tone={c.active ? "success" : "neutral"}>{c.active ? "Works" : "Off"}</Badge>
                    </TD>
                    {canEdit && (
                      <TD className="w-10 text-right">
                        <Dropdown>
                          <DropdownTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label={`More for ${c.code}`}>
                              <MoreHorizontal />
                            </Button>
                          </DropdownTrigger>
                          <DropdownContent>
                            <DropdownItem onSelect={() => setEditing(c)}>Change</DropdownItem>
                            <DropdownItem disabled={pending} onSelect={() => run(() => setCouponActiveAction(c.id, !c.active))}>{c.active ? "Switch off" : "Switch on"}</DropdownItem>
                            <DropdownItem disabled={pending} onSelect={() => run(() => deleteCouponAction(c.id))}>
                              <Trash2 /> Delete
                            </DropdownItem>
                          </DropdownContent>
                        </Dropdown>
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
          </>
        )}
      </Card>
      {editing && <CouponDialog coupon={editing === "new" ? null : editing} currency={currency} products={products} onClose={() => setEditing(null)} />}
    </>
  );
}

function CouponDialog({ coupon: c, currency, products, onClose }: { coupon: Coupon | null; currency: string; products: Named[]; onClose: () => void }) {
  const { pending, run } = useRun();
  const [v, setV] = useState({
    code: c?.code ?? "",
    kind: (c?.amountCents != null ? "amount" : "percent") as "percent" | "amount",
    value: c ? (c.percent !== null ? String(c.percent) : ((c.amountCents ?? 0) / 100).toFixed(2)) : "",
    productId: c?.productId ?? "",
    maxUses: c?.maxUses ? String(c.maxUses) : "",
    endsOn: c?.endsOn ?? "",
  });
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" title={c ? "Change the code" : "Make a code"}>
        <DialogBody className="space-y-4">
          <Field label="Code" htmlFor="cp-code" required hint="Letters and numbers. Longer ones are harder to guess.">
            <Input id="cp-code" value={v.code} onChange={(e) => set({ code: cleanCode(e.target.value) })} maxLength={24} autoComplete="off" placeholder="SPRING20" />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Takes off" htmlFor="cp-kind">
              <Select id="cp-kind" value={v.kind} onChange={(e) => set({ kind: e.target.value as "percent" })}>
                <option value="percent">A percent</option>
                <option value="amount">An amount</option>
              </Select>
            </Field>
            <Field label={v.kind === "percent" ? "Percent" : `Amount (${currency.toUpperCase()})`} htmlFor="cp-value" required>
              <Input id="cp-value" inputMode="decimal" value={v.value} onChange={(e) => set({ value: e.target.value })} maxLength={12} />
            </Field>
          </div>
          <Field label="For" htmlFor="cp-product">
            <Select id="cp-product" value={v.productId} onChange={(e) => set({ productId: e.target.value })}>
              <option value="">Everything</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Times it can be used" htmlFor="cp-max" hint="Empty means no limit.">
              <Input id="cp-max" inputMode="numeric" value={v.maxUses} onChange={(e) => set({ maxUses: e.target.value })} maxLength={7} />
            </Field>
            <Field label="Last day" htmlFor="cp-ends">
              <Input id="cp-ends" type="date" value={v.endsOn} onChange={(e) => set({ endsOn: e.target.value })} />
            </Field>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={pending} disabled={!v.code || !v.value.trim()} onClick={() => run(() => saveCouponAction({ id: c?.id, ...v }), onClose)}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
