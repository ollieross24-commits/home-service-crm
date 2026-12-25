import { nameFromFile } from "@/lib/pictures";
import { toEmailCopy, toSmallImage, toThumb } from "@/lib/small-image";
import { addEmailCopyAction, addPageImageAction } from "../actions";

export const PICTURE_FILES = "image/png,image/jpeg,image/webp";
type Kept = { id: string; alt: string; had: boolean };

/** Shrinks a picture and puts it in the library. Says what went wrong instead of throwing. */
export async function keepPicture(file: File): Promise<Kept | { problem: string }> {
  if (!file.type.startsWith("image/")) return { problem: "Choose a PNG, JPG or WebP picture." };
  try {
    const dataUrl = await toSmallImage(file, 1600);
    const r = await addPageImageAction({ dataUrl, small: await toThumb(dataUrl), name: nameFromFile(file.name) });
    return r.ok ? (r.data as Kept) : { problem: r.message ?? "Couldn't save the picture." };
  } catch {
    return { problem: "We couldn't read that picture. Try a PNG or JPG." };
  }
}

/** Makes the copy of a library picture that goes in emails. Returns what went wrong, or null. */
export async function readyForEmail(id: string): Promise<string | null> {
  try {
    const r = await addEmailCopyAction({ id, ...(await toEmailCopy(`/api/page-image/${id}`)) });
    return r.ok ? null : (r.message ?? "Couldn't get that picture ready. Try again.");
  } catch {
    return "Couldn't get that picture ready. Check your connection and try again.";
  }
}
