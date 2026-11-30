"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Laptop, LogOut, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import { authClient } from "@/lib/auth-client";
import { Card, CardBody, CardFooter, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/misc";

type Sess = { id: string; token: string; userAgent: string | null; ipAddress: string | null; updatedAt: string };

export function AccountView({ name, email, sessions, currentToken: current }: { name: string; email: string; sessions: Sess[]; currentToken: string | null }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSaving, setPwSaving] = useState(false);
  const loadSessions = () => router.refresh();

  return (
    <div className="grid max-w-3xl gap-5">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const n = String(new FormData(e.currentTarget).get("name")).trim();
          if (n.length < 2) return toast.error("Enter your name");
          setSaving(true);
          const { error } = await authClient.updateUser({ name: n });
          setSaving(false);
          if (error) toast.error(error.message ?? "Could not save");
          else {
            toast.success("Profile saved");
            router.refresh();
          }
        }}
      >
        <Card>
          <CardHeader title="Profile" />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" htmlFor="name">
              <Input id="name" name="name" defaultValue={name} required />
            </Field>
            <Field label="Email" hint="Ask the owner to change your sign-in email.">
              <Input value={email} disabled readOnly />
            </Field>
          </CardBody>
          <CardFooter>
            <Button type="submit" loading={saving}>
              Save profile
            </Button>
          </CardFooter>
        </Card>
      </form>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const fd = new FormData(form);
          const next = String(fd.get("new"));
          if (next !== String(fd.get("confirm"))) return setPwError("The new passwords don't match.");
          if (next.length < 10) return setPwError("Use at least 10 characters.");
          setPwError(null);
          setPwSaving(true);
          const { error } = await authClient.changePassword({ currentPassword: String(fd.get("current")), newPassword: next, revokeOtherSessions: true });
          setPwSaving(false);
          if (error) setPwError(error.message ?? "Could not change password");
          else {
            form.reset();
            toast.success("Password changed. Other devices were signed out.");
            loadSessions();
          }
        }}
      >
        <Card>
          <CardHeader title="Password" description="Changing your password signs out your other devices." />
          <CardBody className="grid gap-4 sm:grid-cols-3">
            {pwError && <Alert tone="danger" className="sm:col-span-3">{pwError}</Alert>}
            <Field label="Current password" htmlFor="current">
              <Input id="current" name="current" type="password" autoComplete="current-password" required />
            </Field>
            <Field label="New password" htmlFor="new">
              <Input id="new" name="new" type="password" autoComplete="new-password" required />
            </Field>
            <Field label="Confirm new password" htmlFor="confirm">
              <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
            </Field>
          </CardBody>
          <CardFooter>
            <Button type="submit" loading={pwSaving}>
              Change password
            </Button>
          </CardFooter>
        </Card>
      </form>

      <Card>
        <CardHeader
          title="Signed-in devices"
          actions={
            sessions.length > 1 ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={async () => {
                  const { error } = await authClient.revokeOtherSessions();
                  if (error) toast.error(error.message ?? "Failed");
                  else toast.success("Signed out of all other devices");
                  loadSessions();
                }}
              >
                <LogOut /> Sign out others
              </Button>
            ) : null
          }
        />
        <ul className="divide-y divide-border">
          {sessions.map((s) => {
            const mobile = /mobile|iphone|android/i.test(s.userAgent ?? "");
            const Icon = mobile ? Smartphone : Laptop;
            const isCurrent = s.token === current;
            return (
              <li key={s.id} className="flex items-center gap-3 px-5 py-3">
                <Icon className="size-5 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px]">{describeAgent(s.userAgent)}</p>
                  <p className="text-[12.5px] text-muted-foreground">
                    {s.ipAddress ?? "Unknown IP"} · active {formatDistanceToNow(new Date(s.updatedAt), { addSuffix: true })}
                  </p>
                </div>
                {isCurrent ? (
                  <Badge tone="success">This device</Badge>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      const { error } = await authClient.revokeSession({ token: s.token });
                      if (error) toast.error(error.message ?? "Failed");
                      else toast.success("Signed out that device");
                      loadSessions();
                    }}
                  >
                    Sign out
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}

function describeAgent(ua?: string | null) {
  if (!ua) return "Unknown device";
  const browser = /edg/i.test(ua) ? "Edge" : /chrome/i.test(ua) ? "Chrome" : /firefox/i.test(ua) ? "Firefox" : /safari/i.test(ua) ? "Safari" : "Browser";
  const os = /iphone|ipad/i.test(ua) ? "iOS" : /android/i.test(ua) ? "Android" : /mac os/i.test(ua) ? "macOS" : /windows/i.test(ua) ? "Windows" : /linux/i.test(ua) ? "Linux" : "";
  return `${browser}${os ? ` on ${os}` : ""}`;
}
