import type { CSSProperties } from "react";
import { fillCompany, moneyParts, shade } from "@/lib/gift-certificates";

/** Everything a certificate shows. Built on the server from the business's settings and the certificate row. */
export type CertificateView = {
  company: string;
  logoUrl: string | null;
  tagline: string;
  website: string | null;
  phone: string | null;
  location: string | null;
  code: string;
  valueCents: number | null;
  remainingCents?: number | null;
  currency: string;
  issued: string | null;
  toName: string;
  fromName: string;
  showNames: boolean;
  message: string;
  color: string;
  headline: string;
  goodToward: string;
  services: string;
  terms: string;
  bookLine: string;
  signatureLine: boolean;
  qrSvg: string | null;
  void?: boolean;
};

/**
 * One side of a certificate, drawn at any size. Every length is a share of the certificate's own width (cqw),
 * so it looks the same in the editor, on a phone, in an email page and on paper.
 */
export function CertificateSide({ side, c, className }: { side: "front" | "back"; c: CertificateView; className?: string }) {
  const box: CSSProperties = { containerType: "inline-size", aspectRatio: "2.2 / 1", width: "100%", position: "relative", overflow: "hidden", fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif" };
  return (
    <div className={className} style={box} data-side={side}>
      {side === "front" ? <Front c={c} /> : <Back c={c} />}
      {c.void && (
        <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "rgba(255,255,255,.55)" }}>
          <span style={{ fontSize: "9cqw", fontWeight: 800, letterSpacing: ".3em", color: "#b42318", border: "0.6cqw solid #b42318", padding: "1cqw 3cqw", transform: "rotate(-12deg)" }}>VOID</span>
        </div>
      )}
    </div>
  );
}

function Logo({ c, size, onDark }: { c: CertificateView; size: string; onDark: boolean }) {
  if (c.logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={c.logoUrl} alt="" style={{ width: size, height: size, objectFit: "contain", display: "block" }} />;
  }
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", display: "grid", placeItems: "center", background: onDark ? "rgba(255,255,255,.14)" : c.color, color: "#fff", fontWeight: 800, fontSize: `calc(${size} * .45)` }}>
      {(c.company.trim()[0] ?? "G").toUpperCase()}
    </div>
  );
}

function Front({ c }: { c: CertificateView }) {
  const { symbol, amount } = moneyParts(c.valueCents, c.currency);
  const light = shade(c.color, 0.62);
  return (
    <div style={{ position: "absolute", inset: 0, color: "#fff", background: `linear-gradient(135deg, ${shade(c.color, 0.06)} 0%, ${c.color} 45%, ${shade(c.color, -0.45)} 100%)` }}>
      <div style={{ position: "absolute", inset: 0, background: "linear-gradient(105deg, transparent 58%, rgba(255,255,255,.07) 64%, transparent 72%)" }} />
      <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: "40%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "1.6cqw", padding: "0 3cqw" }}>
        <Logo c={c} size="21cqw" onDark />
        <div style={{ fontWeight: 800, fontSize: "2.5cqw", letterSpacing: ".16em", textTransform: "uppercase", textAlign: "center", lineHeight: 1.15 }}>{c.company}</div>
        {c.tagline && <div style={{ fontSize: "1.45cqw", letterSpacing: ".08em", textTransform: "uppercase", textAlign: "center", color: light, lineHeight: 1.35, maxWidth: "26cqw" }}>{c.tagline}</div>}
      </div>
      <div style={{ position: "absolute", left: "40%", top: "8%", bottom: "8%", width: ".15cqw", background: "rgba(255,255,255,.28)" }} />
      <div style={{ position: "absolute", left: "44%", right: "4.5%", top: "8%", bottom: "8%", display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: "2.5cqw", letterSpacing: ".3em", textTransform: "uppercase", fontWeight: 600, color: light }}>{c.headline}</div>
        <div style={{ display: "flex", alignItems: "flex-start", lineHeight: 1, marginTop: "1.2cqw" }}>
          <span style={{ fontSize: "6.4cqw", fontWeight: 800, marginTop: "1cqw", marginRight: ".3cqw" }}>{symbol}</span>
          <span style={{ fontSize: amount.length > 5 ? "12cqw" : "15cqw", fontWeight: 800, letterSpacing: "-.02em" }}>{amount}</span>
        </div>
        <div style={{ fontSize: "2.3cqw", marginTop: "1.3cqw" }}>{fillCompany(c.goodToward, c.company)}</div>
        {c.showNames && (c.toName || c.fromName) && (
          <div style={{ fontSize: "1.9cqw", marginTop: ".8cqw", color: light }}>
            {c.toName && <>For {c.toName}</>}
            {c.toName && c.fromName && " · "}
            {c.fromName && <>From {c.fromName}</>}
          </div>
        )}
        {c.message && <div style={{ fontSize: "1.8cqw", fontStyle: "italic", marginTop: ".7cqw", color: light, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>“{c.message}”</div>}
        <div style={{ marginTop: "auto" }}>
          {c.services && <div style={{ fontSize: "1.55cqw", letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 600, color: light, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", paddingBottom: "1.2cqw", borderBottom: ".15cqw solid rgba(255,255,255,.3)" }}>{c.services}</div>}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: "1.3cqw" }}>
            <div style={{ fontWeight: 700, fontSize: "2.4cqw" }}>{c.website ?? ""}</div>
            <div style={{ display: "flex", alignItems: "center", gap: ".8cqw", padding: ".7cqw 1.5cqw", borderRadius: "1cqw", border: ".15cqw solid rgba(255,255,255,.4)", background: "rgba(255,255,255,.12)" }}>
              <span style={{ fontSize: "1.1cqw", letterSpacing: ".18em", color: light }}>NO.</span>
              <span style={{ fontSize: "1.9cqw", fontWeight: 700, letterSpacing: ".08em", fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" }}>{c.code}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Back({ c }: { c: CertificateView }) {
  const { symbol, amount } = moneyParts(c.valueCents, c.currency);
  const ink = shade(c.color, -0.35);
  const row = (k: string, v: string, mono = false) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: "1cqw", padding: ".85cqw 0", borderBottom: ".15cqw solid #d6e0ea", fontSize: "1.55cqw" }}>
      <span style={{ color: "#5b6b7c" }}>{k}</span>
      <span style={{ fontWeight: 700, color: ink, fontFamily: mono ? "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" : undefined, textAlign: "right" }}>{v}</span>
    </div>
  );
  const step = (n: number) => (
    <span style={{ flex: "none", width: "2.8cqw", height: "2.8cqw", borderRadius: "50%", background: ink, color: "#fff", display: "grid", placeItems: "center", fontSize: "1.55cqw", fontWeight: 700 }}>{n}</span>
  );
  return (
    <div style={{ position: "absolute", inset: 0, background: "#fff", color: "#1c2733" }}>
      <div style={{ position: "absolute", inset: "2.2%", border: ".2cqw solid " + ink, borderRadius: "1.6cqw" }} />
      <div style={{ position: "absolute", left: "5%", top: "10%", bottom: "9%", width: "56%", display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: "2.1cqw", letterSpacing: ".26em", textTransform: "uppercase", fontWeight: 700, color: ink }}>How to use it</div>
        <div style={{ display: "flex", gap: "1.3cqw", marginTop: "1.7cqw", alignItems: "flex-start" }}>
          {step(1)}
          <div style={{ fontSize: "1.9cqw", lineHeight: 1.3 }}>
            {c.bookLine}
            {c.phone && <div style={{ fontSize: "3cqw", fontWeight: 800, color: ink, marginTop: ".2cqw" }}>{c.phone}</div>}
          </div>
        </div>
        <div style={{ display: "flex", gap: "1.3cqw", marginTop: "1.5cqw", alignItems: "center", fontSize: "1.9cqw" }}>
          {step(2)}
          <span>
            Tell us the <b>certificate number</b> when you book.
          </span>
        </div>
        <div style={{ display: "flex", gap: "1.3cqw", marginTop: "1.5cqw", alignItems: "flex-start", fontSize: "1.9cqw", lineHeight: 1.3 }}>
          {step(3)}
          <span>Show this to your technician on the day. We take the value off your bill.</span>
        </div>
        <div style={{ marginTop: "auto", display: "flex", alignItems: "center", gap: "1.6cqw" }}>
          {c.qrSvg && <div style={{ width: "11cqw", height: "11cqw", flex: "none" }} dangerouslySetInnerHTML={{ __html: c.qrSvg }} />}
          <div>
            {c.website && <div style={{ fontWeight: 800, fontSize: "2.3cqw", color: ink }}>{c.website}</div>}
            {c.qrSvg && <div style={{ fontSize: "1.4cqw", color: "#5b6b7c", marginTop: ".3cqw" }}>Scan to see our services and past work</div>}
          </div>
        </div>
        <div style={{ fontSize: "1.3cqw", color: "#5b6b7c", marginTop: "1.2cqw" }}>{c.terms}</div>
      </div>
      <div style={{ position: "absolute", left: "63%", top: "12%", bottom: "12%", width: ".15cqw", background: "#d6e0ea" }} />
      <div style={{ position: "absolute", left: "66%", right: "5.5%", top: "9%", bottom: "9%", display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: ".7cqw" }}>
          <Logo c={c} size="8cqw" onDark={false} />
          <div style={{ fontWeight: 800, fontSize: "2cqw", letterSpacing: ".14em", textTransform: "uppercase", color: ink, textAlign: "center" }}>{c.company}</div>
          {c.tagline && <div style={{ fontSize: "1.1cqw", letterSpacing: ".05em", textTransform: "uppercase", color: ink, textAlign: "center", lineHeight: 1.3 }}>“{c.tagline}”</div>}
        </div>
        <div style={{ marginTop: "1.4cqw" }}>
          {row("Certificate no.", c.code, true)}
          {row("Value", `${symbol}${amount}${c.valueCents != null && c.valueCents % 100 === 0 ? ".00" : ""}`)}
          {c.issued && row("Issued", c.issued)}
          {c.location && row("Based in", c.location)}
        </div>
        {c.signatureLine && (
          <div style={{ marginTop: "auto", borderTop: ".25cqw solid " + ink, paddingTop: ".6cqw", fontSize: "1.1cqw", letterSpacing: ".18em", textTransform: "uppercase", color: "#5b6b7c" }}>Authorized by</div>
        )}
      </div>
    </div>
  );
}
