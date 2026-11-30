import { escapeHtml } from "@/lib/html";

export function emailLayout(opts: { businessName: string; heading: string; bodyHtml: string; action?: { label: string; url: string }; footer?: string }) {
  const action = opts.action
    ? `<p style="margin:28px 0"><a href="${escapeHtml(opts.action.url)}" style="background:#0f766e;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block">${escapeHtml(opts.action.label)}</a></p>
       <p style="font-size:12px;color:#6b7280">Or paste this link into your browser:<br>${escapeHtml(opts.action.url)}</p>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#f4f5f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#111827">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #e5e7eb;border-radius:8px">
  <tr><td style="padding:24px 28px;border-bottom:1px solid #f0f0f0;font-weight:700;font-size:16px">${escapeHtml(opts.businessName)}</td></tr>
  <tr><td style="padding:28px">
    <h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(opts.heading)}</h1>
    <div style="font-size:15px;line-height:1.6">${opts.bodyHtml}</div>
    ${action}
  </td></tr>
  <tr><td style="padding:16px 28px;border-top:1px solid #f0f0f0;font-size:12px;color:#6b7280">${opts.footer ? escapeHtml(opts.footer) : escapeHtml(opts.businessName)}</td></tr>
  </table></td></tr></table></body></html>`;
}
