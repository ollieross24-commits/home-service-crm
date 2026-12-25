"use client";
import { useState } from "react";
import { PhoneCall, Plus } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { EmailInput } from "@/components/email-input";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { formatPhone } from "@/lib/phone";
import { useRun } from "@/lib/use-run";
import { andList } from "@/lib/utils";
import { deletePersonAction, makeMainAction, savePersonAction } from "../../crm-actions";

export type Person = { id: string; name: string; title: string; phone: string; email: string; dnc: boolean; /** What they asked to stop. */ stopped: string[] };
type Form = Omit<Person, "id" | "stopped"> & { id?: string };
const EMPTY: Form = { name: "", title: "", phone: "", email: "", dnc: false };

/** Everybody else there: the office manager, the partner, whoever picks up the phone. */
export function PeopleCard({ prospectId, main, people, closed, canEdit }: { prospectId: string; main: string; people: Person[]; /** Nobody there may be called. */ closed: boolean; canEdit: boolean }) {
  const { pending, run } = useRun();
  const [v, setV] = useState<Form | null>(null);
  if (!people.length && !canEdit) return null;
  const close = () => setV(null);
  const form = (f: Form) => ({ prospectId, name: f.name, title: f.title, phone: f.phone, email: f.email, dnc: f.dnc });
  return (
    <Card>
      <CardHeader
        title="Other people there"
        actions={
          canEdit ? (
            <Button size="sm" variant="secondary" onClick={() => setV(EMPTY)}>
              <Plus /> Add person
            </Button>
          ) : undefined
        }
      />
      {people.length === 0 ? (
        <CardBody className="text-[13.5px] text-muted-foreground">{main ? `${main} is the main contact.` : "Nobody yet."} Add the office manager, a partner, or whoever picks up the phone.</CardBody>
      ) : (
        <ul className="divide-y divide-border">
          {people.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3 text-[13.5px]">
              <span className="min-w-0 flex-1 basis-44">
                <span className="block break-words">
                  <span className="font-medium">{e.name}</span>
                  {e.title && <span className="text-muted-foreground">, {e.title}</span>}
                </span>
                {e.email && <span className="block break-all text-[12.5px] text-muted-foreground">{e.email}</span>}
                {(e.dnc || e.stopped.length > 0) && <span className="block text-[12.5px] text-danger">{[e.dnc ? "Do not call" : null, e.stopped.length ? `No ${andList(e.stopped)}, they asked to stop` : null].filter(Boolean).join(". ")}</span>}
              </span>
              <span className="flex items-center gap-1">
                {e.phone &&
                  (e.dnc || closed ? (
                    <span className="tabular-nums sm:px-2 text-muted-foreground">{formatPhone(e.phone)}</span>
                  ) : (
                    <a href={`tel:+1${e.phone}`} className={buttonVariants({ size: "sm", variant: "secondary" })} aria-label={`Call ${e.name}`}>
                      <PhoneCall /> {formatPhone(e.phone)}
                    </a>
                  ))}
                {canEdit && (
                  <Button size="sm" variant="ghost" aria-label={`Edit ${e.name}`} onClick={() => setV({ ...e, phone: e.phone ? formatPhone(e.phone) : "" })}>
                    Edit
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={!!v} onOpenChange={(o) => !o && close()}>
        {v && (
          <DialogContent size="sm" title={v.id ? "Edit person" : "Add a person"}>
            <DialogBody>
              <Field label="Name" htmlFor="pe-name" required>
                <Input id="pe-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={120} autoComplete="off" />
              </Field>
              <Field label="What they do there" htmlFor="pe-title">
                <Input id="pe-title" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="Office manager" maxLength={120} autoComplete="off" />
              </Field>
              <Field label="Phone" htmlFor="pe-phone">
                <Input id="pe-phone" type="tel" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} maxLength={40} autoComplete="off" />
              </Field>
              <Field label="Email" htmlFor="pe-email">
                <EmailInput id="pe-email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} maxLength={200} autoComplete="off" />
              </Field>
              <label className="flex items-center gap-2 text-[13.5px]">
                <Checkbox checked={v.dnc} onCheckedChange={(c) => setV({ ...v, dnc: c === true })} /> They asked not to be called
              </label>
              {v.id && (
                <div className="space-y-2 border-t border-border pt-4 text-[13.5px]">
                  <p>
                    Calls, emails and texts go to {main || "the main contact"} now. If you switch, workflows, emails and texts continue with {v.name || "this person"}, as long as you have their consent on record.{v.dnc && " The whole prospect becomes do not call."}
                  </p>
                  <Button size="sm" variant="secondary" loading={pending} disabled={!v.name.trim()} onClick={() => run(() => makeMainAction({ ...form(v), id: v.id! }), close)}>
                    Make them the main contact
                  </Button>
                </div>
              )}
            </DialogBody>
            <DialogFooter>
              {v.id && (
                <Button variant="danger-ghost" className="mr-auto" disabled={pending} onClick={() => confirm(`Remove ${v.name} from this prospect?`) && run(() => deletePersonAction(prospectId, v.id!), close)}>
                  Remove
                </Button>
              )}
              <Button variant="secondary" onClick={close}>
                Cancel
              </Button>
              <Button loading={pending} disabled={!v.name.trim()} onClick={() => run(() => savePersonAction({ ...form(v), id: v.id }), close)}>
                {v.id ? "Save" : "Add person"}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </Card>
  );
}
