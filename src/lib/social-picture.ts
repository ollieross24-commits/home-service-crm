/** Browser side of pictures for social posts: everything is redrawn as a JPG, which every network takes and which leaves the photo's location behind. */
const load = async (src: string) => {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
};

function sheet(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = c.getContext("2d")!;
  x.fillStyle = "#ffffff";
  x.fillRect(0, 0, w, h);
  return { c, x };
}
const jpg = (c: HTMLCanvasElement) => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("empty"))), "image/jpeg", 0.88));

/** One picture, at most 1,600 pixels on its long side. */
export async function toJpeg(src: File | string): Promise<Blob> {
  const url = typeof src === "string" ? src : URL.createObjectURL(src);
  try {
    const img = await load(url);
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const { c, x } = sheet(Math.max(1, Math.round(img.naturalWidth * k)), Math.max(1, Math.round(img.naturalHeight * k)));
    x.drawImage(img, 0, 0, c.width, c.height);
    return await jpg(c);
  } finally {
    if (typeof src !== "string") URL.revokeObjectURL(url);
  }
}

/** Before and after in one picture: wide photos over each other, tall ones next to each other. Both shapes fit Instagram. */
export async function beforeAfter(before: string, after: string): Promise<Blob> {
  const [a, b] = await Promise.all([load(before), load(after)]);
  const wide = a.naturalWidth >= a.naturalHeight;
  const gap = 8;
  const [w, h] = wide ? [1080, 640] : [536, 716];
  const { c, x } = sheet(wide ? w : w * 2 + gap, wide ? h * 2 + gap : h);
  [a, b].forEach((img, i) => {
    const [dx, dy] = wide ? [0, i * (h + gap)] : [i * (w + gap), 0];
    const k = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const [sw, sh] = [w / k, h / k];
    x.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, dx, dy, w, h);
    const label = i ? "After" : "Before";
    x.font = "600 30px system-ui, sans-serif";
    const tw = x.measureText(label).width;
    x.fillStyle = "rgba(0,0,0,.72)";
    x.beginPath();
    x.roundRect(dx + 20, dy + h - 70, tw + 32, 50, 8);
    x.fill();
    x.fillStyle = "#ffffff";
    x.textBaseline = "middle";
    x.fillText(label, dx + 36, dy + h - 44);
  });
  return jpg(c);
}

/** Stores it for a post and returns its id. */
export async function uploadPicture(blob: Blob): Promise<string> {
  const fd = new FormData();
  fd.set("file", new File([blob], "post.jpg", { type: "image/jpeg" }));
  fd.set("kind", "photo");
  fd.set("entityType", "social");
  const res = await fetch("/api/files", { method: "POST", body: fd });
  const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
  if (!res.ok || !body.id) throw new Error(body.error ?? "Couldn't save the picture.");
  return body.id;
}
export const pictureSrc = (id: string) => `/api/files/${id}`;
