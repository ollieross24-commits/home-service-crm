import Link from "next/link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { BusinessMark } from "@/components/shell/business-switcher";
import { businessKind, KIND_LABEL } from "@/lib/industries";

/** Each business is one kind. Running another kind means adding a separate business. */
export function IndustriesForm({ current, name, canAdd }: { current: string[]; name: string; canAdd: boolean }) {
  const kind = businessKind(current);
  return (
    <Card>
      <CardHeader title="Business type" />
      <CardBody className="flex flex-wrap items-center gap-3 text-[14px]">
        <BusinessMark name={name} kind={kind} />
        <span className="min-w-0 flex-1">
          {name} is a {KIND_LABEL[kind].toLowerCase()}.
          <span className="block text-[13px] text-muted-foreground">Running another kind of business? Add it separately; it gets its own customers, money and team, and you switch from the top of the menu.</span>
        </span>
        {canAdd && (
          <Link href="/businesses/new" className="rounded-md border border-border px-3 py-1.5 text-[13.5px] font-medium hover:bg-surface-2">
            Add a business
          </Link>
        )}
      </CardBody>
    </Card>
  );
}
