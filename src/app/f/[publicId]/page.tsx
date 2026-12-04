import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublicForm } from "@/server/domain/forms";
import { HostedForm } from "./hosted-form";
import { MetaPixel } from "./meta-pixel";

export async function generateMetadata({ params }: { params: Promise<{ publicId: string }> }): Promise<Metadata> {
  const f = await getPublicForm((await params).publicId);
  return { title: f ? (f.settings.title || f.name) : "Form", robots: { index: false } };
}

export default async function PublicFormPage({ params, searchParams }: { params: Promise<{ publicId: string }>; searchParams: Promise<{ embed?: string; page?: string; sent?: string; error?: string }> }) {
  const { publicId } = await params;
  const sp = await searchParams;
  const f = await getPublicForm(publicId);
  if (!f) notFound();
  const embed = sp.embed === "1";
  return (
    <div className={embed ? "bg-transparent p-1" : "min-h-dvh bg-background px-3 py-6 sm:py-10"}>
      {f.metaPixelId && <MetaPixel id={f.metaPixelId} />}
      <HostedForm form={f} embed={embed} page={sp.page ?? null} sent={sp.sent === "1"} error={sp.error ?? null} />
    </div>
  );
}
