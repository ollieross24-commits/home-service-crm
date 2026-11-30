import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";

type FunnelData = {
  total: number;
  lost: number;
  funnel: { stageId: string; name: string; color: string; kind: string; current: number; reached: number; valueCents: number }[];
  bySource: { sourceId: string | null; name: string; total: number; converted: number }[];
};

export function Funnel({ data }: { data: FunnelData }) {
  const max = Math.max(1, data.total);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader title="Pipeline funnel" description={`${data.total} leads in this period · ${data.lost} lost`} />
        <CardBody className="space-y-2.5">
          {data.funnel.map((s, i) => {
            const prev = i === 0 ? data.total : data.funnel[i - 1].reached;
            const pct = prev ? Math.round((s.reached / prev) * 100) : 0;
            return (
              <div key={s.stageId}>
                <div className="mb-1 flex justify-between text-[13px]">
                  <span className="font-medium">{s.name}</span>
                  <span className="tabular text-muted-foreground">
                    {s.reached} reached{i > 0 && ` · ${pct}% of previous`}
                  </span>
                </div>
                <div className="h-6 rounded bg-surface-2">
                  <div className="h-6 rounded" style={{ width: `${(s.reached / max) * 100}%`, background: s.color, minWidth: s.reached ? 4 : 0 }} />
                </div>
              </div>
            );
          })}
          <p className="pt-2 text-[12px] text-subtle-foreground">&quot;Reached&quot; counts leads currently at that stage or any later stage. Lost leads are excluded from progression.</p>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Conversion by source" />
        <Table>
          <THead>
            <TR>
              <TH>Source</TH>
              <TH className="text-right">Leads</TH>
              <TH className="text-right">Became customers</TH>
              <TH className="text-right">Rate</TH>
            </TR>
          </THead>
          <TBody>
            {data.bySource.map((s) => (
              <TR key={s.sourceId ?? "none"}>
                <TD>{s.name}</TD>
                <TD className="text-right tabular">{s.total}</TD>
                <TD className="text-right tabular">{s.converted}</TD>
                <TD className="text-right tabular">{s.total ? Math.round((s.converted / s.total) * 100) : 0}%</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
