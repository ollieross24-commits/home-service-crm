"use client";
import { useState } from "react";
import { Copy, FileInput, MoreHorizontal, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { copyText } from "@/lib/copy-text";
import { askedFor, askedProblem } from "@/lib/file-requests";
import { formatInTz } from "@/lib/dates";
import { formatPhone } from "@/lib/phone";
import { useRun } from "@/lib/use-run";
import { sendToProspectAction } from "../../message-actions";
import { ChannelTabs, MessageFields, type Extras, type Template } from "../../message-fields";
import { askForFilesAction, confirmContactAction, dropFileRequestAction, replacePortalLinkAction, setPortalOpenAction } from "../../portal-actions";

type Who = { id: string; company: string; contactName: string; email: string; phone: string; dndEmail: boolean; dndSms: boolean; consentBasis: string };
export type ClientPageInfo = { url: string; off: boolean; unchecked: ("email" | "phone")[]; openedAt: string | null; /** Where a client asks for the link again. */ again: string; /** Files they were asked for and haven't sent. */ asked: { id: string; what: string }[] };

/** The one private page where this client finds everything they have with the business. */
export function ClientPageCard({ who, page, templates, extras, tz, canEdit }: { who: Who; page: ClientPageInfo; templates: Template[]; extras: Extras; tz: string; canEdit: boolean }) {
  const { pending, run } = useRun();
  const [sending, setSending] = useState<"page" | "files" | null>(null);
  const [asking, setAsking] = useState(false);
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
        {page.asked.length > 0 && (
          <div>
            <p className="font-medium">Files they still have to send</p>
            <ul className="mt-1 divide-y divide-border">
              {page.asked.map((a) => (
                <li key={a.id} className="flex items-center gap-2 py-1">
                  <span className="min-w-0 flex-1 break-words">{a.what}</span>
                  {canEdit && (
                    <Button size="icon-sm" variant="ghost" disabled={pending} aria-label={`Stop asking for ${a.what}`} onClick={() => run(() => dropFileRequestAction(who.id, a.id))}>
                      <X />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            {page.off ? (
              <Button size="sm" variant="secondary" loading={pending} onClick={() => run(() => setPortalOpenAction(who.id, true))}>
                Turn it on
              </Button>
            ) : (
              <>
                <Button size="sm" variant="secondary" onClick={() => setSending("page")}>
                  <Send /> Send the link
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void copyText(page.url, "Link")}>
                  <Copy /> Copy link
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>
                  <FileInput /> Ask for files
                </Button>
              </>
            )}
          </div>
        )}
      </CardBody>
      {asking && <AskDialog who={who} onClose={() => setAsking(false)} onAsked={() => { setAsking(false); setSending("files"); }} />}
      {sending && <SendDialog who={who} page={page} files={sending === "files"} templates={templates} extras={extras} onClose={() => setSending(null)} />}
    </Card>
  );
}

/** What they have to send. It's on their page at once, and the next dialog offers to tell them. */
function AskDialog({ who, onClose, onAsked }: { who: Who; onClose: () => void; onAsked: () => void }) {
  const { pending, run } = useRun();
  const [what, setWhat] = useState("");
  const [tried, setTried] = useState(false);
  const problem = askedProblem(askedFor(what));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Ask for files" description={`It goes on ${who.company}'s client page, where they can send it from a phone or computer.`}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setTried(true);
            if (!problem) run(() => askForFilesAction(who.id, what), onAsked);
          }}
        >
          <DialogBody>
            <Field label="What do you need? One thing a line" htmlFor="ask-what" error={tried ? problem ?? undefined : undefined} hint="They can send PDFs and pictures.">
              <Textarea id="ask-what" rows={4} value={what} onChange={(e) => setWhat(e.target.value)} maxLength={4000} placeholder={"Your logo, as large as you have it\nPhotos of your team"} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              Put it on their page
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const WORDS = {
  email: "Hi {{first_name}},\n\nEverything you have with us is on one private page: proposals, payments, meetings and files. Keep the link, it always shows what's current.\n\n[Open your page]({{portal_link}})\n\nIf something is missing, reply and tell me.\n\n{{my_name}}\n{{my_company}}",
  sms: "Hi {{first_name}}, this is your own page at {{my_company}}, with your proposals, payments, meetings and files: {{portal_link}}",
};
const FILE_WORDS = {
  email: "Hi {{first_name}},\n\nI need a few files from you. The list is on your page, and you can send them right there from your phone or computer.\n\n[Send the files]({{portal_link}})\n\nIf you don't have something on the list, reply and tell me.\n\n{{my_name}}\n{{my_company}}",
  sms: "Hi {{first_name}}, it's {{my_name}} at {{my_company}}. I need a few files from you. The list is on your page, and you can send them there: {{portal_link}}",
};

function SendDialog({ who, page, files, templates, extras, onClose }: { who: Who; page: ClientPageInfo; /** Tells them about files they were just asked for. */ files: boolean; templates: Template[]; extras: Extras; onClose: () => void }) {
  const { pending, run } = useRun();
  const words = files ? FILE_WORDS : WORDS;
  const first = who.email || !who.phone ? "email" : "sms";
  const [v, setV] = useState<{ channel: "email" | "sms"; subject: string; body: string }>({ channel: first, subject: files ? "A few files I need from you" : "Your page at {{my_company}}", body: words[first] });
  const email = v.channel === "email";
  const why = email ? (!who.email ? "There's no email address for them yet." : who.dndEmail ? "They asked not to be emailed." : null) : !who.phone ? "There's no phone number for them yet." : who.dndSms ? "They asked not to be texted." : null;
  const block = why ?? (page.unchecked.includes(email ? "email" : "phone") ? `Say that this ${email ? "email address" : "phone number"} is theirs first, under Client page.` : !who.consentBasis ? "Record why you can message them first, under Email and text consent." : null);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg" title={files ? `Tell ${who.contactName || who.company} about it` : `Send ${who.contactName || who.company} their page`} description={files ? "It's on their page now. They don't know that until you tell them." : "Whoever has the link can open the page, so it only goes to them."}>
        <DialogBody className="space-y-4">
          <ChannelTabs value={v.channel} onChange={(channel) => setV({ ...v, channel, body: v.body === words[v.channel] ? words[channel] : v.body })} allow={["email", "sms"]} />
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
