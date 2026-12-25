import type { CSSProperties, ReactNode } from "react";
import { pageTokens, showsForm, videoEmbed, type Block, type PageField, type PageStyle, type ShownResult } from "@/lib/landing-pages";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { HEADLINE } from "./fonts";
import { Countdown } from "./countdown";
import { PageFormView } from "./page-form";
import { BuyNow, type FormProduct, type FormTill } from "@/components/shop/order-form";

export type ViewData = { kind: "page" | "form"; name: string; slug: string; blocks: Block[]; form: { fields: PageField[]; button: string; consent: string }; style: PageStyle; org: { name: string; phone: string | null; logoUrl: string | null; timezone: string }; /** What its buy sections sell. */ sells?: { till: FormTill; products: FormProduct[] } | null };

const pic = (id: string) => `/api/page-image/${id}`;
const wrap = "mx-auto w-full max-w-[1080px] px-5 @3xl:px-8";

/**
 * A landing page as visitors see it. The editor draws the same component, so there is only one truth about how it
 * looks. Sizes follow the width of the box it's in, which is how the editor can show a phone.
 */
export function PageView({ page, booking, preview, shown }: { page: ViewData; /** In the editor: a quiz result to look at in place of the questions. */ shown?: ShownResult | null; booking?: (id: string) => ReactNode; preview?: boolean }) {
  const h = HEADLINE[page.style.type];
  const heading = (text: string, more?: string) => text && <h2 className={cn(h.face, h.head, "max-w-[24ch] text-balance", more)}>{text}</h2>;
  const form = (uid: string) => <PageFormView slug={page.slug} name={page.name} form={page.form} orgName={page.org.name} uid={uid} preview={preview} face={page.kind === "page" ? h.face : undefined} shown={shown} />;
  const target = page.blocks.some((b) => b.type === "booking") && !showsForm(page.blocks) ? "#book" : showsForm(page.blocks) ? "#form" : page.blocks.some((b) => b.type === "buy") ? "#buy" : null;
  const go = "inline-flex h-12 items-center justify-center rounded-md px-6 text-[16px] font-medium";
  const tokens = pageTokens(page.style) as CSSProperties;

  if (page.kind === "form")
    return (
      <div style={tokens} className="@container bg-background p-5 text-foreground">
        <div className="mx-auto max-w-lg">{form("f")}</div>
      </div>
    );

  const draw = (b: Block) => {
    switch (b.type) {
      case "hero": {
        const color = page.style.look === "color";
        const two = b.side === "form" || (b.side === "image" && b.image);
        const button = b.button && target && b.side !== "form";
        return (
          <section className={color ? "bg-[var(--page-accent)] text-[var(--page-on-accent)]" : undefined}>
            <div className={cn(wrap, "grid gap-10 pb-14 pt-8 @3xl:pb-20 @3xl:pt-14", two && "@3xl:grid-cols-[1.15fr_1fr] @3xl:items-center @3xl:gap-14")}>
              <div>
                <h1 className={cn(h.face, h.hero, "text-balance", !two && "max-w-[18ch]")}>{b.heading}</h1>
                {b.sub && <p className={cn("mt-5 max-w-[46ch] whitespace-pre-wrap text-[17px] leading-relaxed @3xl:text-[19px]", color ? "opacity-90" : "text-muted-foreground")}>{b.sub}</p>}
                {button && (
                  <a href={target} className={cn(go, "mt-8", color ? "bg-[var(--page-on-accent)] text-[var(--page-accent)]" : "bg-primary text-primary-foreground")}>
                    {b.button}
                  </a>
                )}
              </div>
              {b.side === "form" && (
                <div id="form" className="scroll-mt-6 rounded-lg border border-border bg-surface p-5 text-foreground @3xl:p-7">
                  {form("h")}
                </div>
              )}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {b.side === "image" && b.image && <img src={pic(b.image)} alt={b.alt} className="aspect-[4/3] w-full rounded-lg object-cover" />}
            </div>
          </section>
        );
      }
      case "text":
        return (
          <section className={cn(wrap, "py-10 @3xl:py-14")}>
            {heading(b.heading, "mb-4")}
            <p className="max-w-[62ch] whitespace-pre-wrap text-[17px] leading-[1.65]">{b.body}</p>
          </section>
        );
      case "points":
        return (
          <section className={cn(wrap, "grid gap-6 py-10 @3xl:grid-cols-[1fr_1.7fr] @3xl:gap-14 @3xl:py-14")}>
            <div>{heading(b.heading)}</div>
            <dl className="divide-y divide-border border-y border-border">
              {b.items.filter((i) => i.title).map((i, n) => (
                <div key={n} className="grid gap-1 py-5 @3xl:grid-cols-[1fr_1.5fr] @3xl:gap-8">
                  <dt className="text-[17px] font-semibold leading-snug">{i.title}</dt>
                  <dd className="text-[16px] leading-relaxed text-muted-foreground">{i.body}</dd>
                </div>
              ))}
            </dl>
          </section>
        );
      case "steps":
        return (
          <section className="bg-surface-2">
            <div className={cn(wrap, "py-12 @3xl:py-16")}>
              {heading(b.heading, "mb-8")}
              <ol className="grid gap-7 @3xl:auto-cols-fr @3xl:grid-flow-col @3xl:gap-10">
                {b.items.filter((i) => i.title).map((i, n) => (
                  <li key={n} className="grid grid-cols-[auto_1fr] gap-x-4 @3xl:block">
                    <span aria-hidden className={cn(h.face, "row-span-2 text-[34px] leading-none text-[var(--page-ink)] @3xl:mb-4 @3xl:block @3xl:text-[44px]")}>
                      {n + 1}
                    </span>
                    <p className="text-[17px] font-semibold leading-snug">{i.title}</p>
                    <p className="mt-1 text-[16px] leading-relaxed text-muted-foreground">{i.body}</p>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        );
      case "quote":
        return (
          <figure className={cn(wrap, "py-12 @3xl:py-16")}>
            <blockquote className="max-w-[34ch] text-balance text-[24px] font-medium leading-snug @3xl:text-[32px]">“{b.body}”</blockquote>
            <figcaption className="mt-5 text-[15.5px]">
              <span className="font-semibold">{b.name}</span>
              {b.role && <span className="block text-muted-foreground">{b.role}</span>}
            </figcaption>
          </figure>
        );
      case "faq":
        return (
          <section className={cn(wrap, "grid gap-6 py-10 @3xl:grid-cols-[1fr_1.7fr] @3xl:gap-14 @3xl:py-14")}>
            <div>{heading(b.heading)}</div>
            <div className="divide-y divide-border border-y border-border">
              {b.items.filter((i) => i.title).map((i, n) => (
                <details key={n} className="group py-4">
                  <summary className="flex cursor-pointer list-none items-start justify-between gap-4 text-[17px] font-semibold leading-snug [&::-webkit-details-marker]:hidden">
                    {i.title}
                    <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rotate-45 border-b-2 border-r-2 border-current transition-transform duration-150 group-open:-rotate-[135deg] motion-reduce:transition-none" />
                  </summary>
                  <p className="mt-2 max-w-[62ch] whitespace-pre-wrap text-[16px] leading-relaxed text-muted-foreground">{i.body}</p>
                </details>
              ))}
            </div>
          </section>
        );
      case "image":
        return b.image ? (
          <figure className={cn(wrap, "py-8 @3xl:py-10")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pic(b.image)} alt={b.alt} loading="lazy" className="max-h-[640px] w-full rounded-lg object-cover" />
            {b.caption && <figcaption className="mt-2.5 text-[14.5px] text-muted-foreground">{b.caption}</figcaption>}
          </figure>
        ) : null;
      case "video": {
        const src = videoEmbed(b.url);
        return src ? (
          <section className={cn(wrap, "py-8 @3xl:py-10")}>
            <iframe src={src} title={b.title || "Video"} loading="lazy" allow="fullscreen; picture-in-picture; encrypted-media" referrerPolicy="strict-origin-when-cross-origin" className="aspect-video w-full rounded-lg border-0 bg-surface-2" />
          </section>
        ) : null;
      }
      case "form":
        return (
          <section id="form" className="scroll-mt-6 bg-surface-2">
            <div className={cn(wrap, "grid gap-8 py-12 @3xl:grid-cols-[1fr_1.15fr] @3xl:gap-14 @3xl:py-16")}>
              <div>
                {heading(b.heading)}
                {b.body && <p className="mt-3 max-w-[44ch] whitespace-pre-wrap text-[16.5px] leading-relaxed text-muted-foreground">{b.body}</p>}
              </div>
              <div className="rounded-lg border border-border bg-surface p-5 @3xl:p-7">{form(b.id)}</div>
            </div>
          </section>
        );
      case "booking":
        return (
          <section id="book" className={cn(wrap, "scroll-mt-6 py-10 @3xl:py-14")}>
            {heading(b.heading, "mb-6")}
            <div className="max-w-3xl">{booking?.(b.bookingId) ?? <p className="rounded-lg border border-dashed border-border-strong px-5 py-10 text-center text-[15px] text-muted-foreground">{b.bookingId ? "Your free times show here." : "Choose a booking page."}</p>}</div>
          </section>
        );
      case "buy": {
        const p = page.sells?.products.find((x) => x.id === b.productId);
        return (
          <section id={page.blocks.find((x) => x.type === "buy")?.id === b.id ? "buy" : undefined} className="scroll-mt-6 bg-surface-2">
            <div className={cn(wrap, "grid gap-8 py-12 @3xl:grid-cols-[1fr_1.15fr] @3xl:gap-14 @3xl:py-16")}>
              <div>
                {heading(b.heading || (p?.name ?? ""))}
                {b.body && <p className="mt-3 max-w-[44ch] whitespace-pre-wrap text-[16.5px] leading-relaxed text-muted-foreground">{b.body}</p>}
              </div>
              <div className="rounded-lg border border-border bg-surface p-5 @3xl:p-7">
                {page.sells && p ? (
                  <BuyNow till={page.sells.till} products={page.sells.products} productId={b.productId} orgName={page.org.name} back={`/l/${page.slug}`} uid={b.id} preview={preview} />
                ) : (
                  <p className="text-[16px] text-muted-foreground">{!preview ? "This isn't for sale right now." : b.productId ? "This product is off sale, so nobody can buy it here." : "Choose what you're selling."}</p>
                )}
              </div>
            </div>
          </section>
        );
      }
      case "countdown":
        return b.until ? <Countdown until={b.until} timezone={page.org.timezone} done={b.done} face={h.face} heading={heading(b.heading)} className={cn(wrap, "py-10 @3xl:py-14")} preview={preview} /> : null;
      case "button":
        return b.url ? (
          <section className={cn(wrap, "py-6")}>
            <a href={b.url} rel="noopener" className={cn(go, "bg-primary text-primary-foreground")}>
              {b.label}
            </a>
          </section>
        ) : null;
    }
  };

  const onColor = page.style.look === "color" && page.blocks[0]?.type === "hero";
  return (
    <div style={tokens} className="@container min-h-full bg-background text-foreground">
      <header className={onColor ? "bg-[var(--page-accent)] text-[var(--page-on-accent)]" : undefined}>
        <div className={cn(wrap, "flex items-center justify-between gap-4 py-5")}>
          <div className="flex min-w-0 items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {page.org.logoUrl && <img src={page.org.logoUrl} alt="" className="size-9 shrink-0 rounded-md bg-white object-contain" />}
            <p className="truncate text-[16px] font-semibold">{page.org.name}</p>
          </div>
          {page.org.phone && (
            <a href={`tel:+1${page.org.phone}`} className="shrink-0 py-2 text-[15.5px] font-medium tabular-nums underline-offset-4 hover:underline">
              {formatPhone(page.org.phone)}
            </a>
          )}
        </div>
      </header>
      <main>
        {page.blocks.map((b) => (
          <div key={b.id} data-block={b.id}>
            {draw(b)}
          </div>
        ))}
      </main>
      <footer className={cn(wrap, "mt-6 border-t border-border py-8 text-[14px] text-muted-foreground")}>{[page.org.name, page.org.phone ? formatPhone(page.org.phone) : null].filter(Boolean).join(", ")}</footer>
    </div>
  );
}
