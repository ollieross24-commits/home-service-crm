import "server-only";
import type { Actor } from "@/server/domain/_core/actor";
import { listServices, resolveServiceTax } from "@/server/domain/pricebook";
import type { EditorService } from "@/components/crm/line-items-editor";

export async function editorServices(actor: Actor): Promise<{ services: EditorService[]; defaultTaxBps: number | null }> {
  const [svcs, tax] = await Promise.all([listServices(actor), resolveServiceTax(actor)]);
  return {
    defaultTaxBps: tax.defaultRateBps,
    services: svcs.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      defaultPriceCents: s.defaultPriceCents,
      defaultDurationMinutes: s.defaultDurationMinutes,
      taxRateBps: tax.rateFor(s),
      color: s.color,
    })),
  };
}
