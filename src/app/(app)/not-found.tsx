import Link from "next/link";
import { SearchX } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

/** Inside the app, a record that can't be opened was deleted, or belongs to a colleague or another business, so say all three. */
export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-2 py-16 text-center">
      <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-surface-2 text-muted-foreground">
        <SearchX className="size-5" aria-hidden />
      </div>
      <h1 className="text-[20px] font-semibold tracking-tight">We couldn&apos;t find that</h1>
      <p className="mt-2 text-[13.5px] text-muted-foreground">
        It may have been deleted, or it belongs to somebody else on your team or to another business. If you run more than one, switch with the business name at the top.
      </p>
      <Link href="/dashboard" className={buttonVariants({ className: "mt-6" })}>
        Go to dashboard
      </Link>
    </div>
  );
}
