"use client";
import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { startOrderAction, checkCouponAction } from "@/app/shop/actions";
import { Button } from "@/components/ui/button";
import { EmailInput } from "@/components/email-input";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { Checkbox } from "@/components/ui/switch";
import { adClick } from "@/lib/ad-clicks";
import { goPay } from "@/lib/go-pay";
import { formatMoney } from "@/lib/money";
import { MAX_EACH, couponWords, laterSum, laterWords, orderSum, repeatWords, type CartItem, type Coupon, type Every, type OrderLine } from "@/lib/shop";
import { choiceName, firstChoice, itemKey, picked, type Option, type ShownChoice } from "@/lib/shop-options";
import { cn } from "@/lib/utils";
import { Stepper } from "./cart";
import { ChoicePicker } from "./choices";

export type FormProduct = { id: string; name: string; priceCents: number; every: Every | null; payments: number | null; taxBps: number | null; ships: boolean; left: number | null; options: Option[]; choices: ShownChoice[]; addon: { id: string; text: string | null } | null };
export type FormTill = { shopId: string; currency: string; shippingCents: number; terms: string | null; open: boolean };
const never = () => () => {};
const EMPTY = { name: "", email: "", phone: "", company: "", line1: "", line2: "", city: "", region: "", postalCode: "", country: "CA" as "CA" | "US" };

/**
 * What somebody is buying, who they are, and the button that takes them to Stripe to pay. The card itself is only ever
 * typed in on Stripe's own page.
 */
export function OrderForm({ till, products, items, onItems, onStale, onLeave, orgName, back, uid, keep, wide, preview }: { till: FormTill; products: FormProduct[]; items: CartItem[]; onItems: (i: CartItem[]) => void; /** Looks the products up again, when a price or what's left has changed. */ onStale?: () => void; /** Just before they go to pay. */ onLeave?: () => void; orgName: string; back: string; uid: string; /** The product this form is for, which can't be taken out. */ keep?: string; /** Two columns when there's room. */ wide?: boolean; preview?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [checking, check] = useTransition();
  const [v, setV] = useState(EMPTY);
  const [agreed, setAgreed] = useState(false);
  const [code, setCode] = useState("");
  const [asking, setAsking] = useState(false);
  const [coupon, setCoupon] = useState<Coupon | null>(null);
  const [errs, setErrs] = useState<Record<string, string[] | undefined>>({});
  const [msg, setMsg] = useState<string | null>(null);
  // Buttons do nothing until the page is running, so a fast tap can't reload it and lose what was typed.
  const ready = useSyncExternalStore(never, () => true, () => false);
  const money = (n: number) => formatMoney(n, till.currency);
  const set = (p: Partial<typeof EMPTY>) => setV((x) => ({ ...x, ...p }));

  const rows = items.flatMap((i) => {
    const p = products.find((x) => x.id === i.id);
    const x = p && picked(p, i.choice);
    return p && x ? [{ p, key: itemKey(i), choice: i.choice, words: x.values.join(", "), name: x.values.length ? choiceName(p.name, x.values) : p.name, priceCents: x.priceCents, left: x.left, quantity: i.quantity }] : [];
  });
  const lines: OrderLine[] = rows.map(({ p, name, priceCents, quantity }) => ({ productId: p.id, name, unitCents: priceCents, quantity: p.every ? 1 : quantity, taxBps: p.taxBps, ...(p.every ? { every: p.every, payments: p.payments } : {}) }));
  const later = laterSum(lines);
  const ships = rows.some((r) => r.p.ships);
  const sum = orderSum(lines, coupon, ships ? till.shippingCents : 0);
  const offers = [...new Set(rows.map((r) => r.p))].flatMap((p) => {
    const o = p.addon && !items.some((i) => i.id === p.addon!.id) ? products.find((x) => x.id === p.addon!.id && x.left !== 0 && !(x.every && later)) : null;
    return o ? [{ o, text: p.addon!.text }] : [];
  });
  const change = (key: string, quantity: number) => onItems(quantity < 1 ? items.filter((i) => itemKey(i) !== key) : items.map((i) => (itemKey(i) === key ? { ...i, quantity } : i)));

  useEffect(() => {
    const first = Object.keys(errs).find((k) => errs[k]);
    if (first) document.getElementById(`${uid}-${first}`)?.focus();
  }, [errs, uid]);

  const apply = () => {
    if (preview || !code.trim()) return;
    check(async () => {
      const r = await checkCouponAction(till.shopId, code);
      setCoupon(r.ok ? (r.data as Coupon) : null);
      setErrs(r.ok ? {} : { coupon: [r.message ?? "That code doesn't work."] });
    });
  };
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (preview) return;
    const site = String(new FormData(e.currentTarget).get("site_url") ?? "");
    setMsg(null);
    start(async () => {
      const { line1, line2, city, region, postalCode, country, ...who } = v;
      const r = await startOrderAction({ shopId: till.shopId, items: rows.map((x) => ({ id: x.p.id, choice: x.choice, quantity: x.quantity })), coupon: coupon?.code ?? "", ...who, shipTo: ships ? { line1, line2, city, region, postalCode, country } : null, agreed, total: sum.totalCents, later: later?.totalCents ?? 0, click: adClick(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, back, site });
      if (r.ok) {
        onLeave?.();
        return goPay((r.data as { url: string }).url);
      }
      setErrs(r.fieldErrors ?? {});
      setMsg(r.message ?? "That didn't go through. Nothing was charged.");
      if (r.fieldErrors?.coupon) setCoupon(null);
      // A price or what's left may have changed, so show it as it is now.
      if (!r.fieldErrors) (onStale ?? (() => router.refresh()))();
    });
  };

  const field = (k: keyof typeof EMPTY, label: string, o: { required?: boolean; type?: string; auto?: string; hint?: string; className?: string } = {}) => {
    const Box = o.type === "email" ? EmailInput : Input;
    return (
      <Field label={label} htmlFor={`${uid}-${k}`} required={o.required} error={errs[k]} hint={o.hint} className={o.className}>
        <Box id={`${uid}-${k}`} type={o.type ?? "text"} autoComplete={o.auto} maxLength={200} value={v[k]} onChange={(e) => set({ [k]: e.target.value })} />
      </Field>
    );
  };
  const total = (label: string, value: string, strong = false) => (
    <div className={cn("flex items-baseline justify-between gap-4", strong ? "border-t border-border pt-3 text-[18px] font-semibold" : "text-[15px]")}>
      <dt className={strong ? undefined : "text-muted-foreground"}>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );

  const summary = (
    <section aria-label="Your order" className={cn("space-y-5", wide && "@3xl:order-2 @3xl:self-start @3xl:rounded-lg @3xl:bg-surface-2 @3xl:p-6")}>
      <ul className="divide-y divide-border border-b border-border [&>li:first-child]:pt-0">
        {rows.map(({ p, key, words, name, priceCents, left, quantity }) => {
          const max = Math.min(MAX_EACH, left ?? MAX_EACH);
          return (
            <li key={key} className="py-4">
              <div className="flex items-baseline justify-between gap-4 text-[16px]">
                <p className="min-w-0 font-medium">
                  {p.name}
                  {words && <span className="block text-[14.5px] font-normal text-muted-foreground">{words}</span>}
                </p>
                <p className="shrink-0 text-right tabular-nums">
                  {money(priceCents * (p.every ? 1 : quantity))}
                  {p.every && <span className="block text-[14px] text-muted-foreground">{repeatWords(p)}</span>}
                </p>
              </div>
              {left !== null && quantity > left && <p className="mt-1 text-[14px] text-danger">{left ? `Only ${left} left` : "Sold out"}</p>}
              <div className={cn("flex items-center gap-4", !p.every && "mt-2.5")}>
                {!p.every && <Stepper value={quantity} max={max} onChange={(n) => change(key, n)} label={`How many of ${name}`} />}
                {(wide || rows.length > 1) && p.id !== keep && (
                  <button type="button" onClick={() => change(key, 0)} className="min-h-11 text-[14.5px] text-muted-foreground underline underline-offset-4 hover:text-foreground" aria-label={`Remove ${name}`}>
                    Remove
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {offers.map(({ o, text }) => (
        <Offer key={o.id} product={o} text={text} currency={till.currency} onAdd={(choice) => onItems([...items, { id: o.id, ...(choice ? { choice } : {}), quantity: 1, ...(o.every ? { repeats: true as const } : {}) }])} />
      ))}
      <div>
        {coupon ? (
          <p className="flex items-baseline justify-between gap-4 text-[15px]">
            <span>
              Code {coupon.code}: {couponWords(coupon, till.currency)}
              {coupon.productId && sum.discountCents > 0 && ` ${products.find((p) => p.id === coupon.productId)?.name ?? ""}`}
              {sum.discountCents === 0 && ". It isn't for anything in this order"}
            </span>
            <button type="button" className="shrink-0 text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={() => { setCoupon(null); setCode(""); }}>
              Take off
            </button>
          </p>
        ) : asking ? (
          <Field label="Code" htmlFor={`${uid}-coupon`} error={errs.coupon}>
            <div className="flex gap-2">
              <Input id={`${uid}-coupon`} value={code} maxLength={40} autoComplete="off" autoCapitalize="characters" onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); apply(); } }} aria-describedby={errs.coupon ? `${uid}-coupon-desc` : undefined} />
              <Button type="button" variant="secondary" size="lg" loading={checking} disabled={!code.trim()} onClick={apply}>
                Use it
              </Button>
            </div>
          </Field>
        ) : (
          <button type="button" className="min-h-11 text-[15px] underline underline-offset-4" onClick={() => setAsking(true)}>
            I have a code
          </button>
        )}
      </div>
      <dl className="space-y-2">
        {(sum.discountCents > 0 || sum.shippingCents > 0 || sum.taxCents > 0) && total("Subtotal", money(sum.itemsCents))}
        {sum.discountCents > 0 && total("Code", `-${money(sum.discountCents)}`)}
        {ships && total("Shipping", sum.shippingCents ? money(sum.shippingCents) : "Free")}
        {sum.taxCents > 0 && total("Tax", money(sum.taxCents))}
        {total(later ? "Total today" : "Total", money(sum.totalCents), true)}
      </dl>
      {later && <p className="text-[15px] leading-relaxed">{laterWords(later, till.currency)}</p>}
    </section>
  );

  return (
    <form onSubmit={submit} noValidate className={cn("grid gap-8 [&_input]:h-11 [&_input]:text-[16px] [&_label]:text-[14.5px] [&_select]:h-11 [&_select]:text-[16px]", wide && "@3xl:grid-cols-[1.25fr_1fr] @3xl:gap-14")}>
      {summary}
      <div className="space-y-4">
        {!till.open && !preview && <Alert tone="warning">{orgName} isn&apos;t taking card payments here right now. Get in touch to order.</Alert>}
        {msg && <Alert tone="danger">{msg}</Alert>}
        {field("name", "Your name", { required: true, auto: "name" })}
        {field("email", "Email", { required: true, type: "email", auto: "email", hint: "Your receipt and everything you bought go here." })}
        <div className="grid gap-4 @lg:grid-cols-2">
          {field("company", "Business name", { auto: "organization" })}
          {field("phone", "Phone", { type: "tel", auto: "tel" })}
        </div>
        {ships && (
          <fieldset className="space-y-4 border-t border-border pt-5">
            <legend className="float-left mb-4 w-full text-[17px] font-semibold">Where should we send it?</legend>
            <div className="clear-both">{field("line1", "Street address", { required: true, auto: "address-line1" })}</div>
            {field("line2", "Apartment or unit", { auto: "address-line2" })}
            <div className="grid gap-4 @lg:grid-cols-2">
              {field("city", "City", { required: true, auto: "address-level2" })}
              <Field label="Country" htmlFor={`${uid}-country`}>
                <Select id={`${uid}-country`} value={v.country} autoComplete="country" onChange={(e) => set({ country: e.target.value as "CA" })}>
                  <option value="CA">Canada</option>
                  <option value="US">United States</option>
                </Select>
              </Field>
              {field("region", v.country === "CA" ? "Province" : "State", { required: true, auto: "address-level1" })}
              {field("postalCode", v.country === "CA" ? "Postal code" : "ZIP code", { required: true, auto: "postal-code" })}
            </div>
          </fieldset>
        )}
        <div className="hidden" aria-hidden>
          <label>
            Leave this empty <input name="site_url" tabIndex={-1} autoComplete="off" />
          </label>
        </div>
        <label className="flex items-start gap-2.5 text-[14px] leading-snug">
          <Checkbox checked={agreed} onCheckedChange={(c) => setAgreed(c === true)} className="mt-0.5" /> Email and text me offers from {orgName}. I can stop any time.
        </label>
        {till.terms && (
          <div className="border-t border-border pt-4 text-[14px] leading-relaxed text-muted-foreground">
            <p className="font-medium text-foreground">Refunds and delivery</p>
            <p className="mt-1 whitespace-pre-wrap">{till.terms}</p>
          </div>
        )}
        <Button type="submit" size="lg" loading={pending} disabled={!ready || !rows.length || (!till.open && (sum.totalCents > 0 || !!later) && !preview)} className="h-12 w-full text-[16px]">
          {sum.totalCents ? `Pay ${money(sum.totalCents)}${later ? " today" : ""}` : later ? "Add your card" : "Place the order"}
        </Button>
        {(sum.totalCents > 0 || later) && <p className="text-[13.5px] leading-snug text-muted-foreground">You type your card in on Stripe&apos;s page. {orgName} never sees the number.</p>}
      </div>
    </form>
  );
}

/** Something that goes well with what they're buying. Never added by itself. */
function Offer({ product: p, text, currency, onAdd }: { product: FormProduct; text: string | null; currency: string; onAdd: (choice?: string) => void }) {
  const [choice, setChoice] = useState<string>();
  const now = p.choices.find((c) => c.id === choice) ?? firstChoice(p);
  const { priceCents, left } = now ?? p;
  return (
    <div className="rounded-md border border-dashed border-border-strong p-4">
      <p className="text-[15.5px] font-medium">{p.name}</p>
      {text && <p className="mt-1 text-[14.5px] leading-snug text-muted-foreground">{text}</p>}
      {now && (
        <div className="mt-3">
          <ChoicePicker product={p} value={now.id} onChange={setChoice} currency={currency} />
        </div>
      )}
      <Button type="button" variant="secondary" size="lg" className="mt-3 text-[15px]" disabled={left === 0} onClick={() => onAdd(now?.id)}>
        {left === 0 ? "Sold out" : `Add for ${formatMoney(priceCents, currency)} ${repeatWords(p)}`.trim()}
      </Button>
    </div>
  );
}

/** One product with its own order form, for a landing page. */
export function BuyNow(p: { till: FormTill; products: FormProduct[]; productId: string; orgName: string; back: string; uid: string; preview?: boolean }) {
  const main = p.products.find((x) => x.id === p.productId);
  const [items, setItems] = useState<CartItem[]>([]);
  if (!main || main.left === 0) return <p className="text-[17px] font-semibold">{main ? "Sold out" : "This isn't for sale right now."}</p>;
  // What they picked, or the first one when that's gone after a refresh.
  const mine = items.find((i) => i.id === p.productId);
  const now = main.choices.find((c) => c.id === mine?.choice) ?? firstChoice(main);
  const one: CartItem = { id: p.productId, ...(now ? { choice: now.id } : {}), quantity: mine?.quantity ?? 1 };
  const all = [one, ...items.filter((i) => i.id !== p.productId)];
  return (
    <div className="space-y-6">
      {now && <ChoicePicker product={main} value={now.id} currency={p.till.currency} onChange={(choice) => {
        const left = main.choices.find((c) => c.id === choice)?.left ?? null;
        setItems([{ ...one, choice, quantity: left === null ? one.quantity : Math.max(1, Math.min(one.quantity, left)) }, ...all.slice(1)]);
      }} />}
      <OrderForm till={p.till} products={p.products} items={all} onItems={(i) => setItems(i.some((x) => x.id === p.productId) ? i : [one, ...i])} orgName={p.orgName} back={p.back} uid={p.uid} keep={p.productId} preview={p.preview} />
    </div>
  );
}
