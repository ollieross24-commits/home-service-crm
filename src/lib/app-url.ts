/**
 * The public address of the app, for links in emails, texts, QR codes and Stripe return pages.
 * APP_URL wins when set (use it for a custom domain); on Vercel it falls back to the production domain.
 */
export function appUrl(): string {
  const set = process.env.APP_URL?.trim();
  if (set) return set.replace(/\/+$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL;
  if (vercel) return `https://${vercel}`;
  return "http://localhost:3000";
}
