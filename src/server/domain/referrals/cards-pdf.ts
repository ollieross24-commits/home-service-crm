import "server-only";
import QRCode from "qrcode";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { formatMoney } from "@/lib/money";
import { inkOn } from "@/lib/referral-cards";

const hex = (h: string) => {
  const n = parseInt(h.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};
// Standard PDF fonts only know Latin-1; anything else is swapped so a name never breaks the file.
const clean = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[^\x20-\x7E\u00A0-\u00FF]/g, "?");

export type PrintCard = { code: string; amountCents: number; currency: string; slot: number; of: number; /** Where the full terms and privacy notice for this card are, printed small on the card. */ termsUrl?: string };

/** "$50" for a whole amount, "$12.50" otherwise. */
export const cardAmount = (cents: number, currency: string) => formatMoney(cents, currency, { showCents: cents % 100 !== 0 });

/**
 * A letter-size sheet of small business-card-size referral cards (3.5 x 2 in), two across, with the card's ID and a QR code
 * that opens the business's quote form credited to the house that gave it. Each card has a thin cut line.
 */
export async function referralCardsPdf(opts: { businessName: string; color: string; qrUrl: string; cards: PrintCard[] }): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const reg = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdf.embedFont(StandardFonts.CourierBold);
  const brand = hex(opts.color);
  const white = hex(inkOn(opts.color));
  const tileInk = rgb(0.08, 0.1, 0.12);
  const qr = QRCode.create(opts.qrUrl, { errorCorrectionLevel: "M" }).modules;
  const CW = 252;
  const CH = 144;
  const mx = (612 - CW * 2) / 2;
  const my = (792 - CH * 5) / 2;
  const perPage = 10;
  const pageCount = Math.max(1, Math.ceil(opts.cards.length / perPage));
  for (let p = 0; p < pageCount; p++) {
    const page = pdf.addPage([612, 792]);
    opts.cards.slice(p * perPage, (p + 1) * perPage).forEach((c, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = mx + col * CW;
      const y = 792 - my - (row + 1) * CH;
      page.drawRectangle({ x, y, width: CW, height: CH, color: brand });
      page.drawRectangle({ x, y, width: CW, height: CH, borderColor: rgb(0.75, 0.75, 0.75), borderWidth: 0.4 });
      const text = (t: string, tx: number, ty: number, size: number, font = reg, color = white, opacity = 1) => page.drawText(clean(t), { x: x + tx, y: y + ty, size, font, color, opacity });
      let name = clean(opts.businessName);
      while (name.length > 3 && bold.widthOfTextAtSize(name, 9) > 140) name = name.slice(0, -2);
      text(name === clean(opts.businessName) ? name : `${name}...`, 14, CH - 22, 9, bold, white, 0.92);
      text(cardAmount(c.amountCents, c.currency), 14, CH - 72, 40, bold);
      text("OFF", 14 + bold.widthOfTextAtSize(cardAmount(c.amountCents, c.currency), 40) + 6, CH - 72, 16, bold, white, 0.92);
      text("your first visit", 14, CH - 90, 11, reg, white, 0.95);
      text(`Card ID  -  ${c.slot} of ${c.of}`, 14, 36, 7, reg, white, 0.8);
      text(c.code, 14, 22, 12.5, mono);
      text("New customers only. One use per card. No cash value.", 14, 14, 5.5, reg, white, 0.8);
      if (c.termsUrl) text(`Terms and privacy: ${c.termsUrl.replace(/^https?:\/\//, "")}`, 14, 6, 5, reg, white, 0.8);
      // QR on a white tile
      const tile = 64;
      const tx = CW - tile - 12;
      const ty = 30;
      page.drawRectangle({ x: x + tx, y: y + ty, width: tile, height: tile, color: rgb(1, 1, 1) });
      const n = qr.size;
      const cell = (tile - 8) / n;
      for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) if (qr.get(r, q)) page.drawRectangle({ x: x + tx + 4 + q * cell, y: y + ty + tile - 4 - (r + 1) * cell, width: cell + 0.1, height: cell + 0.1, color: rgb(0.08, 0.1, 0.12) });
      text("Scan to book", tx + tile / 2 - reg.widthOfTextAtSize("Scan to book", 6.5) / 2, ty - 9, 6.5, reg, white, 0.9);
    });
  }
  return Buffer.from(await pdf.save());
}
