import { cn } from "@/lib/utils";

/** A picture from the library, small. The words next to it say what it is, so it stays quiet for screen readers. */
export function Thumb({ id, className }: { id: string; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/api/page-image/${id}?small=1`} alt="" loading="lazy" decoding="async" className={cn("w-full bg-surface-2 object-cover", className)} />;
}
