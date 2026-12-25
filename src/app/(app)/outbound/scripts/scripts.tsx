"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Alert, EmptyState } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { SCRIPT_VARIABLES } from "@/lib/outbound";
import { SavedCodes } from "../saved-codes";
import { deleteScriptAction, saveScriptAction, seedScriptsAction } from "../actions";

type Kind = "opener" | "voicemail" | "objection" | "email" | "text";
type Script = { id: string; kind: Kind; title: string; body: string };
const KIND: Record<Kind, string> = { opener: "Opener", voicemail: "Voicemail", objection: "Objection", email: "Email", text: "Text" };

export function Scripts({ scripts, canEdit, saved }: { saved: { key: string; name: string }[]; scripts: Script[]; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [edit, setEdit] = useState<(Omit<Script, "id"> & { id: string | null }) | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const save = () =>
    start(async () => {
      if (!edit) return;
      const r = await saveScriptAction(edit.id, edit.kind, edit.title, edit.body);
      if (r.ok) {
        toast.success("Saved");
        setEdit(null);
        setMsg(null);
        router.refresh();
      } else setMsg(r.message ?? "Couldn't save.");
    });
  return (
    <div className="space-y-4">
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => { setMsg(null); setEdit({ id: null, kind: "opener", title: "", body: "" }); }}>
            <Plus /> New script
          </Button>
          {scripts.length === 0 && (
            <Button variant="secondary" disabled={pending} onClick={() => start(async () => { const r = await seedScriptsAction(); if (r.ok) router.refresh(); else toast.error(r.message ?? "Couldn't add them."); })}>
              <Sparkles /> Add starter scripts
            </Button>
          )}
        </div>
      )}
      {scripts.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState title="No scripts yet" description="Add an opener, a voicemail and an answer for each objection you hear. They show beside the prospect in the dialer." />
          </CardBody>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {scripts.map((s) => (
            <Card key={s.id}>
              <CardBody className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="truncate text-[14.5px] font-semibold">{s.title}</h3>
                  <Badge tone={s.kind === "objection" ? "warning" : "primary"}>{KIND[s.kind]}</Badge>
                </div>
                <p className="whitespace-pre-wrap text-[13.5px] leading-6 text-muted-foreground">{s.body}</p>
                {canEdit && (
                  <div className="flex gap-2 pt-1">
                    <Button size="sm" variant="secondary" onClick={() => { setMsg(null); setEdit(s); }}>
                      Edit
                    </Button>
                    <Button size="sm" variant="danger-ghost" disabled={pending} onClick={() => confirm(`Delete "${s.title}"?`) && start(async () => { const r = await deleteScriptAction(s.id); if (r.ok) router.refresh(); else toast.error(r.message ?? "Couldn't delete."); })}>
                      Delete
                    </Button>
                  </div>
                )}
              </CardBody>
            </Card>
          ))}
        </div>
      )}
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent title={edit?.id ? "Edit script" : "New script"} description={`Fill-ins: ${SCRIPT_VARIABLES.map((v) => `{{${v}}}`).join(", ")}`}>
          <DialogBody>
            {msg && <Alert tone="danger">{msg}</Alert>}
            {edit && (
              <>
                <Field label="Type" htmlFor="sc-kind">
                  <Select id="sc-kind" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as Kind })}>
                    {(Object.keys(KIND) as Kind[]).map((k) => (
                      <option key={k} value={k}>
                        {KIND[k]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={edit.kind === "objection" ? "What they say" : edit.kind === "email" ? "Subject" : "Title"} htmlFor="sc-title" required>
                  <Input id="sc-title" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} placeholder={edit.kind === "objection" ? "We already have someone" : "Cold call opener"} />
                </Field>
                <Field label={edit.kind === "objection" ? "What you say back" : edit.kind === "email" || edit.kind === "text" ? "Message" : "Script"} htmlFor="sc-body">
                  <Textarea id="sc-body" rows={8} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
                </Field>
                <SavedCodes saved={saved} />
              </>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button onClick={save} loading={pending} disabled={!edit?.title.trim()}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
