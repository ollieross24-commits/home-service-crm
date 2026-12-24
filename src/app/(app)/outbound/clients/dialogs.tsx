"use client";
import { useState, type ReactNode } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { Checkbox, Switch } from "@/components/ui/switch";
import { INDUSTRIES, type Industry } from "@/lib/industries";
import { COUNTRY_LIST, type CountryCode } from "@/lib/regions";
import { useRun } from "@/lib/use-run";
import { captureTemplateAction, changeClientPlanAction, createClientAction, loadIntoClientAction, pauseClientAction, savePlanAction } from "./actions";
import { setReferrerAction } from "../affiliates/actions";
import type { Account, Plan, Template, Won } from "./clients-view";

export type Invite = { inviteUrl: string; emailed: boolean; emailError: string | null };

const dollars = (c: number) => (c % 100 ? (c / 100).toFixed(2) : String(c / 100));

function Shell({ title, description, submit, pending, disabled, onSubmit, onClose, children }: { title: string; description?: string; submit: string; pending: boolean; disabled?: boolean; onSubmit: () => void; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={title} description={description}>
        <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
          <DialogBody>{children}</DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={pending} disabled={disabled}>
              {submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Money({ id, value, onChange, placeholder }: { id: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-2 text-[14px] text-muted-foreground">$</span>
      <Input id={id} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="pl-6 tabular-nums" />
    </div>
  );
}

export function PlanDialog({ plan, templates, onClose }: { plan: Plan | null; templates: Template[]; onClose: () => void }) {
  const { pending, run } = useRun();
  const [v, setV] = useState({
    name: plan?.name ?? "",
    blurb: plan?.blurb ?? "",
    price: plan ? dollars(plan.priceCents) : "",
    setup: plan?.setupCents ? dollars(plan.setupCents) : "",
    trialDays: plan ? String(plan.trialDays) : "14",
    maxPeople: plan?.maxPeople ? String(plan.maxPeople) : "",
    includes: plan?.includes.join("\n") ?? "",
    templateId: plan?.templateId ?? "",
    selfServe: plan?.selfServe ?? false,
  });
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  return (
    <Shell title={plan ? "Edit plan" : "New plan"} description={plan?.clients ? "Clients already on it keep the price they joined at." : "Prices are in Canadian dollars, before tax."} submit="Save plan" pending={pending} disabled={!v.name.trim() || !v.price.trim()} onSubmit={() => run(() => savePlanAction({ id: plan?.id, ...v }), onClose)} onClose={onClose}>
      <Field label="Plan name" htmlFor="cp-name" required>
        <Input id="cp-name" value={v.name} onChange={(e) => set({ name: e.target.value })} placeholder="Growth" maxLength={60} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Price a month" htmlFor="cp-price" required>
          <Money id="cp-price" value={v.price} onChange={(price) => set({ price })} placeholder="197" />
        </Field>
        <Field label="Setup fee, once" htmlFor="cp-setup">
          <Money id="cp-setup" value={v.setup} onChange={(setup) => set({ setup })} placeholder="0" />
        </Field>
        <Field label="Free trial, days" htmlFor="cp-trial">
          <Input id="cp-trial" inputMode="numeric" value={v.trialDays} onChange={(e) => set({ trialDays: e.target.value })} className="tabular-nums" />
        </Field>
        <Field label="Most people" htmlFor="cp-people">
          <Input id="cp-people" inputMode="numeric" value={v.maxPeople} onChange={(e) => set({ maxPeople: e.target.value })} placeholder="Any" className="tabular-nums" />
        </Field>
      </div>
      <Field label="One line about it" htmlFor="cp-blurb">
        <Input id="cp-blurb" value={v.blurb} onChange={(e) => set({ blurb: e.target.value })} maxLength={200} placeholder="Everything a small crew needs to book and bill" />
      </Field>
      <Field label="What's included, one per line" htmlFor="cp-inc">
        <Textarea id="cp-inc" rows={4} value={v.includes} onChange={(e) => set({ includes: e.target.value })} placeholder={"Scheduling and invoices\nReview requests\nSetup done for you"} />
      </Field>
      {templates.length > 0 && (
        <Field label="Template for new accounts" htmlFor="cp-tpl">
          <Select id="cp-tpl" value={v.templateId} onChange={(e) => set({ templateId: e.target.value })}>
            <option value="">None</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <label className="flex items-start gap-3 text-[13.5px]">
        <Switch checked={v.selfServe} onCheckedChange={(selfServe) => set({ selfServe })} aria-describedby="cp-self" />
        <span>
          <span className="font-medium">Let people sign up by themselves</span>
          <span id="cp-self" className="block text-muted-foreground">
            Gives the plan its own page with a link you can share. Anyone with the link can join.
          </span>
        </span>
      </label>
    </Shell>
  );
}

export function TemplateDialog({ template, sources, onClose }: { template: Template | null; sources: { id: string; name: string }[]; onClose: () => void }) {
  const { pending, run } = useRun();
  const [name, setName] = useState(template?.name ?? "");
  const [description, setDescription] = useState(template?.description ?? "");
  const [sourceOrgId, setSource] = useState(sources.find((s) => s.id === template?.sourceOrgId)?.id ?? sources[0]?.id ?? "");
  return (
    <Shell title={template ? "Copy the setup again" : "New template"} description="Copies services and prices, checklists, stages, own fields, saved replies, agreements, forms, automations, hours and booking settings." submit={template ? "Replace the template" : "Save template"} pending={pending} disabled={!name.trim() || !sourceOrgId} onSubmit={() => run(() => captureTemplateAction({ id: template?.id, name, description, sourceOrgId }), onClose)} onClose={onClose}>
      {sources.length === 0 ? (
        <Alert title="You need a business to copy">Add a business from the menu at the top left, set it up the way you want clients to start, then come back.</Alert>
      ) : (
        <>
          <Field label="Business to copy" htmlFor="ct-src" required>
            <Select id="ct-src" value={sourceOrgId} onChange={(e) => setSource(e.target.value)}>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Template name" htmlFor="ct-name" required>
            <Input id="ct-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Window cleaning starter" maxLength={80} />
          </Field>
          <Field label="Note to yourself" htmlFor="ct-desc">
            <Input id="ct-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} />
          </Field>
          <p className="text-[13px] text-muted-foreground">Customers, jobs, money, team, phone numbers and keys are never copied. Check the wording of forms, replies and agreements for that business&apos;s own name.</p>
        </>
      )}
    </Shell>
  );
}

export function NewClientDialog({ plans, templates, won, from, onClose, onDone }: { plans: Plan[]; templates: Template[]; won: Won[]; from: string | null; onClose: () => void; onDone: (name: string, i: Invite) => void }) {
  const { pending, run } = useRun();
  const seed = won.find((w) => w.id === from);
  const region = COUNTRY_LIST.find((c) => c.regions.some((r) => r[0] === seed?.region?.toUpperCase()));
  const [v, setV] = useState({
    prospectId: seed?.id ?? "",
    name: seed?.company ?? "",
    ownerName: seed?.contact ?? "",
    ownerEmail: seed?.email ?? "",
    country: (region?.code ?? "CA") as CountryCode,
    province: region ? seed!.region!.toUpperCase() : "PE",
    planId: plans[0]?.id ?? "",
    price: "",
    setup: "",
    templateId: plans[0]?.templateId ?? "",
    emailInvite: false,
  });
  const [industries, setIndustries] = useState<Industry[]>(["exterior_cleaning"]);
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  const plan = plans.find((p) => p.id === v.planId);
  const country = COUNTRY_LIST.find((c) => c.code === v.country)!;
  const pick = (id: string) => {
    const w = won.find((x) => x.id === id);
    set({ prospectId: id, ...(w ? { name: w.company, ownerName: w.contact ?? "", ownerEmail: w.email ?? "" } : {}) });
  };
  return (
    <Shell title="Open an account" description="You're added to it so you can finish the setup. Their free trial starts when they join." submit="Open account" pending={pending} disabled={!v.name.trim() || !v.ownerName.trim() || !v.ownerEmail.trim() || !industries.length} onSubmit={() => run(() => createClientAction({ ...v, industries }), (r) => onDone(v.name, r.data as Invite))} onClose={onClose}>
      {won.length > 0 && (
        <Field label="Won prospect" htmlFor="nc-pro">
          <Select id="nc-pro" value={v.prospectId} onChange={(e) => pick(e.target.value)}>
            <option value="">Someone else</option>
            {won.map((w) => (
              <option key={w.id} value={w.id}>
                {w.company}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label="Business name" htmlFor="nc-name" required>
        <Input id="nc-name" value={v.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Owner's name" htmlFor="nc-owner" required>
          <Input id="nc-owner" value={v.ownerName} onChange={(e) => set({ ownerName: e.target.value })} maxLength={120} />
        </Field>
        <Field label="Owner's email" htmlFor="nc-email" required>
          <Input id="nc-email" type="email" value={v.ownerEmail} onChange={(e) => set({ ownerEmail: e.target.value })} />
        </Field>
        <Field label="Country" htmlFor="nc-country">
          <Select id="nc-country" value={v.country} onChange={(e) => set({ country: e.target.value as CountryCode, province: COUNTRY_LIST.find((c) => c.code === e.target.value)!.regions[0][0] })}>
            {COUNTRY_LIST.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={v.country === "US" ? "State" : "Province"} htmlFor="nc-prov">
          <Select id="nc-prov" value={v.province} onChange={(e) => set({ province: e.target.value })}>
            {country.regions.map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-[13px] font-medium">What they do</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {INDUSTRIES.map((i) => (
            <label key={i.key} className="flex items-center gap-2 text-[13.5px]">
              <Checkbox checked={industries.includes(i.key)} onCheckedChange={(on) => setIndustries((x) => (on === true ? [...x, i.key] : x.filter((k) => k !== i.key)))} /> {i.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Plan" htmlFor="nc-plan" required>
          <Select id="nc-plan" value={v.planId} onChange={(e) => set({ planId: e.target.value, templateId: plans.find((p) => p.id === e.target.value)?.templateId ?? v.templateId })}>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Price a month" htmlFor="nc-price">
          <Money id="nc-price" value={v.price} onChange={(price) => set({ price })} placeholder={plan ? dollars(plan.priceCents) : ""} />
        </Field>
        <Field label="Setup fee" htmlFor="nc-setup">
          <Money id="nc-setup" value={v.setup} onChange={(setup) => set({ setup })} placeholder={plan ? dollars(plan.setupCents) : ""} />
        </Field>
      </div>
      {templates.length > 0 && (
        <Field label="Template" htmlFor="nc-tpl">
          <Select id="nc-tpl" value={v.templateId} onChange={(e) => set({ templateId: e.target.value })}>
            <option value="">None, use Squall&apos;s starter setup</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <label className="flex items-center gap-2 text-[13.5px]">
        <Checkbox checked={v.emailInvite} onCheckedChange={(c) => set({ emailInvite: c === true })} /> Email them the invitation now
      </label>
      <p className="text-[13px] text-muted-foreground">Leave it off to finish the setup first. You get a link you can send yourself either way.</p>
    </Shell>
  );
}

export function SentByDialog({ account, affiliates, onClose }: { account: Account; affiliates: { id: string; name: string }[]; onClose: () => void }) {
  const { pending, run } = useRun();
  const [id, setId] = useState(account.sentBy?.id ?? "");
  const known = account.sentBy && !affiliates.some((a) => a.id === account.sentBy!.id) ? [account.sentBy, ...affiliates] : affiliates;
  return (
    <Shell title={`Who sent ${account.name}?`} description="They earn on payments from now on. Anything already earned stays with whoever had it." submit="Save" pending={pending} disabled={id === (account.sentBy?.id ?? "")} onClose={onClose} onSubmit={() => run(() => setReferrerAction(account.id, id || null), onClose)}>
      <Field label="Affiliate" htmlFor="sb-who">
        <Select id="sb-who" value={id} onChange={(e) => setId(e.target.value)}>
          <option value="">Nobody</option>
          {known.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>
      </Field>
    </Shell>
  );
}

export function InviteDialog({ name, invite, onCopy, onClose }: { name: string; invite: Invite; onCopy: (t: string) => void; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Invitation for ${name}`} description="The link makes its reader the account's owner, so send it only to them. It works for 7 days.">
        <DialogBody>
          {invite.emailed && <Alert tone="success" title="Emailed to their owner" />}
          {invite.emailError && <Alert tone="warning" title="The email didn't go out">{invite.emailError} Send them the link yourself.</Alert>}
          <Field label="Their link" htmlFor="ci-link">
            <div className="flex gap-2">
              <Input id="ci-link" readOnly value={invite.inviteUrl} onFocus={(e) => e.target.select()} />
              <Button type="button" variant="secondary" onClick={() => onCopy(invite.inviteUrl)}>
                <Copy /> Copy
              </Button>
            </div>
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ChangePlanDialog({ account, plans, onClose }: { account: Account; plans: Plan[]; onClose: () => void }) {
  const { pending, run } = useRun();
  const [planId, setPlan] = useState(plans.find((p) => p.id === account.planId)?.id ?? plans[0].id);
  const [price, setPrice] = useState("");
  const plan = plans.find((p) => p.id === planId)!;
  return (
    <Shell title={`Change ${account.name}'s plan`} description="If they're paying already, the new price starts on their next bill." submit="Change plan" pending={pending} onSubmit={() => run(() => changeClientPlanAction(account.id, { planId, price }), onClose)} onClose={onClose}>
      <Field label="Plan" htmlFor="ch-plan">
        <Select id="ch-plan" value={planId} onChange={(e) => setPlan(e.target.value)}>
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Price a month" htmlFor="ch-price" hint={`They pay $${dollars(account.priceCents)} now. Leave it blank for the plan's own price.`}>
        <Money id="ch-price" value={price} onChange={setPrice} placeholder={dollars(plan.priceCents)} />
      </Field>
    </Shell>
  );
}

export function PauseDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const { pending, run } = useRun();
  const [reason, setReason] = useState("");
  return (
    <Shell title={`Pause ${account.name}?`} description="They can still sign in and look, but can't change anything. Their card keeps being charged unless their plan is cancelled." submit="Pause account" pending={pending} disabled={!reason.trim()} onSubmit={() => run(() => pauseClientAction(account.id, reason), onClose)} onClose={onClose}>
      <Field label="Reason, which they'll see" htmlFor="pc-why" required>
        <Input id="pc-why" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="The last two payments didn't go through" maxLength={300} />
      </Field>
    </Shell>
  );
}

export function LoadTemplateDialog({ account, templates, onClose }: { account: Account; templates: Template[]; onClose: () => void }) {
  const { pending, run } = useRun();
  const [id, setId] = useState(templates[0].id);
  return (
    <Shell title={`Add a template to ${account.name}`} description="Adds only what they don't have yet. Nothing of theirs changes, and new automations arrive switched off." submit="Add what's missing" pending={pending} onSubmit={() => run(() => loadIntoClientAction(account.id, id), onClose)} onClose={onClose}>
      <Field label="Template" htmlFor="lt-id" hint={templates.find((t) => t.id === id)?.holds}>
        <Select id="lt-id" value={id} onChange={(e) => setId(e.target.value)}>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
      </Field>
    </Shell>
  );
}
