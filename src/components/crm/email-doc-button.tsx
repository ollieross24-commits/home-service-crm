"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Mail } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { emailDraftAction } from "@/app/(app)/inbox/doc-actions";

type Kind = "estimate" | "invoice" | "invoice_reminder" | "plan";

const gmailUrl = (d: { to: string; subject: string; body: string }) =>
  `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(d.to)}&su=${encodeURIComponent(d.subject)}&body=${encodeURIComponent(d.body)}`;
const mailtoUrl = (d: { to: string; subject: string; body: string }) => `mailto:${encodeURIComponent(d.to)}?subject=${encodeURIComponent(d.subject)}&body=${encodeURIComponent(d.body)}`;

/**
 * Emails an estimate, invoice or plan from the business's own email: opens a ready-written message in Gmail or
 * their mail app, and they press Send there. Squall records the document as sent.
 */
export function EmailDocButton({ kind, id, label = "Email" }: { kind: Kind; id: string; label?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  const open = (app: "gmail" | "mail") => {
    // Open the tab now, while the click still counts, so the browser doesn't block it; fill it in once the email is ready.
    const tab = app === "gmail" ? window.open("about:blank", "_blank") : null;
    start(async () => {
      const r = await emailDraftAction(kind, id);
      if (!r.ok) {
        tab?.close();
        toast.error(r.message);
        return;
      }
      if (app === "gmail") {
        if (tab) tab.location.href = gmailUrl(r);
        else window.location.href = gmailUrl(r);
      } else window.location.href = mailtoUrl(r);
      toast.success(r.message);
      router.refresh();
    });
  };

  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <Button variant="secondary" loading={pending}>
          <Mail /> {label} <ChevronDown className="size-3.5 opacity-60" />
        </Button>
      </DropdownTrigger>
      <DropdownContent align="start">
        <DropdownItem onSelect={() => open("gmail")}>Email from Gmail</DropdownItem>
        <DropdownItem onSelect={() => open("mail")}>Email from my mail app</DropdownItem>
      </DropdownContent>
    </Dropdown>
  );
}
