"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, Eye, FileUp, ListPlus, MoreHorizontal, Plus, SlidersHorizontal, Users } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/misc";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { EmailInput } from "@/components/email-input";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { TIMEZONE_OPTIONS } from "@/lib/timezones";
import { addProspectAction, createListAction, type ProspectForm } from "../actions";
import { FieldsDialog } from "./fields-dialog";
import { SeesDialog, type Sees } from "./sees-dialog";
import type { FieldDef } from "../rule-rows";

type List = { id: string; name: string };
export const EMPTY: ProspectForm = { company: "", contactName: "", title: "", phone: "", email: "", website: "", city: "", region: "", timezone: "", niche: "", listId: "", notes: "" };

/** The fields shared by "add" and "edit". */
export function ProspectFields({ v, set, lists, errs }: { v: ProspectForm; set: (f: ProspectForm) => void; lists: List[]; errs?: Record<string, string[] | undefined> }) {
  const on = (k: keyof ProspectForm) => (e: { target: { value: string } }) => set({ ...v, [k]: e.target.value });
  return (
    <div className="space-y-3">
      <Field label="Business" htmlFor="pf-company" error={errs?.company} required>
        <Input id="pf-company" value={v.company} onChange={on("company")} placeholder="Island HVAC" autoFocus />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Decision-maker" htmlFor="pf-contact" error={errs?.contactName}>
          <Input id="pf-contact" value={v.contactName} onChange={on("contactName")} placeholder="Dana Smith" />
        </Field>
        <Field label="Title" htmlFor="pf-title">
          <Input id="pf-title" value={v.title} onChange={on("title")} placeholder="Owner" />
        </Field>
        <Field label="Phone" htmlFor="pf-phone" error={errs?.phone}>
          <Input id="pf-phone" type="tel" value={v.phone} onChange={on("phone")} placeholder="(902) 555-0142" />
        </Field>
        <Field label="Email" htmlFor="pf-email" error={errs?.email}>
          <EmailInput id="pf-email" value={v.email} onChange={on("email")} />
        </Field>
        <Field label="Website" htmlFor="pf-web">
          <Input id="pf-web" value={v.website} onChange={on("website")} placeholder="islandhvac.ca" />
        </Field>
        <Field label="Niche" htmlFor="pf-niche">
          <Input id="pf-niche" value={v.niche} onChange={on("niche")} placeholder="HVAC, roofing, dental…" />
        </Field>
        <Field label="City" htmlFor="pf-city">
          <Input id="pf-city" value={v.city} onChange={on("city")} />
        </Field>
        <Field label="State or province" htmlFor="pf-region" hint="Sets their local time">
          <Input id="pf-region" value={v.region} onChange={on("region")} placeholder="PE" />
        </Field>
        <Field label="Time zone" htmlFor="pf-tz">
          <Select id="pf-tz" value={v.timezone} onChange={on("timezone")}>
            <option value="">From state or province</option>
            {TIMEZONE_OPTIONS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Call list" htmlFor="pf-list">
          <Select id="pf-list" value={v.listId} onChange={on("listId")}>
            <option value="">No list</option>
            {lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Notes" htmlFor="pf-notes">
        <Textarea id="pf-notes" value={v.notes} onChange={on("notes")} rows={3} />
      </Field>
    </div>
  );
}

export function ProspectTools({ lists, fields, canCreate, canEdit, exportHref, sees }: { /** Only for whoever may change it. */ sees: Sees | null; lists: List[]; fields: FieldDef[]; canCreate: boolean; canEdit: boolean; exportHref: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [adding, setAdding] = useState(false);
  const [listing, setListing] = useState(false);
  const [managing, setManaging] = useState(false);
  const [seeing, setSeeing] = useState(false);
  const [draft, setDraft] = useState<ProspectForm>(EMPTY);
  const [errs, setErrs] = useState<Record<string, string[] | undefined>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [listName, setListName] = useState("");
  const [listNiche, setListNiche] = useState("");
  if (!canCreate) return null;

  const add = () =>
    start(async () => {
      const r = await addProspectAction(draft);
      if (r.ok) {
        toast.success(r.message ?? "Added");
        setAdding(false);
        setDraft(EMPTY);
        setErrs({});
        setMsg(null);
        router.refresh();
      } else {
        setErrs(r.fieldErrors ?? {});
        setMsg(r.message ?? null);
      }
    });
  const makeList = () =>
    start(async () => {
      const r = await createListAction(listName, listNiche);
      if (r.ok) {
        toast.success("List created");
        setListing(false);
        setListName("");
        setListNiche("");
        setMsg(null);
        router.refresh();
      } else setMsg(r.message ?? "Couldn't create the list.");
    });

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => { setMsg(null); setAdding(true); }}>
          <Plus /> Add prospect
        </Button>
        <Link href="/outbound/prospects/import" className={buttonVariants({ variant: "secondary" })}>
          <FileUp /> Import a list
        </Link>
        <Dropdown>
          <DropdownTrigger asChild>
            <Button variant="secondary" size="icon" aria-label="More">
              <MoreHorizontal />
            </Button>
          </DropdownTrigger>
          <DropdownContent>
            <DropdownItem onSelect={() => { setMsg(null); setListing(true); }}>
              <ListPlus /> New call list
            </DropdownItem>
            {canEdit && (
              <>
                <DropdownItem onSelect={() => setManaging(true)}>
                  <SlidersHorizontal /> Your own fields
                </DropdownItem>
                <DropdownItem onSelect={() => router.push("/outbound/prospects/duplicates")}>
                  <Users /> Find duplicates
                </DropdownItem>
              </>
            )}
            {sees && (
              <DropdownItem onSelect={() => setSeeing(true)}>
                <Eye /> Who sees which prospects
              </DropdownItem>
            )}
            {exportHref && (
              <DropdownItem asChild>
                <a href={exportHref} download>
                  <Download /> Export these as CSV
                </a>
              </DropdownItem>
            )}
          </DropdownContent>
        </Dropdown>
      </div>

      {sees && <SeesDialog open={seeing} onOpenChange={setSeeing} sees={sees} />}
      <FieldsDialog open={managing} onOpenChange={setManaging} fields={fields} />

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent title="Add prospect" description="A business you want to cold call.">
          <DialogBody>
            {msg && <Alert tone="danger">{msg}</Alert>}
            <ProspectFields v={draft} set={setDraft} lists={lists} errs={errs} />
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAdding(false)}>
              Cancel
            </Button>
            <Button onClick={add} loading={pending}>
              Add prospect
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={listing} onOpenChange={setListing}>
        <DialogContent title="New call list" description="Group prospects by niche or batch, then dial one list at a time.">
          <DialogBody>
            {msg && <Alert tone="danger">{msg}</Alert>}
            <Field label="Name" htmlFor="ls-name" required>
              <Input id="ls-name" value={listName} onChange={(e) => setListName(e.target.value)} placeholder="HVAC, Maritimes" autoFocus />
            </Field>
            <Field label="Niche" htmlFor="ls-niche">
              <Input id="ls-niche" value={listNiche} onChange={(e) => setListNiche(e.target.value)} placeholder="HVAC" />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setListing(false)}>
              Cancel
            </Button>
            <Button onClick={makeList} loading={pending} disabled={!listName.trim()}>
              Create list
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
