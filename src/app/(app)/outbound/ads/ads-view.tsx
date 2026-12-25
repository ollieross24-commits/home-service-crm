"use client";
import { useState } from "react";
import { Copy, KeyRound, MoreHorizontal, Pencil, RefreshCw, Send, Unplug } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Alert, EmptyState } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { GOALS, GOAL_INFO, SITE_NAME, type GoalSetup } from "@/lib/ad-clicks";
import { formatInTz } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { useRun } from "@/lib/use-run";
import type { AdCounts } from "@/server/domain/outbound/ads";
import { adsPasswordAction, connectMetaAction, disconnectMetaAction, saveAdGoalsAction, testMetaAction } from "./actions";

type Props = { google: AdCounts; meta: AdCounts; goals: GoalSetup; months: number; lastAt: string | null; connected: boolean; dataset: string | null; problem: string | null; pixels: boolean; tz: string; currency: string; canSetUp: boolean };
type Login = { url: string; user: string; password: string };
type Open = "goals" | "meta" | "test" | "fresh" | "off" | null;

export function AdsView(p: Props) {
  const { pending, run } = useRun();
  const [open, setOpen] = useState<Open>(null);
  const [login, setLogin] = useState<Login | null>(null);
  const [draft, setDraft] = useState({ goals: p.goals, months: String(p.months) });
  const [meta, setMeta] = useState({ dataset: p.dataset ?? "", token: "" });
  const [code, setCode] = useState("");
  const close = () => setOpen(null);
  const showLogin = (fresh: boolean) =>
    run(
      () => adsPasswordAction(fresh),
      (r) => {
        close();
        setLogin(r.data as Login);
      },
    );
  const copy = (what: string, v: string) => void navigator.clipboard.writeText(v).then(() => toast.success(`${what} copied`), () => toast.error("Couldn't copy. Select it instead."));
  const cell = (x: { n: number; cents: number }) => (
    <>
      {x.n.toLocaleString("en-CA")}
      {x.cents > 0 && <span className="block text-[12.5px] text-muted-foreground">{formatMoney(x.cents, p.currency, { showCents: false })}</span>}
    </>
  );
  const none = GOALS.every((g) => !p.google[g].n && !p.meta[g].n);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="What came of it"
          actions={
            p.canSetUp ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setDraft({ goals: p.goals, months: String(p.months) });
                  setOpen("goals");
                }}
              >
                <Pencil /> Choose what counts
              </Button>
            ) : undefined
          }
        />
        {none ? (
          <EmptyState title="Nothing in this time" description="Send your ads to a landing page, a booking page, your shop or a course. Whoever leaves their details there after tapping an ad shows up here." />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>After the tap</TH>
                <TH className="w-[29%] whitespace-normal text-right align-bottom sm:w-1/4">{SITE_NAME.google}</TH>
                <TH className="w-[29%] whitespace-normal text-right align-bottom sm:w-1/4">{SITE_NAME.meta}</TH>
              </TR>
            </THead>
            <TBody>
              {GOALS.map((g) => (
                <TR key={g}>
                  <TD className="align-top font-medium">
                    {GOAL_INFO[g].label}
                    {!p.goals[g].on && <span className="block text-[12.5px] font-normal text-muted-foreground">Not sent back</span>}
                  </TD>
                  <TD className="text-right align-top tabular-nums">{cell(p.google[g])}</TD>
                  <TD className="text-right align-top tabular-nums">{cell(p.meta[g])}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <CardBody className="border-t border-border text-[12.5px] text-muted-foreground">
          Counts up to 90 days after the tap. Facebook and Instagram mark ordinary posts the same way as ads, so those are in here too. A form inside another website only counts when it opens as a pop-up.
        </CardBody>
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Google Ads" actions={p.lastAt ? <Badge tone="success">Picking it up</Badge> : <Badge tone="neutral">Not set up</Badge>} />
          <CardBody className="space-y-3 text-[13.5px]">
            <p className="text-muted-foreground">Google picks up a private file from Squall every day. It holds the ad tap, what came of it and what it was worth. No names, emails or phone numbers.</p>
            {p.lastAt && <p>Last picked up {formatInTz(p.lastAt, p.tz, "MMM d, h:mm a")}.</p>}
            {p.canSetUp && (
              <Button variant="secondary" size="sm" disabled={pending} onClick={() => showLogin(false)}>
                <KeyRound /> Show address and password
              </Button>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Facebook and Instagram"
            actions={
              <>
                {!p.connected ? <Badge tone="neutral">Not connected</Badge> : p.problem ? <Badge tone="warning">Not getting through</Badge> : <Badge tone="success">Connected</Badge>}
                {p.canSetUp && p.connected && (
                  <Dropdown>
                    <DropdownTrigger asChild>
                      <Button size="icon-sm" variant="ghost" aria-label="More for Facebook and Instagram">
                        <MoreHorizontal />
                      </Button>
                    </DropdownTrigger>
                    <DropdownContent>
                      <DropdownItem onSelect={() => { setMeta({ dataset: p.dataset ?? "", token: "" }); setOpen("meta"); }}>
                        <Pencil /> Change
                      </DropdownItem>
                      <DropdownItem onSelect={() => setOpen("off")}>
                        <Unplug /> Disconnect
                      </DropdownItem>
                    </DropdownContent>
                  </Dropdown>
                )}
              </>
            }
          />
          <CardBody className="space-y-3 text-[13.5px]">
            <p className="text-muted-foreground">Squall sends each result to Meta a few minutes after it happens. Meta gets the tap, the page, the kind of browser and what it was worth. No names, emails or phone numbers.</p>
            {p.problem && <Alert tone="warning" title="The last ones didn't go">{p.problem}</Alert>}
            {p.canSetUp && (
              p.connected ? (
                <Button variant="secondary" size="sm" onClick={() => setOpen("test")}>
                  <Send /> Send a test
                </Button>
              ) : (
                <Button variant="secondary" size="sm" onClick={() => setOpen("meta")}>
                  Connect
                </Button>
              )
            )}
          </CardBody>
        </Card>
      </div>

      <Dialog open={open === "goals"} onOpenChange={(o) => !o && close()}>
        <DialogContent title="What counts" description="Only what's switched on goes to Google and Meta.">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() => saveAdGoalsAction({ goals: draft.goals, months: draft.months }), close);
            }}
          >
            <DialogBody className="space-y-5">
              <ul className="divide-y divide-border border-b border-border">
                {GOALS.map((g) => {
                  const x = draft.goals[g];
                  const set = (v: Partial<typeof x>) => setDraft((d) => ({ ...d, goals: { ...d.goals, [g]: { ...x, ...v } } }));
                  return (
                    <li key={g} className="py-3 first:pt-0">
                      <label className="flex items-center justify-between gap-4">
                        <span className="text-[13.5px] font-medium">
                          {GOAL_INFO[g].label}
                          <span className="block text-[12.5px] font-normal text-muted-foreground">{GOAL_INFO[g].what}</span>
                        </span>
                        {/* A name left empty isn't checked once it's off, because nobody can see it there. */}
                        <Switch checked={x.on} onCheckedChange={(on) => set({ on, name: x.name.trim() || GOAL_INFO[g].name })} aria-label={GOAL_INFO[g].label} />
                      </label>
                      {x.on && (
                        <Field label="Its name in Google Ads" htmlFor={`ad-${g}`} className="mt-2">
                          <Input id={`ad-${g}`} value={x.name} onChange={(e) => set({ name: e.target.value })} maxLength={100} />
                        </Field>
                      )}
                    </li>
                  );
                })}
              </ul>
              <Field label="Months a client counts for" htmlFor="ad-months" hint="A client is worth the setup fee plus this many months of their monthly price. It applies to clients from now on.">
                <Input id="ad-months" type="number" inputMode="numeric" min={1} max={60} value={draft.months} onChange={(e) => setDraft((d) => ({ ...d, months: e.target.value }))} className="max-w-28" />
              </Field>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" loading={pending}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!login} onOpenChange={(o) => !o && setLogin(null)}>
        <DialogContent title="Connect Google Ads" description="Google asks for these three when you add the file.">
          {login && (
            <DialogBody className="space-y-5">
              <div className="space-y-3">
                {([["Address", login.url], ["User name", login.user], ["Password", login.password]] as const).map(([what, v]) => (
                  <Field key={what} label={what} htmlFor={`ads-${what}`}>
                    <div className="flex gap-2">
                      <Input id={`ads-${what}`} readOnly value={v} onFocus={(e) => e.target.select()} />
                      <Button type="button" variant="secondary" aria-label={`Copy ${what.toLowerCase()}`} onClick={() => copy(what, v)}>
                        <Copy /> Copy
                      </Button>
                    </div>
                  </Field>
                ))}
              </div>
              <ol className="list-decimal space-y-2 pl-5 text-[13.5px] leading-6">
                <li>In Google Ads, check that auto-tagging is on in your account settings. Without it there is no tap to report on.</li>
                <li>Open Goals, then Summary, and add a conversion action. Choose Import, then CRMs, files, or other data sources.</li>
                <li>Connect a new data source and pick HTTPS. Paste the address, user name and password.</li>
                <li>Add a filter so Conversion Name is one of yours, like {p.goals.won.name}. Match the columns by their names.</li>
                <li>Do the same for each result you want Google to count.</li>
              </ol>
              <p className="text-[12.5px] text-muted-foreground">Google moves these buttons around now and then. The file always holds the last 90 days, and Google skips what it already has. Say in your privacy policy that you do this, and make a new password when somebody who had it leaves.</p>
            </DialogBody>
          )}
          <DialogFooter className="justify-between">
            <Button variant="ghost" onClick={() => { setLogin(null); setOpen("fresh"); }}>
              <RefreshCw /> New password
            </Button>
            <Button onClick={() => setLogin(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={open === "meta"} onOpenChange={(o) => !o && close()}>
        <DialogContent title="Connect Facebook and Instagram" description="Both come from Meta Events Manager.">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() => connectMetaAction(meta), () => { close(); setMeta((m) => ({ ...m, token: "" })); });
            }}
          >
            <DialogBody>
              <Field label="Dataset ID" htmlFor="ad-dataset" required hint="The long number under your dataset's name. A Pixel ID is the same thing.">
                <Input id="ad-dataset" inputMode="numeric" autoComplete="off" value={meta.dataset} onChange={(e) => setMeta((m) => ({ ...m, dataset: e.target.value.replace(/\D/g, "") }))} maxLength={20} />
              </Field>
              <Field label="Access token" htmlFor="ad-token" required={!p.connected} hint={p.connected ? "Leave empty to keep the one you have." : "Open the dataset, then Settings, and look for Generate access token under Conversions API."}>
                <Input id="ad-token" type="password" autoComplete="off" value={meta.token} onChange={(e) => setMeta((m) => ({ ...m, token: e.target.value.trim() }))} maxLength={1000} />
              </Field>
              <p className="text-[12.5px] text-muted-foreground">Meta wants your privacy policy to say that you share what people do on your pages with it.</p>
              {p.pixels && <p className="text-[12.5px] text-muted-foreground">Some of your pages have a Pixel of their own. It already tells Meta when somebody sends the form, so Squall leaves that one out and only sends what comes after.</p>}
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" loading={pending} disabled={!meta.dataset || (!p.connected && !meta.token)}>
                {p.connected ? "Save" : "Connect"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={open === "test"} onOpenChange={(o) => !o && close()}>
        <DialogContent size="sm" title="Send a test" description="In Events Manager, open Test events and copy the code it shows.">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() => testMetaAction(code), close);
            }}
          >
            <DialogBody>
              <Field label="Test code" htmlFor="ad-code" required>
                <Input id="ad-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="TEST12345" maxLength={20} autoComplete="off" />
              </Field>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" loading={pending} disabled={!code.trim()}>
                Send a test
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={open === "fresh" || open === "off"} onOpenChange={(o) => !o && close()}>
        <DialogContent
          size="sm"
          title={open === "off" ? "Disconnect Facebook and Instagram?" : "Make a new password?"}
          description={open === "off" ? "Nothing goes to Meta any more, and the access token is deleted here. What came of your ads still shows on this page." : "The one you have stops working right away. Put the new one in Google Ads, or Google can't pick up the file."}
        >
          <DialogFooter>
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button variant={open === "off" ? "danger" : "primary"} loading={pending} onClick={() => (open === "off" ? run(disconnectMetaAction, close) : showLogin(true))}>
              {open === "off" ? "Disconnect" : "Make a new one"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
