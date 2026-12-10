"use client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { EXTRAS, EXTRA_LABEL, SIZE_LABEL, SIZE_STEP, VEHICLE_SIZES, sizePrice, type DetailingPrices } from "@/lib/detailing";
import { formatMoney } from "@/lib/money";
import { saveDetailingPricesAction } from "../actions";

const dollars = (c: number | undefined) => (c ? (c / 100).toFixed(2) : "");

export function DetailingPricesForm({ prices, services, canEdit }: { prices: DetailingPrices; services: { id: string; name: string; basePriceCents: number }[]; canEdit: boolean }) {
  return (
    <ActionForm action={saveDetailingPricesAction} className="space-y-5">
      <Card>
        <CardHeader title="Services" description={`Blank sizes use the car price × ${VEHICLE_SIZES.slice(1).map((s) => SIZE_STEP[s]).join(" / ")}, rounded to the dollar.`} />
        {services.length === 0 ? (
          <EmptyState title="No detailing services yet" description="Add services in the price book first." />
        ) : (
          <CardBody>
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[640px] text-[13.5px]">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Service</th>
                    {VEHICLE_SIZES.map((s) => (
                      <th key={s} className="py-2 pr-3 font-medium">
                        {SIZE_LABEL[s]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {services.map((svc) => (
                    <tr key={svc.id} className="border-t border-border">
                      <td className="py-2 pr-3 font-medium">{svc.name}</td>
                      {VEHICLE_SIZES.map((s) => (
                        <td key={s} className="py-1.5 pr-3">
                          <TextField
                            name={`svc.${svc.id}.${s}`}
                            label={`${svc.name}: ${SIZE_LABEL[s]}`}
                            className="[&_label]:sr-only"
                            inputMode="decimal"
                            placeholder={formatMoney(sizePrice(prices, svc, s)).replace(/^\$/, "")}
                            defaultValue={dollars(prices.services[svc.id]?.[s])}
                            disabled={!canEdit}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardBody>
        )}
      </Card>
      <Card>
        <CardHeader title="Condition extras" description="Added to a quote when you tick them. Leave blank if you don't charge for it." />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          {EXTRAS.map((e) => (
            <TextField key={e} name={`extra.${e}`} label={`${EXTRA_LABEL[e]} ($)`} inputMode="decimal" defaultValue={dollars(prices.extras[e])} disabled={!canEdit} />
          ))}
        </CardBody>
      </Card>
      {canEdit && <SubmitButton>Save prices</SubmitButton>}
    </ActionForm>
  );
}
