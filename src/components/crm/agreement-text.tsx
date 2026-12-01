import { escapeHtml } from "@/lib/html";

/** Renders the small markdown subset used in agreements (# headings, - bullets, **bold**). Input is escaped first. */
export function AgreementText({ body }: { body: string }) {
  const html = body
    .split(/\r?\n/)
    .map((raw) => {
      const line = escapeHtml(raw).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
      if (line.startsWith("# ")) return `<h2 class="mb-2 mt-1 text-[18px] font-semibold">${line.slice(2)}</h2>`;
      if (line.startsWith("## ")) return `<h3 class="mb-1 mt-4 text-[14.5px] font-semibold">${line.slice(3)}</h3>`;
      if (line.startsWith("- ")) return `<li class="ml-5 list-disc">${line.slice(2)}</li>`;
      if (!line.trim()) return "";
      return `<p class="my-1.5">${line}</p>`;
    })
    .join("");
  return <div className="text-[14px] leading-relaxed" dangerouslySetInnerHTML={{ __html: html }} />;
}
