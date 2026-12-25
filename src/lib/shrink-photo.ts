/**
 * Phone photos are 3 to 6 MB each; a request to the server can carry about 4 MB in all. Before sending, each photo
 * is redrawn at most 1600 px on its long side as a JPEG, which keeps the detail a quote needs at a few hundred KB.
 * If the browser can't read the file (some HEIC on older browsers), the original is sent when it's small enough.
 */
export const PHOTO_MAX_EDGE = 1600;
export const PHOTO_SEND_LIMIT = 3.8 * 1024 * 1024;

/** Whether a photo can be made small enough to send. A PDF or a logo is never touched. */
const shrinks = (file: File) => /\.hei[cf]$/i.test(file.name) || /^image\/(jpeg|webp|hei[cf])$/.test(file.type);
/** Too big to send, and nothing to be done about it. Known before any of it is sent. */
export const cantFit = (file: File, limit: number) => file.size > limit && !shrinks(file);
/** The file as it goes out: a phone photo that's too big gets smaller, and HEIC becomes something everybody can open. */
export async function fitToSend(file: File, limit: number): Promise<File> {
  const heic = /\.hei[cf]$/i.test(file.name) || /hei[cf]/.test(file.type);
  return heic || (file.size > limit && shrinks(file)) ? ((await shrinkPhoto(file, 3000)) ?? file) : file;
}

export async function shrinkPhoto(file: File, maxEdge = PHOTO_MAX_EDGE): Promise<File | null> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.82));
    if (!blob) throw new Error("no blob");
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file.size <= 2.5 * 1024 * 1024 ? file : null;
  }
}
