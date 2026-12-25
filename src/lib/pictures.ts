/** Where a picture in the library is used. */
export type PictureUse = { kind: "page" | "post" | "course" | "product" | "template" | "workflow" | "waiting"; id: string; name: string };
export type LibraryPicture = { id: string; name: string; alt: string; uses: PictureUse[]; /** It has a copy for emails. */ mail: boolean; /** Emails that went out with it. */ sent: number };

const AT: Record<PictureUse["kind"], [path: string, what: string]> = {
  page: ["/outbound/pages", "Page"],
  post: ["/outbound/blog", "Blog post"],
  course: ["/outbound/courses", "Course"],
  product: ["/outbound/shop", "Product"],
  template: ["/outbound/scripts", "Saved email"],
  workflow: ["/outbound/workflows", "Workflow"],
  waiting: ["/outbound/messages", "Not sent yet"],
};
export const pictureHref = (u: PictureUse) => (u.kind === "template" || u.kind === "waiting" ? AT[u.kind][0] : `${AT[u.kind][0]}/${u.id}`);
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
