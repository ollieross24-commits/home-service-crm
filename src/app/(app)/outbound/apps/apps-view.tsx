"use client";
import { useState } from "react";
import Link from "next/link";
import { Copy, MoreHorizontal, Pencil, Plus, RefreshCw, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { formatInTz } from "@/lib/dates";
import { APP_FIELDS } from "@/lib/outbound-apps";
import { useRun } from "@/lib/use-run";
import { deleteAppAction, newAppAddressAction, saveAppAction, testAppAction } from "./actions";

type App = { id: string; name: string; direction: "in" | "out"; service: string | null; tag: string | null; asked: boolean; used: number; lastAt: string | null; problem: string | null; url: string | null };
type Draft = { id?: string; direction: "in" | "out"; name: string; url: string; tag: string; asked: boolean };
type Asking = { what: "delete" | "address"; app: App } | null;

const PART = {
  in: { title: "Bring people in", add: "Add a source", empty: "Nothing connected", what: "Leads from Facebook ads, a form on another site or a spreadsheet can land here as prospects." },
  out: { title: "Send people on", add: "Add a destination", empty: "Nothing connected", what: "A workflow can hand a prospect to any app that Make or Zapier works with, like a spreadsheet or your bookkeeping." },
} as const;

export function AppsView({ apps, tags, tz, canSetUp }: { apps: App[]; tags: string[]; tz: string; canSetUp: boolean }) {
  const { pending, run } = useRun();
  const [edit, setEdit] = useState<Draft | null>(null);
  const [shown, setShown] = useState<{ name: string; url: string } | null>(null);
  const [asking, setAsking] = useState<Asking>(null);
  const copy = (url: string) => void navigator.clipboard.writeText(url).then(() => toast.success("Address copied"), () => toast.error("Couldn't copy. Select the address instead."));
  const set = (p: Partial<Draft>) => setEdit((x) => x && { ...x, ...p });
  const save = () =>
    edit &&
    run(
      () => saveAppAction(edit),
      (r) => {
        const { url } = r.data as { url: string | null };
        setEdit(null);
        if (url && !edit.id) setShown({ name: edit.name, url });
      },
    );
  const history = (a: App) => {
    const n = a.direction === "in" ? `${a.used} came in` : `${a.used} sent`;
    return a.lastAt ? `${n}, last ${formatInTz(a.lastAt, tz, "MMM d, h:mm a")}` : "Not used yet";
  };

  return (
    <>
      <PageHeader
        title="Connected apps"
        description="Link other apps to your prospects through Make or Zapier. Make's free plan is enough to start."
        actions={
          <Button asChild variant="secondary">
            <Link href="/outbound/ads">Google and Meta ads</Link>
          </Button>
        }
      />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {(["in", "out"] as const).map((direction) => {
          const rows = apps.filter((a) => a.direction === direction);
          const part = PART[direction];
          return (
            <Card key={direction}>
              <CardHeader
                title={part.title}
                actions={
                  canSetUp ? (
                    <Button size="sm" variant="secondary" onClick={() => setEdit({ direction, name: "", url: "", tag: "", asked: false })}>
                      <Plus /> {part.add}
                    </Button>
                  ) : undefined
                }
              />
              {rows.length === 0 ? (
                <EmptyState title={part.empty} description={part.what} />
              ) : (
                <ul className="divide-y divide-border">
                  {rows.map((a) => (
                    <li key={a.id} className="flex items-start gap-3 px-5 py-3.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-medium">{a.name}</p>
                        <p className="text-[12.5px] text-muted-foreground">{[a.service, history(a), a.tag && `Tag: ${a.tag}`].filter(Boolean).join(". ")}</p>
                        {a.problem && <p className="mt-0.5 text-[12.5px] text-warning">{a.direction === "out" && "The last one didn't go. "}{a.problem}</p>}
                      </div>
                      {canSetUp && (
                        <>
                          {a.url && (
                            <Button size="sm" variant="secondary" onClick={() => setShown({ name: a.name, url: a.url! })}>
                              Address
                            </Button>
                          )}
                          {a.direction === "out" && (
                            <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => testAppAction(a.id))}>
                              <Send /> Send a test
                            </Button>
                          )}
                          <Dropdown>
                            <DropdownTrigger asChild>
                              <Button variant="ghost" size="icon-sm" aria-label={`More for ${a.name}`}>
                                <MoreHorizontal />
                              </Button>
                            </DropdownTrigger>
                            <DropdownContent>
                              <DropdownItem onSelect={() => setEdit({ id: a.id, direction: a.direction, name: a.name, url: "", tag: a.tag ?? "", asked: a.asked })}>
                                <Pencil /> Edit
                              </DropdownItem>
                              {a.direction === "in" && (
                                <DropdownItem onSelect={() => setAsking({ what: "address", app: a })}>
                                  <RefreshCw /> New address
                                </DropdownItem>
                              )}
                              <DropdownItem onSelect={() => setAsking({ what: "delete", app: a })}>
                                <Trash2 /> Remove
                              </DropdownItem>
                            </DropdownContent>
                          </Dropdown>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          );
        })}
      </div>

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent title={edit?.id ? `Edit ${edit.direction === "in" ? "source" : "destination"}` : edit ? PART[edit.direction].add : ""}>
          {edit && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                save();
              }}
            >
              <DialogBody>
                <Field label="Name" htmlFor="app-name" required>
                  <Input id="app-name" value={edit.name} onChange={(e) => set({ name: e.target.value })} maxLength={60} placeholder={edit.direction === "in" ? "Facebook ads" : "Lead spreadsheet"} />
                </Field>
                {edit.direction === "out" ? (
                  <Field label="Webhook address" htmlFor="app-url" required={!edit.id} hint={edit.id ? "Leave empty to keep the one you have." : "In Make, start a scenario with Webhooks. In Zapier, start a Zap with Webhooks by Zapier, which needs a paid plan. Then paste the address it gives you."}>
                    <Input id="app-url" type="url" value={edit.url} onChange={(e) => set({ url: e.target.value })} maxLength={500} autoComplete="off" />
                  </Field>
                ) : (
                  <>
                    <Field label="Tag them" htmlFor="app-tag">
                      <Input id="app-tag" list="app-tags" value={edit.tag} onChange={(e) => set({ tag: e.target.value })} maxLength={40} />
                      <datalist id="app-tags">
                        {tags.map((t) => (
                          <option key={t} value={t} />
                        ))}
                      </datalist>
                    </Field>
                    <label className="flex items-start justify-between gap-4">
                      <span>
                        <span className="block text-[13.5px] font-medium">These people asked to hear from you</span>
                        <span className="block text-[12.5px] leading-5 text-muted-foreground">Turn on for ads and forms where they left their details. It lets you email them for six months. Leave off for lists you found or bought.</span>
                      </span>
                      <Switch checked={edit.asked} onCheckedChange={(asked) => set({ asked })} aria-label="These people asked to hear from you" />
                    </label>
                  </>
                )}
              </DialogBody>
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => setEdit(null)}>
                  Cancel
                </Button>
                <Button type="submit" loading={pending} disabled={!edit.name.trim() || (edit.direction === "out" && !edit.id && !edit.url.trim())}>
                  Save
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!shown} onOpenChange={(o) => !o && setShown(null)}>
        <DialogContent title={shown ? `Address for ${shown.name}` : ""} description="In Make, add an HTTP step that sends a POST here. In Zapier, add a Webhooks step that does the same.">
          {shown && (
            <DialogBody>
              <div className="flex gap-2">
                <Input readOnly aria-label="Address" value={shown.url} onFocus={(e) => e.target.select()} />
                <Button variant="secondary" onClick={() => copy(shown.url)}>
                  <Copy /> Copy
                </Button>
              </div>
              <div className="space-y-2 text-[13.5px] leading-6">
                <p>
                  Name the fields like this: <span className="font-medium">{APP_FIELDS.join(", ")}</span>. Each person needs an email or a phone number.
                </p>
                <p>Your own fields fill in when the names match. Anything else is kept in the person&apos;s history.</p>
                <p className="text-muted-foreground">Anyone with this address can add prospects, so share it only with the app that needs it.</p>
              </div>
            </DialogBody>
          )}
          <DialogFooter>
            <Button onClick={() => setShown(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!asking} onOpenChange={(o) => !o && setAsking(null)}>
        <DialogContent size="sm" title={asking?.what === "address" ? "Make a new address?" : `Remove ${asking?.app.name ?? ""}?`} description={asking?.what === "address" ? "The one you have stops working right away. Put the new one in Make or Zapier." : asking?.app.direction === "in" ? "Its address stops working. The people it brought in stay." : "Workflows can't send anyone to it any more."}>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAsking(null)}>
              Cancel
            </Button>
            <Button
              variant={asking?.what === "address" ? "primary" : "danger"}
              loading={pending}
              onClick={() => {
                const { what, app } = asking!;
                if (what === "delete") run(() => deleteAppAction(app.id), () => setAsking(null));
                else run(() => newAppAddressAction(app.id), (r) => { setAsking(null); setShown({ name: app.name, url: (r.data as { url: string }).url }); });
              }}
            >
              {asking?.what === "address" ? "Make a new one" : "Remove"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
