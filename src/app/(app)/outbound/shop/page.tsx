import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert, EmptyState, PageHeader } from "@/components/ui/misc";
import { Pagination } from "@/components/ui/pagination";
import { UrlSearchInput, UrlSelect } from "@/components/ui/search-input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { publicBase } from "@/server/own-address";
import { formatInTz } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { repeatWords, requestWhen, type Repeat } from "@/lib/shop";
import { leftInAll, pricesDiffer } from "@/lib/shop-options";
import { cn } from "@/lib/utils";
import { can } from "@/server/domain/_core/actor";
import { listOrders, listPayRequests, listSubscriptions, shopHome } from "@/server/domain/outbound";
import { requireOutboundPage } from "../gate";
import { RequestBadge, RequestMenu } from "../pay-request";
import { Coupons, ProductMenu, YourShop } from "./parts";
import { Subscriptions } from "./subscriptions";

export const metadata: Metadata = { title: "Shop" };

const TABS = { orders: "Orders", requests: "Requests", subscriptions: "Subscriptions", products: "Products", coupons: "Codes" } as const;
type Tab = keyof typeof TABS;

export default async function ShopAdminPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; state?: string; page?: string }> }) {
  const sp = await searchParams;
  const actor = await requireOutboundPage("leads.view");
  const [{ shop, products, coupons, currency, canCharge, canEmail }, orders, subs, asked] = await Promise.all([shopHome(actor), listOrders(actor, { q: sp.q, state: sp.state, page: Number(sp.page) || 1 }), listSubscriptions(actor), listPayRequests(actor)]);
  const base = await publicBase(actor.organizationId);
  const edit = can(actor, "leads.edit");
  const mayAsk = edit && can(actor, "payments.collect");
  const tab: Tab = sp.tab && sp.tab in TABS ? (sp.tab as Tab) : orders.stats.any ? "orders" : "products";
  const money = (n: number) => formatMoney(n, currency);
  const s = orders.stats;
  const filtered = !!(sp.q || sp.state);
  return (
    <>
      <PageHeader
        title="Shop"
        description="Sell a setup, a checklist or a course by card, from your shop or right on a landing page."
        actions={
          edit && (
            <Link href="/outbound/shop/new" className={buttonVariants()}>
              <Plus /> Add a product
            </Link>
          )
        }
      />
      {!canCharge && products.length > 0 && (
        <Alert tone="warning" title="Nobody can pay yet" className="mb-4">
          Connect Stripe under <Link href="/settings/billing" className="text-primary underline underline-offset-2">Settings, Billing</Link>. Until then the order form asks people to get in touch.
        </Alert>
      )}
      {!canEmail && products.length > 0 && (
        <Alert tone="warning" title="Receipts can't go out yet" className="mb-4">
          Connect your Gmail or your email domain under <Link href="/settings/integrations" className="text-primary underline underline-offset-2">Settings, Integrations</Link>. Buyers still see everything on their order page.
        </Alert>
      )}
      <YourShop base={base} canEdit={edit} canOpen={products.some((p) => p.live && p.listed)} currency={currency} live={shop.live} shop={{ title: shop.title, slug: shop.slug, intro: shop.intro ?? "", style: shop.style, shipping: (shop.shippingCents / 100).toFixed(2), terms: shop.terms ?? "" }} />

      <nav aria-label="Shop" className="mb-4 mt-6 flex gap-1 border-b border-border">
        {(Object.keys(TABS) as Tab[]).filter((t) => t !== "subscriptions" || tab === t || subs.rows.length > 0 || products.some((p) => p.every)).map((t) => (
          <Link key={t} href={`/outbound/shop?tab=${t}`} aria-current={tab === t ? "page" : undefined} className={cn("-mb-px border-b-2 px-3 py-2 text-[13.5px]", tab === t ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {TABS[t]} {t !== "orders" && <span className="tabular-nums text-muted-foreground">{t === "products" ? products.length : t === "subscriptions" ? subs.stats.running : t === "requests" ? asked.open.n : coupons.length}</span>}
          </Link>
        ))}
      </nav>

      {tab === "orders" && (
        <>
          <p className="mb-4 text-[14.5px]">
            <strong className="font-semibold tabular-nums">{money(s.soldCents)}</strong> from {s.paid} {s.paid === 1 ? "payment" : "payments"} in the last 30 days, before tax.
            {s.left > 0 && <span className="text-muted-foreground"> {s.left} {s.left === 1 ? "person" : "people"} started to pay and didn&apos;t finish.</span>}
            {s.toSend > 0 && (
              <>
                {" "}
                <Link href="/outbound/shop?tab=orders&state=send" className="font-medium text-primary underline underline-offset-2">
                  {s.toSend} still to send
                </Link>
              </>
            )}
          </p>
          <Card>
            <div className="flex flex-wrap gap-2 border-b border-border p-3">
              <UrlSearchInput placeholder="Name, email or order number" className="min-w-52 flex-1 sm:max-w-xs" />
              <UrlSelect param="state" label="Which orders" options={[{ value: "", label: "Paid" }, { value: "send", label: "Still to send" }, { value: "left", label: "Didn't finish" }, { value: "all", label: "All" }]} />
            </div>
            {orders.rows.length === 0 ? (
              <EmptyState title={filtered ? "Nothing matches" : "No orders yet"} description={filtered ? "Try another name, or look at all orders." : "Share a link to a product, or put a Buy section on a landing page."} />
            ) : (
              <>
                <Table>
                  <THead>
                    <TR>
                      <TH>Order</TH>
                      <TH className="max-sm:hidden">What</TH>
                      <TH className="text-right">Total</TH>
                      <TH />
                    </TR>
                  </THead>
                  <TBody>
                    {orders.rows.map((o) => {
                      const what = o.lines.map((l) => (l.quantity > 1 ? `${l.quantity} × ${l.name}` : l.name)).join(", ");
                      return (
                        <TR key={o.id}>
                          <TD>
                            <Link href={`/outbound/shop/orders/${o.id}`} className="font-medium hover:underline">
                              {o.name}
                            </Link>
                            <p className="text-[12.5px] text-muted-foreground">
                              {o.number ? `Order ${o.number}, ` : ""}
                              {o.renewal && "repeat payment, "}
                              {formatInTz(o.paidAt ?? o.createdAt, actor.timezone, "MMM d, h:mm a")}
                            </p>
                            <p className="text-[12.5px] text-muted-foreground sm:hidden">{what}</p>
                          </TD>
                          <TD className="max-w-80 max-sm:hidden">
                            <span className="line-clamp-2">{what}</span>
                          </TD>
                          <TD className="text-right tabular-nums">{formatMoney(o.totalCents, o.currency)}</TD>
                          <TD className="text-right">
                            <OrderBadge o={o} />
                          </TD>
                        </TR>
                      );
                    })}
                  </TBody>
                </Table>
                <Pagination page={orders.page} pageSize={orders.perPage} total={orders.total} hrefFor={(page) => `/outbound/shop?${new URLSearchParams({ tab: "orders", ...(sp.q ? { q: sp.q } : {}), ...(sp.state ? { state: sp.state } : {}), page: String(page) })}`} />
              </>
            )}
          </Card>
        </>
      )}

      {tab === "requests" && (
        <>
          {asked.open.n > 0 && (
            <p className="mb-4 text-[14.5px]">
              <strong className="font-semibold tabular-nums">{money(asked.open.cents)}</strong> still to be paid from {asked.open.n} {asked.open.n === 1 ? "request" : "requests"}.
            </p>
          )}
          <Card>
            {asked.rows.length === 0 ? (
              <EmptyState title="You haven't asked anyone for a payment" description="Open a prospect and press Ask for a payment. They get a link to pay by card, for a deposit or anything else you agreed on." action={<Link href="/outbound/prospects" className={buttonVariants({ variant: "secondary" })}>Go to prospects</Link>} />
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH>From</TH>
                    <TH className="max-sm:hidden">What for</TH>
                    <TH className="text-right">Total</TH>
                    <TH />
                    {mayAsk && <TH />}
                  </TR>
                </THead>
                <TBody>
                  {asked.rows.map((r) => (
                    <TR key={r.id}>
                      <TD>
                        <Link href={`/outbound/prospects/${r.prospectId}`} className="font-medium hover:underline">
                          {r.company}
                        </Link>
                        <p className="text-[12.5px] text-muted-foreground sm:hidden">{r.what}</p>
                        <p className="text-[12.5px] text-muted-foreground">{requestWhen(r, actor.timezone)}</p>
                      </TD>
                      <TD className="max-w-80 max-sm:hidden">
                        <span className="line-clamp-2">{r.order ? <Link href={`/outbound/shop/orders/${r.order.id}`} className="hover:underline">{r.what}</Link> : r.what}</span>
                      </TD>
                      <TD className="text-right tabular-nums">{formatMoney(r.totalCents, r.currency)}</TD>
                      <TD className="text-right">
                        <RequestBadge status={r.status} />
                      </TD>
                      {mayAsk && (
                        <TD className="w-10 text-right">
                          {r.status === "open" && <RequestMenu r={{ id: r.id, what: r.what, total: formatMoney(r.totalCents, r.currency), status: r.status, url: r.url, when: "", orderId: null }} />}
                        </TD>
                      )}
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
        </>
      )}

      {tab === "subscriptions" && (
        <>
          {subs.rows.length > 0 && (
            <p className="mb-4 text-[14.5px]">
              <strong className="font-semibold tabular-nums">{money(subs.stats.monthlyCents)}</strong> a month from {subs.stats.running} {subs.stats.running === 1 ? "subscription" : "subscriptions"}, before tax.
              {subs.stats.late > 0 && <span className="text-danger"> {subs.stats.late} {subs.stats.late === 1 ? "payment" : "payments"} didn&apos;t go through.</span>}
            </p>
          )}
          <Card>
            {subs.rows.length === 0 ? (
              <EmptyState title="Nobody subscribes yet" description="Set a product to be paid every month or year, and whoever buys it shows up here." />
            ) : (
              <Subscriptions canEdit={edit} rows={subs.rows.map((r) => ({ id: r.id, orderId: r.orderId, name: r.name, what: r.line.name, price: `${formatMoney(r.totalCents, r.currency)} a ${r.every}`, made: r.payments ? `${Math.min(r.paidCount, r.payments)} of ${r.payments} payments` : null, state: r.paidOff ? "paid_off" : r.status === "ended" ? "ended" : r.status === "late" ? "late" : r.stopping ? "stopping" : "active", day: r.status === "ended" ? r.endedAt && formatInTz(r.endedAt, actor.timezone, "MMM d, yyyy") : r.paidUntil && formatInTz(r.paidUntil, actor.timezone, "MMM d, yyyy") }))} />
            )}
          </Card>
        </>
      )}

      {tab === "products" && (
        <Card>
          {products.length === 0 ? (
            <EmptyState title="Nothing to sell yet" description="A fixed price works best: an audit, a website setup, a month of review requests." action={edit && <Link href="/outbound/shop/new" className={buttonVariants()}><Plus /> Add a product</Link>} />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Product</TH>
                  <TH className="text-right">Price</TH>
                  <TH className="text-right max-sm:hidden">Sold</TH>
                  <TH className="text-right max-sm:hidden">Left</TH>
                  <TH />
                  {edit && <TH />}
                </TR>
              </THead>
              <TBody>
                {products.map((p, i) => {
                  const kinds = p.choices.filter((c) => c.on).map((c) => ({ ...c, left: c.stock }));
                  const left = p.choices.length ? leftInAll(kinds) : p.stock;
                  return (
                  <TR key={p.id}>
                    <TD>
                      <Link href={`/outbound/shop/${p.id}`} className="font-medium hover:underline">
                        {p.name}
                      </Link>
                      {(kinds.length > 0 || (p.live && !p.listed)) && <p className="text-[12.5px] text-muted-foreground">{[kinds.length ? `${kinds.length} ${kinds.length === 1 ? "choice" : "choices"}` : null, p.live && !p.listed ? "only by link" : null].filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase())}</p>}
                    </TD>
                    <TD className="text-right tabular-nums">
                      {pricesDiffer({ choices: kinds }) && "From "}
                      {money(p.priceCents)}
                      {p.every && <span className="block text-[12.5px] text-muted-foreground">{repeatWords(p as Repeat)}</span>}
                    </TD>
                    <TD className="text-right tabular-nums max-sm:hidden">{p.sold}</TD>
                    <TD className="text-right tabular-nums max-sm:hidden">{left ?? "–"}</TD>
                    <TD className="text-right">
                      <Badge tone={!p.live ? "neutral" : left === 0 ? "warning" : "success"}>{!p.live ? "Off sale" : left === 0 ? "Sold out" : "On sale"}</Badge>
                    </TD>
                    {edit && (
                      <TD className="w-10 text-right">
                        <ProductMenu id={p.id} name={p.name} live={p.live} first={i === 0} last={i === products.length - 1} link={`${base}/shop/${shop.slug}/${p.slug}`} />
                      </TD>
                    )}
                  </TR>
                  );
                })}
              </TBody>
            </Table>
          )}
        </Card>
      )}

      {tab === "coupons" && <Coupons canEdit={edit} currency={currency} coupons={coupons} products={products.map((p) => ({ id: p.id, name: p.name }))} />}
    </>
  );
}

function OrderBadge({ o }: { o: { status: string; problem: string | null; needsSending: boolean; refundedCents: number; totalCents: number } }) {
  if (o.problem) return <Badge tone="danger">Look at this</Badge>;
  if (o.status === "left") return <Badge tone="neutral">Didn&apos;t finish</Badge>;
  if (o.status === "pending") return <Badge tone="info">Paying</Badge>;
  if (o.refundedCents > 0) return <Badge tone="neutral">{o.refundedCents >= o.totalCents ? "Refunded" : "Partly refunded"}</Badge>;
  return o.needsSending ? <Badge tone="warning">To send</Badge> : <Badge tone="success">Paid</Badge>;
}
