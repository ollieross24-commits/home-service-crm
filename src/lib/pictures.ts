/** Where a picture in the library is used. */
export type PictureUse = { kind: "page" | "post" | "course" | "product"; id: string; name: string };
export type LibraryPicture = { id: string; name: string; alt: string; uses: PictureUse[] };

const AT: Record<PictureUse["kind"], [path: string, what: string]> = {
  page: ["/outbound/pages", "Page"],
  post: ["/outbound/blog", "Blog post"],
  course: ["/outbound/courses", "Course"],
  product: ["/outbound/shop", "Product"],
};
export const pictureHref = (u: PictureUse) => `${AT[u.kind][0]}/${u.id}`;
export const pictureKind = (u: PictureUse) => AT[u.kind][1];

/** "IMG_2041.jpeg" says nothing in a list, but "Van in the driveway.png" does. Either way the ending goes. */
export const nameFromFile = (file: string) => file.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[_\s]+/g, " ").trim().slice(0, 120);

/** Every word has to be somewhere in its name, what it shows or where it's used. */
export function findPictures<T extends LibraryPicture>(all: T[], q: string): T[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return all;
  return all.filter((p) => {
    const text = [p.name, p.alt, ...p.uses.map((u) => u.name)].join(" ").toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
