"use client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { COUNT_RUNS, LIGHT_PRODUCTS, PRODUCT_LABEL, RUN_LABEL, RUN_TYPES, type LightingPrices } from "@/lib/lighting";
import { saveLightingPricesAction } from "../actions";

const dollars = (c: number) => (c ? (c / 100).toFixed(2) : "");

export function PricesForm({ prices, canEdit }: { prices: LightingPrices; canEdit: boolean }) {
  return (
    <ActionForm action={saveLightingPricesAction} className="space-y-5">
      <Card>
        <CardHeader title="Price per foot" description="Trees are priced per foot of lights they take. Bushes and wreaths are priced each." />
        <CardBody>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[420px] text-[13.5px]">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Run</th>
                  {LIGHT_PRODUCTS.map((p) => (
                    <th key={p} className="py-2 pr-3 font-medium">
                      {PRODUCT_LABEL[p]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {RUN_TYPES.map((t) => (
                  <tr key={t} className="border-t border-border">
                    <td className="py-2 pr-3">
                      {RUN_LABEL[t]} <span className="text-muted-foreground">{COUNT_RUNS.includes(t) ? "(each)" : "(per ft)"}</span>
                    </td>
                    {LIGHT_PRODUCTS.map((p) => (
                      <td key={p} className="py-1.5 pr-3">
                        <TextField name={`${p}.${t}`} label={`${PRODUCT_LABEL[p]}: ${RUN_LABEL[t]}`} className="[&_label]:sr-only" inputMode="decimal" placeholder="0.00" defaultValue={dollars(prices[p][t])} disabled={!canEdit} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Extras" />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <TextField name="storeyExtraPct" label="Extra for 2+ storey homes (%)" inputMode="decimal" defaultValue={String(prices.storeyExtraPct)} hint="Added to roof runs." disabled={!canEdit} />
          <TextField name="steepExtraPct" label="Extra for steep roofs, 8/12 and up (%)" inputMode="decimal" defaultValue={String(prices.steepExtraPct)} hint="Added to peaks, hips and valleys." disabled={!canEdit} />
          <TextField name="wastePct" label="Waste allowance (%)" inputMode="decimal" defaultValue={String(prices.wastePct)} hint="Extra footage for corners, clips and drops." disabled={!canEdit} />
          <TextField name="minimum" label="Minimum job price ($)" inputMode="decimal" defaultValue={dollars(prices.minimumCents)} disabled={!canEdit} />
        </CardBody>
      </Card>
      {canEdit && <SubmitButton>Save prices</SubmitButton>}
    </ActionForm>
  );
}
