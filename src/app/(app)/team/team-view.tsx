"use client";
import { cn } from "@/lib/utils";
import { TimeAgo } from "@/components/ui/time-ago";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Copy,
  MailPlus,
  MoreHorizontal,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  UserX,
  UserCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { ActionState } from "@/lib/action-state";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, EmptyState } from "@/components/ui/misc";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownSeparator,
  DropdownTrigger,
} from "@/components/ui/dropdown";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Checkbox,
} from "@/components/ui/switch";
import { Select, Input } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import {
  changeRoleAction,
  deleteRoleAction,
  inviteAction,
  revokeInviteAction,
  saveRoleAction,
  setStatusAction,
  updateProfileAction,
} from "./actions";
import { CrewsPanel } from "./crews";
import {
  LeaderboardPanel,
  MenusPanel,
  OnboardingPanel,
  type LeaderRow,
  type MenuPage,
  type OnboardingData,
} from "./hub-panels";

type Member = {
  id: string;
  userId: string;
  name: string;
  email: string;
  title: string | null;
  phone: string | null;
  color: string | null;
  status: "active" | "deactivated";
  roleId: string;
  roleKey: string;
  roleName: string;
  createdAt: string;
};
type Invite = {
  id: string;
  email: string;
  name: string | null;
  roleName: string;
  expiresAt: string;
  createdAt: string;
};
type Role = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  memberCount: number;
};
type PermGroup = {
  key: string;
  label: string;
  perms: { code: string; label: string }[];
};

function useResultAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionState>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message ?? "Done");
      else toast.error(r.message ?? "Something went wrong");
      router.refresh();
    });
  return { pending, run };
}

export function TeamView(props: {
  me: { userId: string; roleKey: string | null };
  canManage: boolean;
  canManageRoles: boolean;
  members: Member[];
  invites: Invite[];
  roles: Role[];
  permissionGroups: PermGroup[];
  openInvite: boolean;
  initialTab: string;
  crews: {
    id: string;
    name: string;
    color: string;
    members: { userId: string; name: string; isLead: boolean }[];
  }[];
  onboarding: OnboardingData;
  leaderboard: { showMoney: boolean; rows: LeaderRow[] };
  currency: string;
  pages: MenuPage[];
  menus: Record<string, string[]>;
}) {
  const [inviteOpen, setInviteOpen] = useState(
    props.openInvite && props.canManage,
  );
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [editing, setEditing] = useState<Member | null>(null);
  const [roleEditing, setRoleEditing] = useState<Role | "new" | null>(null);
  const { run, pending } = useResultAction();
  const active = props.members.filter((m) => m.status === "active");
  const inactive = props.members.filter((m) => m.status !== "active");
  const assignableRoles = props.roles.filter(
    (r) => r.key !== "owner" || props.me.roleKey === "owner",
  );

  return (
    <Tabs defaultValue={props.initialTab}>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <TabsList className="max-w-full overflow-x-auto border-0">
          <TabsTrigger value="members">Employees · {active.length}</TabsTrigger>
          <TabsTrigger value="invites">
            Invitations · {props.invites.length}
          </TabsTrigger>
          <TabsTrigger value="onboarding">Onboarding</TabsTrigger>
          <TabsTrigger value="leaderboard">Leaderboard</TabsTrigger>
          <TabsTrigger value="crews">Crews · {props.crews.length}</TabsTrigger>
          <TabsTrigger value="roles">Access</TabsTrigger>
        </TabsList>
        {props.canManage && (
          <Button
            onClick={() => {
              setInviteLink(null);
              setInviteOpen(true);
            }}
          >
            <MailPlus /> Invite
          </Button>
        )}
      </div>

      <TabsContent value="onboarding">
        <OnboardingPanel data={props.onboarding} canManage={props.canManage} />
      </TabsContent>
      <TabsContent value="leaderboard">
        <LeaderboardPanel
          rows={props.leaderboard.rows}
          showMoney={props.leaderboard.showMoney}
          currency={props.currency}
        />
      </TabsContent>

      <TabsContent value="members">
        <Card>
          <Table>
            <THead>
              <TR>
                <TH>Name</TH>
                <TH className="hidden md:table-cell">Title</TH>
                <TH>Role</TH>
                <TH className="hidden sm:table-cell">Status</TH>
                <TH className="w-10" />
              </TR>
            </THead>
            <TBody>
              {[...active, ...inactive].map((m) => (
                <TR
                  key={m.id}
                  className={m.status !== "active" ? "opacity-60" : undefined}
                >
                  <TD>
                    <div className="flex items-center gap-2.5">
                      <Avatar name={m.name} color={m.color} size={30} />
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          <Link
                            href={`/team/${m.userId}`}
                            className="hover:underline"
                          >
                            {m.name}
                          </Link>{" "}
                          {m.userId === props.me.userId && (
                            <span className="text-[12px] font-normal text-muted-foreground">
                              (you)
                            </span>
                          )}
                        </p>
                        <p className="truncate text-[12.5px] text-muted-foreground">
                          {m.email}
                        </p>
                      </div>
                    </div>
                  </TD>
                  <TD className="hidden text-muted-foreground md:table-cell">
                    {m.title ?? "—"}
                  </TD>
                  <TD>
                    {props.canManageRoles && m.userId !== props.me.userId ? (
                      <Select
                        aria-label={`Role for ${m.name}`}
                        className="h-8 w-36 text-[13px]"
                        value={m.roleId}
                        disabled={pending}
                        onChange={(e) =>
                          run(() => changeRoleAction(m.id, e.target.value))
                        }
                      >
                        {props.roles
                          .filter(
                            (r) =>
                              r.key !== "owner" ||
                              props.me.roleKey === "owner" ||
                              r.id === m.roleId,
                          )
                          .map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                      </Select>
                    ) : (
                      <Badge
                        tone={m.roleKey === "owner" ? "primary" : "neutral"}
                      >
                        {m.roleName}
                      </Badge>
                    )}
                  </TD>
                  <TD className="hidden sm:table-cell">
                    {m.status === "active" ? (
                      <Badge tone="success">Active</Badge>
                    ) : (
                      <Badge tone="neutral">Deactivated</Badge>
                    )}
                  </TD>
                  <TD>
                    {props.canManage && (
                      <Dropdown>
                        <DropdownTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Actions for ${m.name}`}
                          >
                            <MoreHorizontal />
                          </Button>
                        </DropdownTrigger>
                        <DropdownContent>
                          <DropdownItem onSelect={() => setEditing(m)}>
                            <Pencil /> Edit details
                          </DropdownItem>
                          {m.userId !== props.me.userId && (
                            <>
                              <DropdownSeparator />
                              {m.status === "active" ? (
                                <DropdownItem
                                  className="text-danger"
                                  onSelect={() => {
                                    if (
                                      confirm(
                                        `Deactivate ${m.name}? They'll be signed out and lose access. Their history is kept.`,
                                      )
                                    )
                                      run(() =>
                                        setStatusAction(m.id, "deactivated"),
                                      );
                                  }}
                                >
                                  <UserX /> Deactivate
                                </DropdownItem>
                              ) : (
                                <DropdownItem
                                  onSelect={() =>
                                    run(() => setStatusAction(m.id, "active"))
                                  }
                                >
                                  <UserCheck /> Reactivate
                                </DropdownItem>
                              )}
                            </>
                          )}
                        </DropdownContent>
                      </Dropdown>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      </TabsContent>

      <TabsContent value="invites">
        <Card>
          {props.invites.length === 0 ? (
            <EmptyState
              icon={<MailPlus />}
              title="No pending invitations"
              description="Invite technicians, sales reps and office staff so they can sign in."
            />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Email</TH>
                  <TH>Role</TH>
                  <TH className="hidden sm:table-cell">Expires</TH>
                  <TH className="w-10" />
                </TR>
              </THead>
              <TBody>
                {props.invites.map((i) => (
                  <TR key={i.id}>
                    <TD>
                      <p className="font-medium">{i.name ?? i.email}</p>
                      {i.name && (
                        <p className="text-[12.5px] text-muted-foreground">
                          {i.email}
                        </p>
                      )}
                    </TD>
                    <TD>
                      <Badge>{i.roleName}</Badge>
                    </TD>
                    <TD className="hidden text-muted-foreground sm:table-cell">
                      <TimeAgo date={i.expiresAt} />
                    </TD>
                    <TD>
                      {props.canManage && (
                        <Button
                          variant="danger-ghost"
                          size="sm"
                          disabled={pending}
                          onClick={() => run(() => revokeInviteAction(i.id))}
                        >
                          <X /> Cancel
                        </Button>
                      )}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      </TabsContent>

      <TabsContent value="crews">
        <CrewsPanel
          crews={props.crews}
          members={active.map((m) => ({ userId: m.userId, name: m.name }))}
          canManage={props.canManage}
        />
      </TabsContent>

      <TabsContent value="roles">
        <div className="mb-3 flex justify-end">
          {props.canManageRoles && (
            <Button variant="secondary" onClick={() => setRoleEditing("new")}>
              <Plus /> Custom role
            </Button>
          )}
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {props.roles.map((r) => (
            <Card key={r.id} className="flex flex-col p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="flex items-center gap-1.5 font-semibold">
                    <ShieldCheck className="size-4 text-primary" /> {r.name}
                  </p>
                  <p className="mt-1 text-[13px] text-muted-foreground">
                    {r.description ?? "Custom role"}
                  </p>
                </div>
                {r.isSystem ? (
                  <Badge>Built-in</Badge>
                ) : (
                  <Badge tone="info">Custom</Badge>
                )}
              </div>
              <p className="mt-3 text-[12.5px] text-subtle-foreground">
                {r.permissions.includes("*")
                  ? "All permissions"
                  : `${r.permissions.length} permissions`}{" "}
                · {r.memberCount} {r.memberCount === 1 ? "person" : "people"}
              </p>
              {props.canManageRoles && r.key !== "owner" && (
                <div className="mt-3 flex gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setRoleEditing(r)}
                  >
                    <Pencil /> Edit permissions
                  </Button>
                  {!r.isSystem && (
                    <Button
                      variant="danger-ghost"
                      size="sm"
                      onClick={() => {
                        if (confirm(`Delete the ${r.name} role?`))
                          run(() => deleteRoleAction(r.id));
                      }}
                    >
                      <Trash2 /> Delete
                    </Button>
                  )}
                </div>
              )}
            </Card>
          ))}
        </div>
        <p className="mt-3 text-[13px] text-muted-foreground">
          Money stays private by default: only roles with &ldquo;See financial
          widgets&rdquo; see revenue and profit. Technicians land on My day and
          only see what they earn on their own jobs.
        </p>
        <div className="mt-5">
          <MenusPanel
            roles={props.roles}
            pages={props.pages}
            menus={props.menus}
            canManage={props.canManageRoles}
          />
        </div>
      </TabsContent>

      {/* Invite dialog */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent
          title="Invite a team member"
          description="They'll get an email with a link to create their account."
        >
          {inviteLink ? (
            <>
              <DialogBody>
                <p className="text-[13.5px]">
                  Share this link with them. It works once and expires in 7
                  days.
                </p>
                <div className="flex gap-2">
                  <Input
                    readOnly
                    aria-label="Invitation link"
                    value={inviteLink}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <Button
                    variant="secondary"
                    onClick={() => {
                      navigator.clipboard.writeText(inviteLink);
                      toast.success("Link copied");
                    }}
                  >
                    <Copy /> Copy
                  </Button>
                </div>
              </DialogBody>
              <DialogFooter>
                <Button onClick={() => setInviteOpen(false)}>Done</Button>
              </DialogFooter>
            </>
          ) : (
            <ActionForm
              action={inviteAction}
              onSuccess={(s) =>
                setInviteLink((s.data as { inviteUrl: string }).inviteUrl)
              }
            >
              <DialogBody>
                <FormError />
                <TextField
                  name="email"
                  label="Email"
                  type="email"
                  required
                  autoFocus
                />
                <TextField
                  name="name"
                  label="Name"
                  hint="Optional — pre-fills their account."
                />
                <TextField
                  name="phone"
                  label="Mobile"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  hint="Optional — we also text them the invitation from your Quo number."
                />
                <SelectField
                  name="roleId"
                  label="Role"
                  required
                  defaultValue={
                    assignableRoles.find((r) => r.key === "technician")?.id
                  }
                >
                  {assignableRoles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </SelectField>
              </DialogBody>
              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setInviteOpen(false)}
                >
                  Cancel
                </Button>
                <SubmitButton>Send invitation</SubmitButton>
              </DialogFooter>
            </ActionForm>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit member dialog */}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && (
          <DialogContent title={`Edit ${editing.name}`}>
            <ActionForm
              action={updateProfileAction}
              onSuccess={() => setEditing(null)}
            >
              <DialogBody>
                <FormError />
                <input type="hidden" name="membershipId" value={editing.id} />
                <TextField
                  name="title"
                  label="Job title"
                  defaultValue={editing.title ?? ""}
                  placeholder="e.g. Crew lead"
                />
                <TextField
                  name="phone"
                  label="Phone"
                  type="tel"
                  defaultValue={editing.phone ?? ""}
                />
                <TextField
                  name="color"
                  label="Calendar color"
                  type="color"
                  defaultValue={editing.color ?? "#0e7490"}
                  className="w-32"
                />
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
          </DialogContent>
        )}
      </Dialog>

      {/* Role editor */}
      <Dialog
        open={!!roleEditing}
        onOpenChange={(o) => !o && setRoleEditing(null)}
      >
        {roleEditing && (
          <RoleEditor
            role={roleEditing === "new" ? null : roleEditing}
            groups={props.permissionGroups}
            onDone={() => setRoleEditing(null)}
          />
        )}
      </Dialog>
    </Tabs>
  );
}

function RoleEditor({
  role,
  groups,
  onDone,
}: {
  role: Role | null;
  groups: PermGroup[];
  onDone: () => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(
    new Set(role?.permissions ?? []),
  );
  const toggle = (code: string, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(code);
      else n.delete(code);
      return n;
    });
  const sorted = useMemo(() => [...selected], [selected]);
  return (
    <DialogContent
      title={role ? `Edit ${role.name}` : "New custom role"}
      size="lg"
    >
      <ActionForm action={saveRoleAction} onSuccess={onDone}>
        <DialogBody>
          <FormError />
          {role && <input type="hidden" name="roleId" value={role.id} />}
          {sorted.map((p) => (
            <input key={p} type="hidden" name="permissions[]" value={p} />
          ))}
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              name="name"
              label="Role name"
              defaultValue={role?.name ?? ""}
              required
            />
            <TextField
              name="description"
              label="Description"
              defaultValue={role?.description ?? ""}
            />
          </div>
          <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            {groups.map((g) => {
              // Jobs and customers: one clear choice of whose records they see, instead of two overlapping boxes.
              const scoped = g.perms.some((p) => p.code === `${g.key}.view_assigned`);
              const viewAll = `${g.key}.view`;
              const viewOwn = `${g.key}.view_assigned`;
              const rest = scoped ? g.perms.filter((p) => p.code !== viewAll && p.code !== viewOwn) : g.perms;
              const groupCodes = scoped ? [viewAll, ...rest.map((p) => p.code)] : g.perms.map((p) => p.code);
              const all = groupCodes.every((c) => selected.has(c));
              const seeing = selected.has(viewAll) ? "all" : selected.has(viewOwn) ? "own" : "none";
              const setSeeing = (v: string) => {
                toggle(viewAll, v === "all");
                toggle(viewOwn, v === "own");
              };
              return (
                <fieldset
                  key={g.key}
                  className="rounded-md border border-border p-3"
                >
                  <legend className="px-1 text-[13px] font-semibold">
                    <label className="flex items-center gap-2">
                      <Checkbox
                        checked={all}
                        onCheckedChange={(v) => {
                          groupCodes.forEach((c) => toggle(c, v === true));
                          if (scoped) toggle(viewOwn, false);
                        }}
                        aria-label={`All ${g.label}`}
                      />
                      {g.label}
                    </label>
                  </legend>
                  {scoped && (
                    <div role="radiogroup" aria-label={`Which ${g.label.toLowerCase()} they can see`} className="mb-2 mt-1 grid grid-cols-3 rounded-lg bg-surface-2 p-0.5 text-[12.5px]">
                      {[
                        { v: "all", label: "All" },
                        { v: "own", label: g.key === "jobs" ? "Assigned only" : "On their jobs" },
                        { v: "none", label: "None" },
                      ].map((o) => (
                        <button
                          key={o.v}
                          type="button"
                          role="radio"
                          aria-checked={seeing === o.v}
                          onClick={() => setSeeing(o.v)}
                          className={cn("rounded-md px-2 py-1.5 font-medium transition-colors", seeing === o.v ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
                        >
                          {o.label}
                        </button>
                      ))}
                    </div>
                  )}
                  {scoped && seeing === "own" && (
                    <p className="mb-2 text-[12px] text-muted-foreground">
                      {g.key === "jobs" ? "Only jobs they're assigned to, sold or booked. The schedule shows only those too." : "Only customers who have a job they can see."}
                    </p>
                  )}
                  <div className="mt-1 space-y-1.5">
                    {rest.map((p) => (
                      <label
                        key={p.code}
                        className="flex items-center gap-2 text-[13px] text-muted-foreground"
                      >
                        <Checkbox
                          checked={selected.has(p.code)}
                          onCheckedChange={(v) => toggle(p.code, v === true)}
                        />
                        {p.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              );
            })}
          </div>
        </DialogBody>
        <DialogFooter>
          <span className="mr-auto text-[12.5px] text-muted-foreground">
            {selected.size} selected
          </span>
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          <SubmitButton>{role ? "Save role" : "Create role"}</SubmitButton>
        </DialogFooter>
      </ActionForm>
    </DialogContent>
  );
}
