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
