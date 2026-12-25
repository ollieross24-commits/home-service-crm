"use client";
import { useState } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { HOMES, cleanHost, isWholeDomain, type Home } from "@/lib/own-address";
import { useRun } from "@/lib/use-run";
import type { YourAddress } from "@/server/domain/outbound";
import { checkSiteAction, removeSiteAction, saveSiteAction } from "./actions";

type Page = { id: string; name: string; live: boolean };
const bare = (url: string) => url.replace(/^https?:\/\//, "");

/** Pages on the agency's own address instead of Squall's. */
export function WebAddress({ address, pages }: { address: YourAddress; pages: Page[] }) {
  const { site, base, squall, canChange } = address;
  const { pending, run } = useRun();
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const check = () => run(checkSiteAction);
  const opens = site && (site.home === "page" ? pages.find((p) => p.id === site.homePageId) : null);
  return (
    <Card>
      <CardHeader title="Your web address" actions={site && <Badge tone={site.connected ? "success" : "warning"}>{site.connected ? "Connected" : site.checked ? "Not working" : "Not connected yet"}</Badge>} />
      <CardBody className="space-y-3 text-[13.5px]">
        <p className="break-all font-medium">{site ? site.host : bare(base)}</p>
        {!site && <p className="text-muted-foreground">That&apos;s Squall&apos;s address. {canChange ? "Put your pages on one of your own, like go.yourbusiness.com, so people see your name in the link." : "The owner can put your pages on one of your own."}</p>}
        {site?.connected && (
          <p className="text-muted-foreground">
            Landing pages, booking pages, the shop, the blog and courses are here. {site.home === "nothing" || (site.home === "page" && !opens) ? "The address by itself opens nothing yet." : `The address by itself opens ${opens ? opens.name : HOMES[site.home].toLowerCase()}${opens && !opens.live ? ", which isn't live" : ""}.`}
          </p>
        )}
        {site && !site.connected && (
          <>
            {site.problem && (
              <Alert tone="warning" title={site.checked ? "It stopped working" : "It doesn't work yet"}>
                {site.problem}
              </Alert>
            )}
            <p className="text-muted-foreground">Until it works, your links use {bare(squall)}.</p>
            {canChange && <Steps host={site.host} />}
          </>
        )}
        {canChange && (
          <div className="flex flex-wrap gap-2">
            {site && !site.connected && (
              <Button size="sm" loading={pending} onClick={check}>
                Check it now
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
              {site ? "Change" : "Use your own address"}
            </Button>
            {site?.connected && site.home !== "nothing" && (
              <a href={base} target="_blank" rel="noreferrer" className={buttonVariants({ size: "sm", variant: "ghost" })}>
                See it
              </a>
            )}
            {site && (
              <Button size="sm" variant="danger-ghost" onClick={() => setRemoving(true)}>
                Stop using it
              </Button>
            )}
          </div>
        )}
      </CardBody>
      {open && <Settings address={address} pages={pages} onClose={() => setOpen(false)} />}
      {removing && site && (
        <Dialog open onOpenChange={(o) => !o && setRemoving(false)}>
          <DialogContent title={`Stop using ${site.host}?`}>
            <DialogBody className="space-y-3 text-[14px]">
              <p>Your pages stay up on {bare(squall)}. Links you already shared with {site.host} in them stop working.</p>
              <p className="text-muted-foreground">Take it off the Squall project in Vercel too. Otherwise the address opens Squall&apos;s sign-in page.</p>
            </DialogBody>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setRemoving(false)}>
                Keep it
              </Button>
              <Button variant="danger" loading={pending} onClick={() => run(removeSiteAction, () => setRemoving(false))}>
                Stop using it
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}

function CopyText({ text, label }: { text: string; label: string }) {
  return (
    <span className="mt-1 flex items-center gap-1">
      <code className="min-w-0 break-all rounded bg-surface-2 px-1.5 py-0.5 text-[12.5px]">{text}</code>
      <Button type="button" size="icon-sm" variant="ghost" aria-label={label} onClick={() => void navigator.clipboard.writeText(text).then(() => toast.success("Copied"), () => toast.error("Couldn't copy. Select it instead."))}>
        <Copy />
      </Button>
    </span>
  );
}

const Vercel = () => (
  <a href="https://vercel.com/dashboard" target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">
    Vercel
  </a>
);

/** Two things to do outside Squall, in this order. */
function Steps({ host }: { host: string }) {
  return (
    <ol className="list-decimal space-y-2.5 pl-5">
      <li>
        In <Vercel />, open the Squall project, then Settings, Domains. Add this address:
        <CopyText text={host} label="Copy the address" />
      </li>
      <li>Vercel shows a record. Add it where you manage {isWholeDomain(host) ? "the domain" : host.split(".").slice(1).join(".")}, exactly as it&apos;s written.</li>
      <li>Come back here and check it.</li>
    </ol>
  );
}

function Settings({ address, pages, onClose }: { address: YourAddress; pages: Page[]; onClose: () => void }) {
  const { site, squall, squallMoves } = address;
  const { pending, run } = useRun();
  const [host, setHost] = useState(site?.host ?? "");
  const [home, setHome] = useState<Home>(site?.home ?? "nothing");
  const [pageId, setPageId] = useState(site?.homePageId ?? "");
  const clean = cleanHost(host);
  // One list: every landing page by name, and the shop and the blog.
  const value = home === "page" ? `page:${pageId}` : home;
  const pick = (x: string) => {
    setHome(x.startsWith("page:") ? "page" : (x as Home));
    setPageId(x.startsWith("page:") ? x.slice(5) : "");
  };
  if (squallMoves)
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent title="First, keep Squall where it is">
          <DialogBody className="space-y-4 text-[14px]">
            <p>Squall uses the shortest address of its Vercel project. If you add one for your pages now, Squall moves to it, with every link and your sign-in. One setting stops that.</p>
            <ol className="list-decimal space-y-2.5 pl-5">
              <li>
                In <Vercel />, open the Squall project, then Settings, Environment Variables. Add one named:
                <CopyText text="APP_URL" label="Copy the name" />
              </li>
              <li>
                Give it this value, for Production:
                <CopyText text={squall} label="Copy the value" />
              </li>
              <li>Deploy Squall again, then come back here.</li>
            </ol>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Your web address">
        <DialogBody className="space-y-5">
          <Field label="Address" htmlFor="wa-host" required hint={site?.checked && clean !== site.host ? `Links with ${site.host} in them stop working.` : "Put something in front of a domain you own, like go. or book."}>
            <Input id="wa-host" value={host} onChange={(e) => setHost(e.target.value)} maxLength={300} placeholder="go.yourbusiness.com" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="url" />
          </Field>
          {clean && isWholeDomain(clean) && (
            <Alert tone="warning" title="That's the whole domain">
              A website that&apos;s on {clean} now stops showing. To keep it, use a part of the domain, like go.{clean.replace(/^www\./, "")}.
            </Alert>
          )}
          <Field label="What it opens by itself" htmlFor="wa-home" hint="When somebody types only the address, without a page after it.">
            <Select id="wa-home" value={value} onChange={(e) => pick(e.target.value)}>
              <option value="nothing">{HOMES.nothing}</option>
              <option value="shop">{HOMES.shop}</option>
              <option value="blog">{HOMES.blog}</option>
              {pages.length > 0 && (
                <optgroup label={HOMES.page}>
                  {pages.map((p) => (
                    <option key={p.id} value={`page:${p.id}`}>
                      {p.name}
                      {p.live ? "" : " (not live)"}
                    </option>
                  ))}
                </optgroup>
              )}
            </Select>
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={pending} disabled={!host.trim()} onClick={() => run(() => saveSiteAction({ host, home, homePageId: pageId }), onClose)}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
