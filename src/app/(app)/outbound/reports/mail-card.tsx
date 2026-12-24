"use client";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/input";
import { MAIL_EVERY, type MailEvery } from "@/lib/outbound-reports";
import { useRun } from "@/lib/use-run";
import { sendReportNowAction, setReportMailAction } from "./actions";

/** Turn the report email on or off, for yourself only. */
export function MailCard({ every, email, connected }: { every: MailEvery | null; email: string; connected: boolean }) {
  const { pending, run } = useRun();
  return (
    <Card>
      <CardHeader title="Get this by email" />
      <CardBody className="space-y-4">
        <p className="text-[13.5px] text-muted-foreground">
          {connected ? `The main numbers, sent to ${email} at 8 in the morning. A stretch with nothing in it is skipped.` : "Squall can't send email yet. Connect email in Settings first."}
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Send it to me" htmlFor="rm-every">
            <Select id="rm-every" className="w-56" value={every ?? ""} disabled={pending || (!connected && !every)} onChange={(e) => run(() => setReportMailAction((e.target.value || null) as MailEvery | null))}>
              <option value="">Never</option>
              {Object.entries(MAIL_EVERY).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Button variant="secondary" disabled={!connected} loading={pending} onClick={() => run(sendReportNowAction)}>
            Send one now
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
