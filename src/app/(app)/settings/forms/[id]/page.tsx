import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { formUrls, getForm } from "@/server/domain/forms";
import { listLeadSources } from "@/server/domain/leads";
import { fmtTz } from "@/lib/tz-input";
import { AiPage } from "./ai-page";
import { FormBuilder } from "./form-builder";

export const metadata: Metadata = { title: "Website form" };

export default async function FormPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = await getForm(actor, id).catch(() => null);
  if (!d) notFound();
  const sources = await listLeadSources(actor);
  const urls = formUrls(d.form.publicId);
  const options = sources.map((s) => ({ key: s.key, name: s.name }));
  const submissions = d.submissions.map(({ s, lead }) => ({ id: s.id, leadId: s.leadId, lead, at: fmtTz(s.createdAt, actor.timezone, "MMM d, h:mm a"), page: s.pageUrl }));
  if (d.form.settings.kind === "ai")
    return <AiPage key={id} orgName={actor.organizationName} canEdit={can(actor, "settings.manage")} form={{ id: d.form.id, name: d.form.name, fields: d.form.fields, settings: d.form.settings, active: d.form.active }} submitUrl={urls.submit} sources={options} submissions={submissions} />;
  return (
    <FormBuilder
      key={id}
      orgName={actor.organizationName}
      orgPhone={d.orgPhone}
      canEdit={can(actor, "settings.manage")}
      form={{ id: d.form.id, name: d.form.name, publicId: d.form.publicId, fields: d.form.fields, settings: d.form.settings, active: d.form.active }}
      urls={urls}
      sources={options}
      submissions={submissions}
    />
  );
}
