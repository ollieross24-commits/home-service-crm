"use client";
import { useState } from "react";
import { Copy, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatInTz } from "@/lib/dates";
import { lines, tally, type SiteCheck } from "@/lib/site-check";
import { useRun } from "@/lib/use-run";
import { checkSiteAction } from "../../crm-actions";

export type ProspectReport = { link: string | null; result: SiteCheck | null; problem: string | null; opens: number; openedAt: string | null; createdAt: string };

/** What's worth fixing on their website: something to say on the call, and a page to send them. */
export function ReportCard({ id, website, report, canEdit, tz }: { id: string; website: string; report: ProspectReport | null; canEdit: boolean; tz: string }) {
  const { pending, run } = useRun();
  const [url, setUrl] = useState("");
  if (!report && !canEdit) return null;
  const check = () => run(() => checkSiteAction(id, website ? "" : url));
  const n = report?.result ? tally(report.result.results) : null;
  const fix = report?.result ? lines(report.result, false) : [];
  const copy = (link: string) => void navigator.clipboard.writeText(link).then(() => toast.success("Link copied"), () => toast.error("Couldn't copy. Open the report and copy its address."));
  return (
    <Card>
      <CardHeader
        title="Website report"
        actions={
          canEdit && website ? (
            <Button size="sm" variant="secondary" loading={pending} onClick={check}>
              {report ? "Check again" : "Check their website"}
            </Button>
          ) : undefined
        }
      />
      <CardBody className="space-y-3 text-[13.5px]">
        {!report && website && <p className="text-muted-foreground">Squall opens their front page and lists what&apos;s worth fixing. It&apos;s a reason to call, and a page you can send them.</p>}
        {!website && canEdit && (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              check();
            }}
          >
            <Input aria-label="Their website" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={300} placeholder="theirbusiness.com" autoCapitalize="none" autoCorrect="off" />
            <Button type="submit" variant="secondary" loading={pending} disabled={!url.trim()}>
              Check it
            </Button>
          </form>
        )}
        {report?.problem && (
          <p>
            {report.problem}
            {report.result && <span className="text-muted-foreground"> This is from the last time it worked.</span>}
          </p>
        )}
        {report && n && (
          <>
            <p>
              <span className="font-medium">
                {n.good} of {n.of} in place.
              </span>{" "}
              <span className="text-muted-foreground">
                Checked {formatInTz(report.createdAt, tz, "MMM d")}. {report.openedAt ? `They opened it ${formatInTz(report.openedAt, tz, "MMM d, h:mm a")}.` : "Not opened yet."}
              </span>
            </p>
            {fix.length > 0 && (
              <ul className="list-disc space-y-1 pl-4 marker:text-muted-foreground">
                {fix.map((x) => (
                  <li key={x.key}>{x.bad}</li>
                ))}
              </ul>
            )}
            {report.link && (
              <div className="flex flex-wrap gap-2 pt-1">
                <a href={report.link} target="_blank" rel="noreferrer" className={buttonVariants({ size: "sm", variant: "secondary" })}>
                  <ExternalLink /> Open report
                </a>
                <Button size="sm" variant="ghost" onClick={() => copy(report.link!)}>
                  <Copy /> Copy link
                </Button>
              </div>
            )}
          </>
        )}
      </CardBody>
    </Card>
  );
}
