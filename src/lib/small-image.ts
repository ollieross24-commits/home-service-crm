/**
 * Shrinks a picture in the browser so what we store and send stays small. `square` crops to the centre, for
 * profile photos. Keeps transparency for logos; photos that make big PNGs become WebP.
 */
export async function toSmallImage(file: File, maxSide = 512, square = false): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const iw = img.naturalWidth || maxSide;
    const ih = img.naturalHeight || maxSide;
    const side = Math.min(iw, ih);
    const [sx, sy, sw, sh] = square ? [(iw - side) / 2, (ih - side) / 2, side, side] : [0, 0, iw, ih];
    const scale = Math.min(1, maxSide / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")!.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
    const png = canvas.toDataURL("image/png");
    return png.length < 700_000 && !square ? png : canvas.toDataURL("image/webp", 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** An even smaller copy of a picture we just made, for lists. Undefined when it wouldn't save anything. */
export async function toThumb(dataUrl: string, maxSide = 400): Promise<string | undefined> {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const out = canvas.toDataURL("image/webp", 0.8);
  return out.length < Math.min(dataUrl.length, 400_000) ? out : undefined;
}

/** A JPEG of a picture for emails: twice as wide as an email shows it, for sharp screens. See-through parts become white. */
export async function toEmailCopy(src: string): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const scale = Math.min(1, 1200 / img.naturalWidth, 1600 / img.naturalHeight);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.drawImage(img, 0, 0, canvas.width, canvas.height);
  return { dataUrl: canvas.toDataURL("image/jpeg", 0.82), width: canvas.width, height: canvas.height };
}
