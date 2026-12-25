/** Files on an email to one person. Kept small enough for every mail service Squall sends through. */
export const MAX_ATTACHED = 5;
export const MAX_ATTACHED_BYTES = 3.5 * 1024 * 1024;
export const fileSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
export const TOO_BIG = `Files on an email can be ${fileSize(MAX_ATTACHED_BYTES)} together. For bigger ones, make a trigger link that opens the file.`;
/** What the browser may offer, and what the server accepts. */
export const FILE_TYPES = "image/jpeg,image/png,image/webp,image/heic,application/pdf";
/** What everybody can open from a link. */
export const LINK_TYPES = "image/jpeg,image/png,image/webp,application/pdf";
export const FILE_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "application/pdf": "pdf" };

/** A name somebody outside gave their file, without what a name shouldn't have, and with the ending of what it really is. */
export function safeFileName(raw: string, type: string): string {
  const ext = FILE_EXT[type] ?? "bin";
  const clean = raw.normalize("NFC").replace(/[^\p{L}\p{M}\p{N}_.,()& -]+/gu, "_").replace(/\s+/g, " ").replace(/^[. ]+/, "").trim();
  const fits = new RegExp(ext === "jpg" ? "\\.jpe?g$" : ext === "heic" ? "\\.hei[cf]$" : `\\.${ext}$`, "i").exec(clean);
  const base = (fits ? clean.slice(0, fits.index) : clean).slice(0, 100).trim();
  return `${base || "file"}${fits ? fits[0].toLowerCase() : `.${ext}`}`;
}

/** A name can have letters a header can't carry, so it goes along twice: plain, and in full. */
export const disposition = (name: string, inline: boolean) =>
  `${inline ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
