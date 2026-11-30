import { TZDate } from "@date-fns/tz";
import { addDays } from "date-fns";
import { requirePagePermission } from "@/server/auth/context";
import { calendarJobs, getJob } from "@/server/domain/jobs";
import { formatInTz } from "@/lib/dates";
import { JobSheet } from "../job-sheet";

export default async function PrintDayPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const actor = await requirePagePermission("calendar.view");
  const { date } = await searchParams;
  const d = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : formatInTz(new Date(), actor.timezone, "yyyy-MM-dd");
  const [y, m, dd] = d.split("-").map(Number);
  const from = new TZDate(y, m - 1, dd, actor.timezone);
  const { scheduled } = await calendarJobs(actor, new Date(from.getTime()), new Date(addDays(from, 1).getTime()));
  const full = await Promise.all(scheduled.map((j) => getJob(actor, j.id)));
  return (
    <div className="space-y-6">
      <h1 className="text-[20px] font-bold print:hidden">
        Job sheets · {formatInTz(from, actor.timezone, "EEEE, MMMM d, yyyy")} · {full.length} jobs
      </h1>
      {full.length === 0 && <p>No jobs scheduled this day.</p>}
      {full.map((data) => (
        <JobSheet key={data.job.id} data={data} tz={actor.timezone} orgName={actor.organizationName} />
      ))}
    </div>
  );
}
