"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ClipboardList,
  Download,
  FileSignature,
  Pencil,
  PlayCircle,
  Plus,
  RotateCcw,
  Trash2,
  Trophy,
} from "lucide-react";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextAreaField, TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, EmptyState } from "@/components/ui/misc";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Checkbox,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/switch";
import { Select } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { AgreementForm } from "./agreement-form";
import {
  archiveOnboardingItemAction,
  saveOnboardingItemAction,
  setRoleMenuAction,
  setSignerAction,
} from "./actions";

// ---------- Onboarding ----------

export type OnboardingItem = {
  id: string;
  kind: "agreement" | "video" | "task";
  title: string;
  body: string | null;
  url: string | null;
  required: boolean;
  /** The business's own PDF, when the agreement is one. */
  fileName: string | null;
  /** Null means everyone. */
  assignedUserIds: string[] | null;
};
export type OnboardingData = {
  items: OnboardingItem[];
  done: {
    itemId: string;
    userId: string;
    signedName: string | null;
    completedAt: string;
  }[];
  people: { userId: string; name: string; color: string | null }[];
  signer: { name: string; title?: string } | null;
  companyName: string;
};

const KIND = {
  agreement: { label: "Agreement", icon: FileSignature, add: "Add agreement" },
  video: {
    label: "Training video",
    icon: PlayCircle,
    add: "Add training video",
  },
  task: { label: "Task", icon: ClipboardList, add: "Add task" },
} as const;

export function OnboardingPanel({
  data,
  canManage,
}: {
  data: OnboardingData;
  canManage: boolean;
}) {
  const [editing, setEditing] = useState<
    OnboardingItem | { kind: OnboardingItem["kind"] } | null
  >(null);
  const [view, setView] = useState("people");
  const router = useRouter();
  const [pending, start] = useTransition();
  const doneBy = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const d of data.done)
      m.set(d.userId, (m.get(d.userId) ?? new Set()).add(d.itemId));
    return m;
  }, [data.done]);
  const forPerson = (i: OnboardingItem, userId: string) => !i.assignedUserIds || i.assignedUserIds.includes(userId);

  const remove = (id: string) =>
    start(async () => {
      if (!confirm("Remove this from onboarding? Signed copies are kept."))
        return;
      const r = await archiveOnboardingItemAction(id);
      if (r.ok) toast.success("Removed");
      else toast.error(r.message ?? "Couldn't remove it");
      router.refresh();
    });

  return (
    <div className="space-y-4">
      <Tabs value={view} onValueChange={setView}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList className="border-0">
            <TabsTrigger value="people">People</TabsTrigger>
            <TabsTrigger value="agreement">Agreements</TabsTrigger>
            <TabsTrigger value="video">Training videos</TabsTrigger>
            <TabsTrigger value="task">Checklist</TabsTrigger>
          </TabsList>
          {canManage && view !== "people" && (
            <Button
              size="sm"
              onClick={() =>
                setEditing({ kind: view as OnboardingItem["kind"] })
              }
            >
              <Plus /> {KIND[view as OnboardingItem["kind"]].add}
            </Button>
          )}
        </div>

        <TabsContent value="people" className="mt-3">
          <Card>
            {data.items.length === 0 ? (
              <EmptyState
                title="Nothing to onboard yet"
                description="Add the agreements new people sign, the videos they watch and the jobs they do in their first week. Everyone sees theirs on My day."
              />
            ) : (
              <ul className="divide-y divide-border">
                {data.people.map((p) => {
                  const mine = doneBy.get(p.userId) ?? new Set<string>();
                  const theirs = data.items.filter((i) => forPerson(i, p.userId));
                  const required = theirs.filter((i) => i.required);
                  const n = required.filter((i) => mine.has(i.id)).length;
                  const pct = required.length
                    ? Math.round((n / required.length) * 100)
                    : 100;
                  return (
                    <li
                      key={p.userId}
                      className="flex flex-wrap items-center gap-3 px-4 py-3"
                    >
                      <Avatar name={p.name} color={p.color} size={30} />
                      <div className="min-w-40 flex-1">
                        <p className="text-[14px] font-medium">{p.name}</p>
                        <div className="mt-1 flex items-center gap-2">
                          <div
                            className="h-1.5 w-32 overflow-hidden rounded-full bg-surface-2"
                            role="progressbar"
                            aria-valuenow={pct}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`${p.name} onboarding`}
                          >
                            <div
                              className={cn(
                                "goal-fill h-full rounded-full",
                                pct === 100 ? "bg-success" : "bg-primary",
                              )}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-[12.5px] text-muted-foreground tabular">
                            {n} of {required.length} required
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {theirs.map((i) => {
                          const Icon = KIND[i.kind].icon;
                          const ok = mine.has(i.id);
                          return (
                            <span
                              key={i.id}
                              title={`${i.title}: ${ok ? "done" : "not yet"}`}
                              className={cn(
                                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px]",
                                ok
                                  ? "border-success/30 bg-success-soft text-success"
                                  : "border-border text-muted-foreground",
                              )}
                            >
                              {ok ? (
                                <CheckCircle2 className="size-3" aria-hidden />
                              ) : (
                                <Icon className="size-3" aria-hidden />
                              )}
                              <span className="max-w-32 truncate">
                                {i.title}
                              </span>
                            </span>
                          );
                        })}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </TabsContent>

        {(["agreement", "video", "task"] as const).map((k) => (
          <TabsContent key={k} value={k} className="mt-3 space-y-4">
            {k === "agreement" && (
              <SignerCard
                signer={data.signer}
                companyName={data.companyName}
                canManage={canManage}
              />
            )}
            <Card>
              {data.items.filter((i) => i.kind === k).length === 0 ? (
                <EmptyState
                  title={
                    k === "agreement"
                      ? "No agreements yet"
                      : k === "video"
                        ? "No training videos yet"
                        : "No checklist yet"
                  }
                  description={
                    k === "agreement"
                      ? "Upload your contractor or employment agreement, safety policy or code of conduct as a PDF, or paste the text. New people print their name on their phone to sign, and one signature covers every agreement waiting for them."
                      : k === "video"
                        ? "Link videos from YouTube, Vimeo, Loom or Google Drive: how you wash a house, ladder safety, talking to customers."
                        : "First-week jobs: get a uniform, ride along with a lead, learn the truck."
                  }
                  action={
                    canManage ? (
                      <Button size="sm" onClick={() => setEditing({ kind: k })}>
                        <Plus /> {KIND[k].add}
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <ul className="divide-y divide-border">
                  {data.items
                    .filter((i) => i.kind === k)
                    .map((i) => {
                      const Icon = KIND[i.kind].icon;
                      const signed = data.done.filter(
                        (d) => d.itemId === i.id,
                      ).length;
                      const audience = data.people.filter((p) => forPerson(i, p.userId));
                      return (
                        <li
                          key={i.id}
                          className="flex items-start gap-3 px-4 py-3"
                        >
                          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary">
                            <Icon className="size-4" aria-hidden />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="flex flex-wrap items-center gap-2 text-[14px] font-medium">
                              {i.title}{" "}
                              {i.required ? (
                                <Badge tone="info">Required</Badge>
                              ) : (
                                <Badge>Optional</Badge>
                              )}
                            </p>
                            <p className="text-[12.5px] text-muted-foreground">
                              {k === "agreement"
                                ? `Signed by ${signed} of ${audience.length}`
                                : `Done by ${signed} of ${audience.length}`}
                              {i.assignedUserIds && ` · Only ${audience.map((p) => p.name).join(", ") || "nobody"}`}
                              {i.fileName && (
                                <>
                                  {" · "}
                                  <a
                                    href={`/api/onboarding/${i.id}/file`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-primary hover:underline"
                                  >
                                    PDF: {i.fileName}
                                  </a>
                                </>
                              )}
                              {i.url && (
                                <>
                                  {" · "}
                                  <a
                                    href={i.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-primary hover:underline"
                                  >
                                    Open video
                                  </a>
                                </>
                              )}
                            </p>
                            {k === "agreement" && signed > 0 && (
                              <details className="mt-1.5 text-[12.5px]">
                                <summary className="cursor-pointer text-primary hover:underline">Signed copies</summary>
                                <ul className="mt-1 space-y-0.5">
                                  {data.done
                                    .filter((d) => d.itemId === i.id)
                                    .map((d) => (
                                      <li key={d.userId} className="flex flex-wrap items-center gap-2">
                                        <span>
                                          {data.people.find((p) => p.userId === d.userId)?.name ?? d.signedName}
                                        </span>
                                        <a
                                          href={`/api/onboarding/${i.id}/signed/${d.userId}`}
                                          className="inline-flex items-center gap-1 text-primary hover:underline"
                                        >
                                          <Download className="size-3" aria-hidden /> PDF
                                        </a>
                                      </li>
                                    ))}
                                </ul>
                              </details>
                            )}
                          </div>
                          {canManage && (
                            <div className="flex gap-1">
                              <Button
                                size="icon"
                                variant="ghost"
                                aria-label={`Edit ${i.title}`}
                                onClick={() => setEditing(i)}
                              >
                                <Pencil />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                aria-label={`Remove ${i.title}`}
                                disabled={pending}
                                onClick={() => remove(i.id)}
                              >
                                <Trash2 />
                              </Button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                </ul>
              )}
            </Card>
          </TabsContent>
        ))}
      </Tabs>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent
          title={
            editing && "id" in editing
              ? `Edit ${KIND[editing.kind].label.toLowerCase()}`
              : editing
                ? KIND[editing.kind].add
                : ""
          }
        >
          {editing && editing.kind === "agreement" && (
            <AgreementForm
              key={"id" in editing ? editing.id : "new"}
              people={data.people}
              draft={
                "id" in editing
                  ? { id: editing.id, title: editing.title, body: editing.body, required: editing.required, fileName: editing.fileName, assignedUserIds: editing.assignedUserIds }
                  : { title: "", body: null, required: true, fileName: null, assignedUserIds: null }
              }
              onDone={() => setEditing(null)}
            />
          )}
          {editing && editing.kind !== "agreement" && (
            <ActionForm
              action={saveOnboardingItemAction}
              onSuccess={() => setEditing(null)}
            >
              <DialogBody className="space-y-3">
                <input
                  type="hidden"
                  name="id"
                  value={"id" in editing ? editing.id : ""}
                />
                <input type="hidden" name="kind" value={editing.kind} />
                <TextField
                  name="title"
                  label="Title"
                  required
                  defaultValue={"id" in editing ? editing.title : ""}
                  placeholder={
                    editing.kind === "video"
                      ? "How we soft wash a house"
                      : "Ride along with a crew lead"
                  }
                />
                {editing.kind === "video" && (
                  <TextField
                    name="url"
                    label="Video link"
                    required
                    type="url"
                    defaultValue={"id" in editing ? (editing.url ?? "") : ""}
                    placeholder="https://youtu.be/…"
                  />
                )}
                <TextAreaField
                  name="body"
                  label="Notes"
                  rows={4}
                  defaultValue={"id" in editing ? (editing.body ?? "") : ""}
                />
                <label className="flex items-center gap-2 text-[13.5px]">
                  <Checkbox
                    name="required"
                    defaultChecked={"id" in editing ? editing.required : true}
                  />{" "}
                  Required before they start
                </label>
                <FormError />
              </DialogBody>
              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setEditing(null)}
                >
                  Cancel
                </Button>
                <SubmitButton>Save</SubmitButton>
              </DialogFooter>
            </ActionForm>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SignerCard({
  signer,
  companyName,
  canManage,
}: {
  signer: { name: string; title?: string } | null;
  companyName: string;
  canManage: boolean;
}) {
  const [edit, setEdit] = useState(!signer);
  return (
    <Card>
      <CardHeader
        title="Company signature"
        description={`Signs every agreement for ${companyName}. People see it next to their own signature.`}
      />
      <CardBody>
        {signer && !edit ? (
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="signature text-[30px] leading-none">
                {signer.name}
              </p>
              <p className="mt-1 border-t border-border pt-1 text-[12.5px] text-muted-foreground">
                {signer.name}
                {signer.title ? `, ${signer.title}` : ""} for {companyName}
              </p>
            </div>
            {canManage && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setEdit(true)}
              >
                Change
              </Button>
            )}
          </div>
        ) : canManage ? (
          <ActionForm
            action={setSignerAction}
            onSuccess={() => setEdit(false)}
            className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          >
            <TextField
              name="name"
              label="Full name"
              required
              defaultValue={signer?.name ?? ""}
            />
            <TextField
              name="title"
              label="Title"
              defaultValue={signer?.title ?? ""}
              placeholder="Owner"
            />
            <SubmitButton>Save signature</SubmitButton>
          </ActionForm>
        ) : (
          <p className="text-[13.5px] text-muted-foreground">
            The owner hasn&apos;t added a company signature yet.
          </p>
        )}
      </CardBody>
    </Card>
  );
}

// ---------- Leaderboard ----------

export type LeaderRow = {
  userId: string;
  name: string;
  color: string | null;
  jobs: number;
  revenueCents: number | null;
  estimatesWon: number;
  soldCents: number | null;
  leads: number;
};

export function LeaderboardPanel({
  rows,
  showMoney,
  currency,
}: {
  rows: LeaderRow[];
  showMoney: boolean;
  currency: string;
}) {
  const fmt = (c: number) =>
    (c / 100).toLocaleString("en-CA", {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      maximumFractionDigits: 0,
    });
  const score = (r: LeaderRow) =>
    showMoney
      ? (r.revenueCents ?? 0) + (r.soldCents ?? 0)
      : r.jobs * 3 + r.estimatesWon * 2 + r.leads;
  const top = Math.max(1, ...rows.map(score));
  const active = rows.filter((r) => score(r) > 0);
  return (
    <Card>
      <CardHeader
        title="This month"
        description={
          showMoney
            ? "Work finished (split across the crew) plus estimates won as the salesperson."
            : "Jobs finished, estimates won and leads added."
        }
      />
      {active.length === 0 ? (
        <EmptyState
          icon={<Trophy className="size-5" />}
          title="No scores yet this month"
          description="Finish a job or win an estimate and the board starts filling in."
        />
      ) : (
        <ol className="divide-y divide-border">
          {active.map((r, i) => (
            <li key={r.userId} className="flex items-center gap-3 px-4 py-3">
              <span
                className={cn("rank-badge", i < 3 && `rank-${i + 1}`)}
                aria-label={`Rank ${i + 1}`}
              >
                {i + 1}
              </span>
              <Avatar name={r.name} color={r.color} size={30} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate text-[14px] font-medium">{r.name}</p>
                  {showMoney && (
                    <p className="text-[15px] font-semibold tabular">
                      {fmt((r.revenueCents ?? 0) + (r.soldCents ?? 0))}
                    </p>
                  )}
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <div
                    className="goal-fill h-full rounded-full bg-primary"
                    style={{ width: `${Math.max(3, (score(r) / top) * 100)}%` }}
                  />
                </div>
                <p className="mt-1 text-[12.5px] text-muted-foreground">
                  {r.jobs} {r.jobs === 1 ? "job" : "jobs"} done
                  {showMoney && r.revenueCents
                    ? ` (${fmt(r.revenueCents)})`
                    : ""}{" "}
                  · {r.estimatesWon} won
                  {showMoney && r.soldCents
                    ? ` (${fmt(r.soldCents)})`
                    : ""} · {r.leads} {r.leads === 1 ? "lead" : "leads"}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

// ---------- Menus by role ----------

export type MenuPage = {
  key: string;
  label: string;
  group: string;
  anyOf: string[];
};

export function MenusPanel({
  roles,
  pages,
  menus,
  canManage,
}: {
  roles: { key: string; name: string; permissions: string[] }[];
  pages: MenuPage[];
  menus: Record<string, string[]>;
  canManage: boolean;
}) {
  const editable = roles.filter((r) => r.key !== "owner");
  const [roleKey, setRoleKey] = useState(editable[0]?.key ?? "");
  const role = editable.find((r) => r.key === roleKey);
  const allowed = role
    ? pages.filter(
        (p) =>
          role.permissions.includes("*") ||
          p.anyOf.some((a) => role.permissions.includes(a)),
      )
    : [];
  const [picked, setPicked] = useState<Record<string, Set<string>>>({});
  const current =
    picked[roleKey] ?? new Set(menus[roleKey] ?? allowed.map((p) => p.key));
  const router = useRouter();
  const [pending, start] = useTransition();
  const toggle = (k: string) =>
    setPicked((s) => {
      const next = new Set(current);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return { ...s, [roleKey]: next };
    });
  const save = (reset: boolean) =>
    start(async () => {
      const r = await setRoleMenuAction(roleKey, reset ? null : [...current]);
      if (r.ok) toast.success(r.message ?? "Saved");
      else toast.error(r.message ?? "Couldn't save");
      if (reset)
        setPicked((s) => ({
          ...s,
          [roleKey]: undefined as unknown as Set<string>,
        }));
      router.refresh();
    });
  const groups = [...new Set(allowed.map((p) => p.group))];
  if (!role) return null;
  return (
    <Card>
      <CardHeader
        title="Menus by role"
        description="Trim the menu so each role only sees the pages they use. Permissions still decide what they can open; this just keeps the menu short."
        actions={
          <Select
            aria-label="Role"
            className="h-8 w-44 text-[13px]"
            value={roleKey}
            onChange={(e) => setRoleKey(e.target.value)}
          >
            {editable.map((r) => (
              <option key={r.key} value={r.key}>
                {r.name}
              </option>
            ))}
          </Select>
        }
      />
      <CardBody className="grid gap-5 md:grid-cols-[minmax(0,1fr)_240px]">
        <div className="space-y-4">
          {groups.map((g) => (
            <fieldset key={g}>
              <legend className="mb-1.5 text-[12.5px] font-medium text-muted-foreground">
                {g}
              </legend>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {allowed
                  .filter((p) => p.group === g)
                  .map((p) => (
                    <label
                      key={p.key}
                      className="flex items-center gap-2 rounded-md border border-border px-2.5 py-2 text-[13.5px] has-[[data-state=checked]]:border-primary/40 has-[[data-state=checked]]:bg-primary-soft/50"
                    >
                      <Checkbox
                        checked={current.has(p.key)}
                        onCheckedChange={() => toggle(p.key)}
                        disabled={!canManage}
                        aria-label={p.label}
                      />
                      {p.label}
                    </label>
                  ))}
              </div>
            </fieldset>
          ))}
          {canManage && (
            <div className="flex gap-2">
              <Button loading={pending} onClick={() => save(false)}>
                Save menu
              </Button>
              {menus[roleKey] && (
                <Button
                  variant="ghost"
                  disabled={pending}
                  onClick={() => save(true)}
                >
                  <RotateCcw /> Show everything they&apos;re allowed
                </Button>
              )}
            </div>
          )}
        </div>
        <div>
          <p className="mb-1.5 text-[12.5px] font-medium text-muted-foreground">
            Preview: what {role.name} sees
          </p>
          <div className="rounded-lg border border-border bg-surface-2/60 p-2">
            {groups.map((g) => {
              const items = allowed.filter(
                (p) => p.group === g && current.has(p.key),
              );
              if (!items.length) return null;
              return (
                <div key={g} className="mb-2 last:mb-0">
                  <p className="px-2 pb-0.5 pt-1 text-[11.5px] text-subtle-foreground">
                    {g}
                  </p>
                  {items.map((p) => (
                    <p key={p.key} className="rounded-md px-2 py-1 text-[13px]">
                      {p.label}
                    </p>
                  ))}
                </div>
              );
            })}
            {current.size === 0 && (
              <p className="px-2 py-1 text-[13px] text-muted-foreground">
                Nothing picked. They&apos;ll only see their account page.
              </p>
            )}
          </div>
        </div>
      </CardBody>
    </Card>
  );
}
