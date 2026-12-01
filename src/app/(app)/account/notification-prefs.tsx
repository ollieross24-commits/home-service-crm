"use client";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardFooter, CardHeader } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import type { NotificationType } from "@/lib/notification-types";
import { savePrefsAction } from "./prefs-actions";

type Pref = { inApp: boolean; email: boolean };

export function NotificationPrefs({ types, initial, emailConnected }: { types: NotificationType[]; initial: Record<string, Pref>; emailConnected: boolean }) {
  const [prefs, setPrefs] = useState<Record<string, Pref>>(() => Object.fromEntries(types.map((t) => [t.key, initial[t.key] ?? { inApp: true, email: !!t.defaultEmail }])));
  const [pending, start] = useTransition();
  const groups = [...new Set(types.map((t) => t.group))];
  const set = (k: string, f: keyof Pref, v: boolean) => setPrefs((p) => ({ ...p, [k]: { ...p[k], [f]: v } }));
  return (
    <Card>
      <CardHeader title="Notifications" description={`Choose what you're alerted about. Email copies go to your sign-in address${emailConnected ? "" : " once email sending is connected"}.`} />
      <div className="divide-y divide-border">
        {groups.map((g) => (
          <div key={g} className="px-5 py-3">
            <p className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">{g}</p>
            {types
              .filter((t) => t.group === g)
              .map((t) => (
                <div key={t.key} className="flex items-center gap-3 py-1.5 text-[14px]">
                  <span className="min-w-0 flex-1">{t.label}</span>
                  <label className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                    <Switch checked={prefs[t.key].inApp} onCheckedChange={(v) => set(t.key, "inApp", v)} aria-label={`${t.label}: in app`} /> In app
                  </label>
                  <label className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                    <Switch checked={prefs[t.key].email} onCheckedChange={(v) => set(t.key, "email", v)} aria-label={`${t.label}: email`} /> Email
                  </label>
                </div>
              ))}
          </div>
        ))}
      </div>
      <CardFooter className="justify-end">
        <Button
          loading={pending}
          onClick={() =>
            start(async () => {
              const r = await savePrefsAction(Object.entries(prefs).map(([type, p]) => ({ type, ...p })));
              r.ok ? toast.success("Notification settings saved") : toast.error(r.message);
            })
          }
        >
          Save notification settings
        </Button>
      </CardFooter>
    </Card>
  );
}
