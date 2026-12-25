"use client";
import { useState } from "react";
import { Copy, MoreHorizontal, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Alert } from "@/components/ui/misc";
import { copyText } from "@/lib/copy-text";
import { formatInTz } from "@/lib/dates";
import { formatPhone } from "@/lib/phone";
import { useRun } from "@/lib/use-run";
import { sendToProspectAction } from "../../message-actions";
import { ChannelTabs, MessageFields, type Extras, type Template } from "../../message-fields";
import { confirmContactAction, replacePortalLinkAction, setPortalOpenAction } from "../../portal-actions";

type Who = { id: string; company: string; contactName: string; email: string; phone: string; dndEmail: boolean; dndSms: boolean; consentBasis: string };
export type ClientPageInfo = { url: string; off: boolean; unchecked: ("email" | "phone")[]; openedAt: string | null; /** Where a client asks for the link again. */ again: string };

/** The one private page where this client finds everything they have with the business. */
export function ClientPageCard({ who, page, templates, extras, tz, canEdit }: { who: Who; page: ClientPageInfo; templates: Template[]; extras: Extras; tz: string; canEdit: boolean }) {
  const { pending, run } = useRun();
  const [sending, setSending] = useState(false);
  return (
    <Card>
      <CardHeader
        title="Client page"
        actions={
          canEdit ? (
            <Dropdown>
              <DropdownTrigger asChild>
                <Button variant="ghost" size="icon" disabled={pending} aria-label="More for the client page">
                  <MoreHorizontal />
                </Button>
              </DropdownTrigger>
              <DropdownContent>
                <DropdownItem onSelect={() => window.open(page.url, "_blank", "noopener")}>See their page</DropdownItem>
                {!page.off && <DropdownItem onSelect={() => void copyText(page.again, "Address")}>Copy where they can find a lost link</DropdownItem>}
                {!page.off && (
                  <DropdownItem onSelect={() => { if (confirm("Replace the link? The one they have stops working right away, so send them the new one. Somebody who had it by email can ask for the new one while their address is on this record, so take that out first if it was theirs.")) run(() => replacePortalLinkAction(who.id)); }}>
                    Replace the link
                  </DropdownItem>
                )}
                {!page.off && (
                  <DropdownItem onSelect={() => { if (confirm("Turn their page off? The link then only shows how to reach you. You can turn it back on.")) run(() => setPortalOpenAction(who.id, false)); }}>
                    Turn it off
                  </DropdownItem>
                )}
              </DropdownContent>
            </Dropdown>
          ) : undefined
        }
      />
      <CardBody className="space-y-3 text-[13.5px]">
        {page.off ? (
          <p className="text-muted-foreground">It&apos;s off. Their link only shows how to reach you.</p>
        ) : (
          <p className="text-muted-foreground">
            One private page with their proposals, payments, meetings, courses and the files you share. {page.openedAt ? `They opened it ${formatInTz(page.openedAt, tz, "MMM d, h:mm a")}.` : "They haven't opened it yet."}
          </p>
        )}
        {!page.off &&
          page.unchecked.map((what) => (
            <Alert key={what} tone="warning">
              <p>
                Somebody typed {what === "email" ? <strong className="break-all font-medium">{who.email}</strong> : <strong className="font-medium">{formatPhone(who.phone)}</strong>} into one of your public pages. Is it theirs? The link to this page can&apos;t go there until you say so.
              </p>
              {canEdit && (
                <Button size="sm" variant="secondary" className="mt-2" loading={pending} onClick={() => run(() => confirmContactAction(who.id, what, what === "email" ? who.email : who.phone))}>
                  Yes, it&apos;s theirs
                </Button>
              )}
            </Alert>
          ))}
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            {page.off ? (
              <Button size="sm" variant="secondary" loading={pending} onClick={() => run(() => setPortalOpenAction(who.id, true))}>
                Turn it on
              </Button>
            ) : (
              <>
                <Button size="sm" variant="secondary" onClick={() => setSending(true)}>
                  <Send /> Send the link
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void copyText(page.url, "Link")}>
                  <Copy /> Copy link
                </Button>
              </>
            )}
          </div>
        )}
      </CardBody>
      {sending && <SendDialog who={who} page={page} templates={templates} extras={extras} onClose={() => setSending(false)} />}
    </Card>
  );
}

const WORDS = {
  email: "Hi {{first_name}},\n\nEverything you have with us is on one private page: proposals, payments, meetings and files. Keep the link, it always shows what's current.\n\n[Open your page]({{portal_link}})\n\nIf something is missing, reply and tell me.\n\n{{my_name}}\n{{my_company}}",
  sms: "Hi {{first_name}}, this is your own page at {{my_company}}, with your proposals, payments, meetings and files: {{portal_link}}",
};

function SendDialog({ who, page, templates, extras, onClose }: { who: Who; page: ClientPageInfo; templates: Template[]; extras: Extras; onClose: () => void }) {
  const { pending, run } = useRun();
  const first = who.email || !who.phone ? "email" : "sms";
  const [v, setV] = useState<{ channel: "email" | "sms"; subject: string; body: string }>({ channel: first, subject: "Your page at {{my_company}}", body: WORDS[first] });
  const email = v.channel === "email";
  const why = email ? (!who.email ? "There's no email address for them yet." : who.dndEmail ? "They asked not to be emailed." : null) : !who.phone ? "There's no phone number for them yet." : who.dndSms ? "They asked not to be texted." : null;
  const block = why ?? (page.unchecked.includes(email ? "email" : "phone") ? `Say that this ${email ? "email address" : "phone number"} is theirs first, under Client page.` : !who.consentBasis ? "Record why you can message them first, under Email and text consent." : null);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg" title={`Send ${who.contactName || who.company} their page`} description="Whoever has the link can open the page, so it only goes to them.">
        <DialogBody className="space-y-4">
          <ChannelTabs value={v.channel} onChange={(channel) => setV({ ...v, channel, body: v.body === WORDS[v.channel] ? WORDS[channel] : v.body })} allow={["email", "sms"]} />
          {block ? <Alert tone="info">{block} You can still copy the link and share it yourself.</Alert> : <MessageFields id="cp-msg" ready={false} v={v} set={(n) => setV({ ...n, subject: n.subject ?? "" })} templates={templates} extras={extras} rows={email ? 11 : 4} />}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => { void copyText(page.url, "Link"); onClose(); }}>
            <Copy /> Copy link instead
          </Button>
          {!block && (
            <Button loading={pending} onClick={() => run(() => sendToProspectAction(who.id, { ...v, sendAt: null }), onClose)}>
              <Send /> {email ? "Send email" : "Send text"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
