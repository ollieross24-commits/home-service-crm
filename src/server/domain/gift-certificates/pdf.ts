import "server-only";
import QRCode from "qrcode";
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { backInk, fillCompany, frontPalette, moneyLine, moneyParts, stepParts } from "@/lib/gift-certificates";
import type { CertificateView } from "@/components/gift-certificates/certificate-art";

const hex = (h: string, a = 1) => {
  const n = parseInt(h.slice(1), 16);
  return { c: rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255), a };
};
// Standard PDF fonts only know Latin-1; anything else (curly quotes, emoji) is swapped so a name never breaks the file.
const clean = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[^\x20-\x7E\u00A0-\u00FF]/g, "?");

/**
 * The same certificate as the on-screen design, as a two-page PDF (front, back) on landscape letter with crop marks.
 * Drawn directly, so it needs no browser. Lengths follow the artwork: 1 unit is 1% of the certificate's width.
 */
export async function certificatePdf(c: CertificateView, opts: { logo?: { data: Buffer; type: string } | null; signature?: { data: Buffer; type: string } | null } = {}): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const serif = c.font === "serif";
  const reg = await pdf.embedFont(serif ? StandardFonts.TimesRoman : StandardFonts.Helvetica);
  const bold = await pdf.embedFont(serif ? StandardFonts.TimesRomanBold : StandardFonts.HelveticaBold);
  const mono = await pdf.embedFont(StandardFonts.CourierBold);
  let logo: PDFImage | null = null;
  try {
    if (opts.logo?.type === "image/png") logo = await pdf.embedPng(opts.logo.data);
    else if (opts.logo?.type === "image/jpeg") logo = await pdf.embedJpg(opts.logo.data);
  } catch {
    logo = null;
  }
  let sig: PDFImage | null = null;
  try {
    if (opts.signature?.type === "image/png") sig = await pdf.embedPng(opts.signature.data);
    else if (opts.signature?.type === "image/jpeg") sig = await pdf.embedJpg(opts.signature.data);
  } catch {
    sig = null;
  }
  const W = 576; // 8 inches
  const u = W / 100;
  const H = W / 2.2;
  const qr = c.qrUrl ? QRCode.create(c.qrUrl, { errorCorrectionLevel: "M" }).modules : null;
  const P = frontPalette(c);

  for (const side of ["front", "back"] as const) {
    const page = pdf.addPage([792, 612]);
    const x0 = (792 - W) / 2;
    const y0 = (612 - H) / 2; // bottom of the card
    const top = y0 + H;
    // Helpers in "top-left, units" space.
    const X = (x: number) => x0 + x * u;
    const Y = (y: number) => top - y * u;
    const rect = (x: number, y: number, w: number, h: number, col: ReturnType<typeof hex>, extra: { border?: ReturnType<typeof hex>; bw?: number } = {}) =>
      page.drawRectangle({ x: X(x), y: Y(y + h), width: w * u, height: h * u, color: col.c, opacity: col.a, borderColor: extra.border?.c, borderWidth: extra.bw ? extra.bw * u : undefined, borderOpacity: extra.border?.a });
    const width = (t: string, size: number, f: PDFFont, sp = 0) => f.widthOfTextAtSize(t, size * u) + sp * u * Math.max(0, t.length - 1);
    const text = (t: string, x: number, y: number, size: number, f: PDFFont, col: ReturnType<typeof hex>, o: { sp?: number; align?: "left" | "center" | "right" } = {}) => {
      t = clean(t);
      const w = width(t, size, f, o.sp ?? 0);
      let px = X(x);
      if (o.align === "center") px -= w / 2;
      if (o.align === "right") px -= w;
      const py = Y(y) - size * u * 0.8; // y is the top of the line
      if (!o.sp) return page.drawText(t, { x: px, y: py, size: size * u, font: f, color: col.c, opacity: col.a });
      for (const ch of t) {
        page.drawText(ch, { x: px, y: py, size: size * u, font: f, color: col.c, opacity: col.a });
        px += f.widthOfTextAtSize(ch, size * u) + o.sp * u;
      }
    };
    const logoAt = (cx: number, cy: number, size: number, onDark: boolean) => {
      if (c.hideLogo) return;
      if (logo) {
        const r = Math.min(size / logo.width, size / logo.height) * 1; // fit inside a square of `size` units
        const sc = (size * u) / Math.max(logo.width, logo.height);
        void r;
        page.drawImage(logo, { x: X(cx) - (logo.width * sc) / 2, y: Y(cy) - (logo.height * sc) / 2, width: logo.width * sc, height: logo.height * sc });
      } else {
        page.drawCircle({ x: X(cx), y: Y(cy), size: (size * u) / 2, color: (onDark ? hex(P.ink) : hex(c.color)).c, opacity: onDark ? 0.16 : 1 });
        const ch = (c.company.trim()[0] ?? "G").toUpperCase();
        text(ch, cx, cy - size * 0.28, size * 0.5, bold, onDark ? hex(P.ink) : hex("#ffffff"), { align: "center" });
      }
    };
    const WHITE = hex(P.ink);
    const light = hex(P.soft);
    const rule28 = hex(P.ink, 0.28);
    const { symbol, amount } = moneyParts(c.valueCents, c.currency);

    const Hu = H / u;
    // Breaks text into lines no wider than `max` units.
    const lines = (t: string, size: number, f: PDFFont, max: number, sp = 0) => {
      const out: string[] = [];
      let cur = "";
      for (const w of clean(t).split(/\s+/)) {
        const tryLine = cur ? `${cur} ${w}` : w;
        if (cur && width(tryLine, size, f, sp) / u > max) {
          out.push(cur);
          cur = w;
        } else cur = tryLine;
      }
      if (cur) out.push(cur);
      return out.slice(0, 3);
    };
    if (side === "front") {
      // Gradient: thin slices from light-left to dark-right.
      const slices = 48;
      const a = [P.start, P.mid, P.end].map((h) => parseInt(h.slice(1), 16));
      const mix = (t: number) => {
        const seg = t < 0.45 ? [a[0], a[1], t / 0.45] : [a[1], a[2], (t - 0.45) / 0.55];
        const ch = (s: number) => Math.round(((seg[0] >> s) & 255) * (1 - seg[2]) + ((seg[1] >> s) & 255) * seg[2]);
        return rgb(ch(16) / 255, ch(8) / 255, ch(0) / 255);
      };
      for (let i = 0; i < slices; i++) page.drawRectangle({ x: x0 + (W / slices) * i, y: y0, width: W / slices + 0.6, height: H, color: mix(i / (slices - 1)) });
      logoAt(20, Hu / 2 - 6, 21, true);
      const nameY = Hu / 2 + 6.5;
      text(c.company.toUpperCase(), 20, nameY, 2.5, bold, WHITE, { sp: 0.4, align: "center" });
      lines(c.tagline.toUpperCase(), 1.45, reg, 28, 0.12).forEach((l, i) => text(l, 20, nameY + 4 + i * 2, 1.45, reg, light, { sp: 0.12, align: "center" }));
      rect(40, Hu * 0.08, 0.15, Hu * 0.84, rule28);
      const left = 44;
      const topY = Hu * 0.08;
      text(c.headline.toUpperCase(), left, topY, 2.5, bold, light, { sp: 0.75 });
      const big = amount.length > 5 ? 12 : 15;
      text(symbol, left, topY + 5.2, 6.4, bold, WHITE);
      text(amount, left + width(symbol, 6.4, bold) / u + 0.6, topY + 4.2, big, bold, WHITE);
      text(fillCompany(c.goodToward, c.company), left, topY + 20.5, 2.3, reg, WHITE);
      let ny = topY + 24.2;
      if (c.showNames && (c.toName || c.fromName)) {
        text([c.toName && `For ${c.toName}`, c.fromName && `From ${c.fromName}`].filter(Boolean).join("  -  "), left, ny, 1.9, reg, light);
        ny += 2.9;
      }
      if (c.valueCents != null && c.remainingCents != null && c.remainingCents < c.valueCents) {
        text(`Balance now ${moneyLine(c.remainingCents, c.currency)}`, left, ny, 2, bold, WHITE);
        ny += 3.1;
      }
      if (c.message) text(`"${c.message.slice(0, 80)}"`, left, ny, 1.8, reg, light);
      const bottom = Hu * 0.92;
      if (c.services) {
        const svc = c.services.toUpperCase().slice(0, 78);
        let fs = 1.55;
        while (fs > 1 && width(svc, fs, bold, fs * 0.16) / u > 51.5) fs -= 0.05;
        text(svc, left, bottom - 8.4, fs, bold, light, { sp: fs * 0.16 });
        rect(left, bottom - 5.3, 51.5, 0.15, rule28);
      }
      if (c.showWebsite) text(c.website ?? "", left, bottom - 3.7, 2.4, bold, WHITE);
      const pillW = width(c.code, 1.9, mono, 0.15) / u + 9;
      const px = 95.5 - pillW;
      rect(px, bottom - 4.4, pillW, 4.4, hex(P.ink, 0.12), { border: hex(P.ink, 0.4), bw: 0.15 });
      text("NO.", px + 1.4, bottom - 2.9, 1.1, reg, light, { sp: 0.2 });
      text(c.code, px + 4.8, bottom - 3.3, 1.9, mono, WHITE, { sp: 0.15 });
    } else {
      const ink = hex(backInk(c));
      const grey = hex("#5b6b7c");
      const rule = hex("#d6e0ea");
      const body = hex("#1c2733");
      rect(2.2, 1, 95.6, Hu - 2, hex("#ffffff"), { border: ink, bw: 0.2 });
      text("HOW TO USE IT", 5, Hu * 0.1, 2.1, bold, ink, { sp: 0.55 });
      const step = (n: number, y: number) => {
        page.drawCircle({ x: X(6.4), y: Y(y + 1.4), size: 1.4 * u, color: ink.c });
        text(String(n), 6.4, y + 0.45, 1.55, bold, hex("#ffffff"), { align: "center" });
      };
      step(1, 8.7);
      text(c.bookLine, 9, 8.7, 1.9, reg, body);
      if (c.phone) text(c.phone, 9, 11.5, 3, bold, ink);
      // Step text may have **bold** parts and wrap onto more lines; each word is drawn in its own weight.
      const rich = (src: string, x: number, y: number, size: number, max: number) => {
        const words: { w: string; b: boolean }[] = [];
        for (const part of stepParts(src)) for (const w of clean(part.t).split(/\s+/).filter(Boolean)) words.push({ w, b: part.bold });
        const rows: { w: string; b: boolean }[][] = [[]];
        let rowW = 0;
        const sp = width(" ", size, reg) / u;
        for (const w of words) {
          const ww = width(w.w, size, w.b ? bold : reg) / u;
          if (rows[rows.length - 1].length && rowW + sp + ww > max) {
            rows.push([]);
            rowW = 0;
          }
          rowW += (rows[rows.length - 1].length ? sp : 0) + ww;
          rows[rows.length - 1].push(w);
        }
        rows.slice(0, 3).forEach((row, i) => {
          let cx2 = x;
          for (const w of row) {
            text(w.w, cx2, y + i * 2.6, size, w.b ? bold : reg, body);
            cx2 += width(w.w, size, w.b ? bold : reg) / u + sp;
          }
        });
        return Math.min(rows.length, 3);
      };
      step(2, 16.6);
      const n2 = rich(c.step2, 9, 17, 1.9, 50);
      const y3 = 17 + (n2 - 1) * 2.6 + 4;
      step(3, y3 - 0.4);
      rich(c.step3, 9, y3, 1.9, 50);
      const termsY = Hu * 0.91 - 1.7;
      if (qr) {
        const n = qr.size;
        const cell = 11 / n;
        const qy = termsY - 1.2 - 11;
        for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) if (qr.get(r, q)) rect(5 + q * cell, qy + r * cell, cell + 0.02, cell + 0.02, body);
        if (c.website && c.showWebsite) text(c.website, 18, qy + 3.3, 2.3, bold, ink);
        text(c.qrCaption, 18, qy + 6.3, 1.4, reg, grey);
      } else if (c.website && c.showWebsite) text(c.website, 5, termsY - 5, 2.3, bold, ink);
      text(c.terms, 5, termsY, 1.3, reg, grey);
      rect(63, Hu * 0.12, 0.15, Hu * 0.76, rule);
      const cx = 80.25;
      logoAt(cx, Hu * 0.09 + 4, 8, false);
      text(c.company.toUpperCase(), cx, Hu * 0.09 + 8.7, 2, bold, ink, { sp: 0.28, align: "center" });
      const ty = Hu * 0.09 + 11.8;
      if (c.tagline) lines(`"${c.tagline.toUpperCase()}"`, 1.1, reg, 26, 0.05).forEach((l, i) => text(l, cx, ty + i * 1.5, 1.1, reg, ink, { align: "center", sp: 0.05 }));
      let ry = ty + 5.4;
      const row = (k: string, v: string, m = false) => {
        text(k, 66, ry, 1.55, reg, grey);
        text(v, 94.5, ry, 1.55, m ? mono : bold, ink, { align: "right" });
        rect(66, ry + 2.5, 28.5, 0.15, rule);
        ry += 3.4;
      };
      row("Certificate no.", c.code, true);
      row("Value", moneyLine(c.valueCents, c.currency));
      if (c.valueCents != null && c.remainingCents != null && c.remainingCents < c.valueCents) row("Balance", moneyLine(c.remainingCents, c.currency));
      if (c.issued) row("Issued", c.issued);
      // A signature takes the room the "Based in" line would use.
      if (c.location && !(c.signatureLine && sig)) row("Based in", c.location);
      if (c.signatureLine) {
        const lineY = Hu * 0.91 - 3.4;
        if (sig) {
          const maxW = 22;
          const maxH = 4.1;
          const k = Math.min(maxW / sig.width, maxH / sig.height);
          const w = sig.width * k;
          const h = sig.height * k;
          page.drawImage(sig, { x: X(67), y: Y(lineY) + 0.5 * u, width: w * u, height: h * u });
        }
        rect(66, lineY, 28.5, 0.25, ink);
        const authLabel = "AUTHORIZED BY";
        text(authLabel, 66, Hu * 0.91 - 2.5, 1.1, reg, grey, { sp: 0.2 });
        if (c.signerName) text(c.signerName, 66 + width(authLabel, 1.1, reg, 0.2) / u + 0.8, Hu * 0.91 - 2.5, 1.1, reg, grey);
      }
    }
    cropMarks(page, x0, y0, W, H);
    if (c.void) {
      page.drawText("VOID", { x: x0 + W / 2 - 90, y: y0 + H / 2 - 20, size: 80, font: bold, color: rgb(0.7, 0.14, 0.09), opacity: 0.5, rotate: degrees(12) });
    }
  }
  return Buffer.from(await pdf.save());
}

function cropMarks(page: PDFPage, x: number, y: number, w: number, h: number) {
  const len = 14;
  const gap = 6;
  const line = (x1: number, y1: number, x2: number, y2: number) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.5, color: rgb(0, 0, 0) });
  for (const cx of [x, x + w]) for (const cy of [y, y + h]) {
    const dx = cx === x ? -1 : 1;
    const dy = cy === y ? -1 : 1;
    line(cx + dx * gap, cy, cx + dx * (gap + len), cy);
    line(cx, cy + dy * gap, cx, cy + dy * (gap + len));
  }
}
