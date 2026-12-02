import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { formUrls, getForm } from "@/server/domain/forms";
import { listLeadSources } from "@/server/domain/leads";
import { fmtTz } from "@/lib/tz-input";
import { FormBuilder } from "./form-builder";

export const metadata: Metadata = { title: "Website form" };

export default async function FormPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = await getForm(actor, id).catch(() => null);
  if (!d) notFound();
  const sources = await listLeadSources(actor);
  return (
    <FormBuilder
      orgName={actor.organizationName}
      canEdit={can(actor, "settings.manage")}
      form={{ id: d.form.id, name: d.form.name, publicId: d.form.publicId, fields: d.form.fields, settings: d.form.settings, active: d.form.active }}
      urls={formUrls(d.form.publicId)}
      sources={sources.map((s) => ({ key: s.key, name: s.name }))}
      submissions={d.submissions.map(({ s, lead }) => ({ id: s.id, leadId: s.leadId, lead, at: fmtTz(s.createdAt, actor.timezone, "MMM d, h:mm a"), page: s.pageUrl }))}
    />
  );
}
