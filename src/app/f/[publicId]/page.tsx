import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublicForm } from "@/server/domain/forms";
import { HostedLanding } from "./hosted-landing";
import { HostedForm } from "./hosted-form";
import { MetaPixel } from "./meta-pixel";

export async function generateMetadata({ params }: { params: Promise<{ publicId: string }> }): Promise<Metadata> {
  const f = await getPublicForm((await params).publicId);
  return { title: f ? (f.settings.offer?.headline || f.settings.title || f.name) : "Form", robots: { index: false } };
}

export default async function PublicFormPage({ params, searchParams }: { params: Promise<{ publicId: string }>; searchParams: Promise<{ embed?: string; page?: string; sent?: string; error?: string }> }) {
  const { publicId } = await params;
  const sp = await searchParams;
  const f = await getPublicForm(publicId);
  if (!f) notFound();
  const embed = sp.embed === "1";
  // Somebody whose browser sent the plain form still gets its thank-you or its error, so those stay with HostedForm.
  if (f.settings.kind === "landing" && !sp.sent && !sp.error)
    return (
      <>
        {f.metaPixelId && <MetaPixel id={f.metaPixelId} />}
        <HostedLanding publicId={publicId} framed={embed} page={sp.page ?? null} dark={f.settings.theme === "dark"} by={f.orgName} />
      </>
    );
  return (
    <div className={embed ? "bg-transparent p-1" : "min-h-dvh bg-background px-3 py-6 sm:py-10"}>
      {f.metaPixelId && <MetaPixel id={f.metaPixelId} />}
      <HostedForm form={f} embed={embed} page={sp.page ?? null} sent={sp.sent === "1"} error={sp.error ?? null} />
    </div>
  );
}
