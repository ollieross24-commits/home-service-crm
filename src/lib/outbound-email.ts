import { emailBodyHtml } from "./outbound-messages";
import type { EmailCopies } from "./email-pictures";
import { escapeHtml } from "./html";
import { textOn } from "./landing-pages";

/** Emails to prospects that go out by themselves can carry the business's logo. Ones a person writes always look personal. */
export const EMAIL_LOOKS = {
  plain: { name: "Like a personal email", note: "Plain words on white, as if you typed it." },
  logo: { name: "With your logo", note: "Your logo on top and the words on a white card." },
} as const;
export type EmailLook = keyof typeof EMAIL_LOOKS;
export type EmailFace = { name: string; logoUrl: string | null; color: string };

const FONT = "font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif";
const HEX = /^#[0-9a-f]{6}$/i;

/** The whole email. `foot` is the who, where and stop link, already as HTML; `end` goes last and isn't seen. */
export function emailPage(o: { look: EmailLook; face: EmailFace; body: string; pictures?: EmailCopies; href: (url: string) => string; foot: string; end?: string }): string {
  const fill = HEX.test(o.face.color) ? o.face.color : "#0f766e";
  const words = emailBodyHtml(o.body, o.href, { fill, ink: textOn(fill) }, o.pictures, o.look === "plain" ? 600 : 540);
  const page = (style: string, inside: string) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0;${FONT};font-size:15px;line-height:1.55;color:#111827;${style}">${inside}${o.end ?? ""}</body></html>`;
  if (o.look === "plain") return page("padding:16px", `<div style="max-width:600px">${words}<div style="margin:28px 0 0;padding-top:12px;border-top:1px solid #e5e7eb;color:#6b7280;font-size:12px;line-height:1.5">${o.foot}</div></div>`);
  const name = escapeHtml(o.face.name);
  const top = o.face.logoUrl ? `<img src="${escapeHtml(o.face.logoUrl)}" alt="${name}" height="44" style="display:block;height:44px;width:auto;max-width:220px;border:0;font-size:18px;font-weight:700">` : `<strong style="font-size:18px">${name}</strong>`;
  const table = (style: string, cells: string) => `<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;${style}">${cells}</table>`;
  return page(
    "background:#f3f4f6",
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f3f4f6"><tr><td align="center" style="padding:24px 12px">${table("background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;text-align:left", `<tr><td style="padding:24px 28px 0">${top}</td></tr><tr><td style="padding:22px 28px 14px;font-size:15px;line-height:1.6;color:#111827">${words}</td></tr>`)}${table("text-align:left", `<tr><td style="padding:16px 28px;color:#4b5563;font-size:12px;line-height:1.5">${o.foot}</td></tr>`)}</td></tr></table>`,
  );
}
