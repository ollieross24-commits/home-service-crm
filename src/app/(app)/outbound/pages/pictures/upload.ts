import { nameFromFile } from "@/lib/pictures";
import { toSmallImage, toThumb } from "@/lib/small-image";
import { addPageImageAction } from "../actions";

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
