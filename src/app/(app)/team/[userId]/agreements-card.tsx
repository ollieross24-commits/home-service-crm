"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, Download, FilePlus2, FileSignature, FileUp, Mail, PenLine, X } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Checkbox } from "@/components/ui/switch";
import { Alert } from "@/components/ui/misc";
import { emailStaffAgreementAction, prepareStaffAgreementAction, voidStaffAgreementAction } from "./agreements-actions";

type Row = { id: string; title: string; status: string; isMinor: boolean; signedVia: string | null; signedAt: string | null; sentAt: string | null; publicUrl: string };
type Tpl = { id: string; name: string; kind: string };

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { dateStyle: "medium" }) : "");

export function AgreementsCard({
  userId,
  canManage,
  rows,
  templates,
  defaults,
  warnNoCompete,
}: {
  userId: string;
  canManage: boolean;
  rows: Row[];
  templates: Tpl[];
  defaults: { startDate: string; supervisor: string; likelyMinor: boolean };
  warnNoCompete: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"template" | "pdf">(templates.length ? "template" : "pdf");
  const [picked, setPicked] = useState<string[]>(templates[0] ? [templates[0].id] : []);
  const [pdfTitle, setPdfTitle] = useState("");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [f, setF] = useState({
    templateId: templates[0]?.id ?? "",
    startDate: defaults.startDate,
    supervisor: defaults.supervisor,
    employmentType: "full_time",
    pay: "hourly",
    hoursPerWeek: "30",
    wage: "",
    payFrequency: "biweekly",
    payDay: "Friday",
    payMethod: "direct deposit",
    commissionOneTime: "",
    commissionPlan: "",
    bonus: "",
    territory: "",
    isMinor: defaults.likelyMinor,
    guardianName: "",
    guardianEmail: "",
  });
  const set = (k: keyof typeof f, v: string | boolean) => setF((s) => ({ ...s, [k]: v }));
  const chosen = templates.filter((t) => picked.includes(t.id));
  const hasSales = chosen.some((t) => t.kind === "staff_sales");
  const hasNoCompete = chosen.some((t) => t.kind === "staff_noncompete");
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const [err, setErr] = useState<string | null>(null);
  return (
    <Card>
      <CardHeader
        title="Agreements"
        description="Add several agreements or your own PDFs, and the employee signs everything waiting in one go by printing their name. Signed copies are saved here and emailed."
        actions={
          canManage ? (
            <Button variant="secondary" size="sm" onClick={() => setOpen((o) => !o)}>
              {open ? <X /> : <FilePlus2 />} {open ? "Close" : "New agreement"}
            </Button>
          ) : undefined
        }
      />
      <CardBody className="space-y-4">
        {open && canManage && (
          <div className="space-y-4 rounded-md border border-border bg-muted/30 p-4">
            <div className="flex gap-2">
              <Button type="button" size="sm" variant={mode === "template" ? "primary" : "secondary"} onClick={() => setMode("template")} disabled={!templates.length}>
                <FileSignature /> From a template
              </Button>
              <Button type="button" size="sm" variant={mode === "pdf" ? "primary" : "secondary"} onClick={() => setMode("pdf")}>
                <FileUp /> Upload a PDF
              </Button>
            </div>
            {mode === "pdf" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Document name" required hint="Like Onboarding form or Safety acknowledgement">
                  <Input value={pdfTitle} onChange={(e) => setPdfTitle(e.target.value)} placeholder="Onboarding form" />
                </Field>
                <Field label="PDF file" required hint="Up to 4 MB. It is kept exactly as uploaded, with a signature page added.">
                  <input type="file" accept="application/pdf,.pdf" onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)} className="block w-full text-[14px] file:mr-3 file:rounded-md file:border file:border-border file:bg-surface file:px-3 file:py-2 file:text-[13.5px]" />
                </Field>
              </div>
            )}
            {mode === "template" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Agreements to send" required hint="Tick more than one to send them together">
                <div className="space-y-1.5">
                  {templates.map((t) => (
                    <label key={t.id} className="flex items-center gap-2 text-[14px]">
                      <Checkbox checked={picked.includes(t.id)} onCheckedChange={() => toggle(t.id)} />
                      {t.name}
                    </label>
                  ))}
                </div>
              </Field>
              <Field label="Start date" required>
                <Input type="date" value={f.startDate} onChange={(e) => set("startDate", e.target.value)} />
              </Field>
              <Field label="Reports to" required>
                <Input value={f.supervisor} onChange={(e) => set("supervisor", e.target.value)} placeholder="Name and title" />
              </Field>
              <Field label="Pay" required hint="Like $18.00 per hour, or $42,000 per year">
                <Input value={f.wage} onChange={(e) => set("wage", e.target.value)} placeholder="$18.00 per hour" />
              </Field>
              <Field label="Type">
                <Select value={f.employmentType} onChange={(e) => set("employmentType", e.target.value)}>
                  <option value="full_time">Full-time</option>
                  <option value="part_time">Part-time</option>
                </Select>
              </Field>
              <Field label="Paid">
                <Select value={f.pay} onChange={(e) => set("pay", e.target.value)}>
                  <option value="hourly">Hourly</option>
                  <option value="salaried">Salaried</option>
                </Select>
              </Field>
              <Field label="Hours per week">
                <Input value={f.hoursPerWeek} onChange={(e) => set("hoursPerWeek", e.target.value)} inputMode="numeric" />
              </Field>
              <Field label="Pay schedule">
                <div className="flex gap-2">
                  <Select value={f.payFrequency} onChange={(e) => set("payFrequency", e.target.value)}>
                    <option value="weekly">Weekly</option>
                    <option value="biweekly">Every two weeks</option>
                    <option value="semimonthly">Twice a month</option>
                    <option value="monthly">Monthly</option>
                  </Select>
                  <Select value={f.payMethod} onChange={(e) => set("payMethod", e.target.value)}>
                    <option value="direct deposit">Direct deposit</option>
                    <option value="cheque">Cheque</option>
                  </Select>
                </div>
              </Field>
              {hasSales && (
                <>
                  <Field label="Commission, one-time job" hint="Like 15% of the job price">
                    <Input value={f.commissionOneTime} onChange={(e) => set("commissionOneTime", e.target.value)} />
                  </Field>
                  <Field label="Commission, service plan" hint="Like 10% of first-year value">
                    <Input value={f.commissionPlan} onChange={(e) => set("commissionPlan", e.target.value)} />
                  </Field>
                  <Field label="Territory" hint="Leave blank for neighbourhoods you assign">
                    <Input value={f.territory} onChange={(e) => set("territory", e.target.value)} />
                  </Field>
                </>
              )}
            </div>
            )}
            {mode === "template" && hasNoCompete && warnNoCompete && <Alert tone="warning">{warnNoCompete}</Alert>}
            <label className="flex items-start gap-2 text-[13.5px]">
              <Checkbox checked={f.isMinor} onCheckedChange={(v) => set("isMinor", v === true)} className="mt-0.5" />
              <span>
                <strong>This employee is a minor.</strong> A parent or guardian co-signs before the employee does.
              </span>
            </label>
            {f.isMinor && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Parent or guardian's name" required>
                  <Input value={f.guardianName} onChange={(e) => set("guardianName", e.target.value)} />
                </Field>
                <Field label="Their email (gets a copy)" hint="Optional">
                  <Input type="email" value={f.guardianEmail} onChange={(e) => set("guardianEmail", e.target.value)} />
                </Field>
              </div>
            )}
            {err && <Alert tone="danger">{err}</Alert>}
            <Button
              loading={pending}
              onClick={() =>
                start(async () => {
                  setErr(null);
                  if (mode === "pdf") {
                    if (!pdfFile) return setErr("Choose a PDF to upload.");
                    if (pdfTitle.trim().length < 2) return setErr("Give the document a name.");
                    const fd = new FormData();
                    fd.set("file", pdfFile);
                    fd.set("userId", userId);
                    fd.set("title", pdfTitle);
                    fd.set("isMinor", String(f.isMinor));
                    fd.set("guardianName", f.guardianName);
                    fd.set("guardianEmail", f.guardianEmail);
                    const res = await fetch("/api/staff-agreements/upload", { method: "POST", body: fd });
                    const j = (await res.json().catch(() => ({}))) as { error?: string };
                    if (!res.ok) return setErr(j.error ?? "Couldn't upload that PDF.");
                    setPdfFile(null);
                    setPdfTitle("");
                  } else {
                    if (!picked.length) return setErr("Tick at least one agreement.");
                    for (const templateId of picked) {
                      const r = await prepareStaffAgreementAction({ userId, ...f, templateId });
                      if (!r.ok) return setErr(`${templates.find((t) => t.id === templateId)?.name ?? "Agreement"}: ${r.message ?? "couldn't be prepared."}`);
                    }
                  }
                  toast.success("Ready. Email it, copy the link, or sign in person. Everything waiting is signed together.");
                  setOpen(false);
                  router.refresh();
                })
              }
            >
              <FileSignature /> {mode === "pdf" ? "Upload and prepare" : picked.length > 1 ? `Prepare ${picked.length} agreements` : "Prepare agreement"}
            </Button>
          </div>
        )}
        {rows.length === 0 && !open && <p className="text-[13.5px] text-muted-foreground">No agreements yet.</p>}
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
              <div className="min-w-0 flex-1 basis-56">
                <p className="truncate text-[14px] font-medium">{r.title}</p>
                <p className="text-[12.5px] text-muted-foreground">
                  {r.status === "signed" ? `Signed ${fmt(r.signedAt)} ${r.signedVia === "in_person" ? "in person" : "by link"}` : r.status === "void" ? "Withdrawn" : r.sentAt ? `Sent ${fmt(r.sentAt)}, waiting for a signature` : "Ready, waiting for a signature"}
                </p>
              </div>
              {r.isMinor && <Badge tone="info">Minor, co-signed</Badge>}
              <Badge tone={r.status === "signed" ? "success" : r.status === "void" ? "neutral" : "warning"}>{r.status === "signed" ? "Signed" : r.status === "void" ? "Withdrawn" : "Unsigned"}</Badge>
              {r.status === "signed" && (
                <a className={buttonVariants({ variant: "secondary", size: "sm" })} href={`/api/staff-agreements/${r.id}/pdf`}>
                  <Download /> PDF
                </a>
              )}
              {r.status === "pending" && canManage && (
                <div className="flex flex-wrap gap-2">
                  <Link className={buttonVariants({ size: "sm" })} href={`/team/${userId}/agreements/${r.id}/sign`}>
                    <PenLine /> Sign in person
                  </Link>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      await navigator.clipboard.writeText(r.publicUrl);
                      toast.success("Signing link copied");
                    }}
                  >
                    <Copy /> Copy link
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={pending}
                    onClick={() =>
                      start(async () => {
                        const x = await emailStaffAgreementAction(userId, r.id);
                        x.ok ? toast.success(x.message) : toast.error(x.message);
                        router.refresh();
                      })
                    }
                  >
                    <Mail /> Email
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      confirm("Withdraw this agreement? The link stops working.") &&
                      start(async () => {
                        const x = await voidStaffAgreementAction(userId, r.id);
                        x.ok ? toast.success(x.message) : toast.error(x.message);
                        router.refresh();
                      })
                    }
                  >
                    Withdraw
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}
