import Link from "next/link";
import { History } from "lucide-react";
import { DropdownItem } from "@/components/ui/dropdown";

/** The line in a "More actions" menu that opens everything that happened to one record. Only for people who may see it. */
export function HistoryItem({ record }: { record: string }) {
  return (
    <DropdownItem asChild>
      <Link href={`/settings/audit?record=${record}`}>
        <History /> Change history
      </Link>
    </DropdownItem>
  );
}
