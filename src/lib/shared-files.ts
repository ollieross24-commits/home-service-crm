/** Files on an email to one person. Kept small enough for every mail service Squall sends through. */
export const MAX_ATTACHED = 5;
export const MAX_ATTACHED_BYTES = 3.5 * 1024 * 1024;
export const fileSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
export const TOO_BIG = `Files on an email can be ${fileSize(MAX_ATTACHED_BYTES)} together. For bigger ones, make a trigger link that opens the file.`;
/** What the browser may offer, and what the server accepts. */
export const FILE_TYPES = "image/jpeg,image/png,image/webp,image/heic,application/pdf";
/** What everybody can open from a link. */
export const LINK_TYPES = "image/jpeg,image/png,image/webp,application/pdf";
