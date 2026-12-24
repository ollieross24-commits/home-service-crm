import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { COURSE_STARTS, sizeText } from "@/lib/courses";
import { can } from "@/server/domain/_core/actor";
import { listCourses } from "@/server/domain/courses";
import { requireOutboundPage } from "../gate";

export const metadata: Metadata = { title: "Courses" };

export default async function CoursesPage() {
  const actor = await requireOutboundPage("leads.view");
  const rows = await listCourses(actor);
  const who = (c: (typeof rows)[number]) => [c.forClients && "your clients", c.open && "anyone who joins"].filter(Boolean).join(" and ") || "people you add";
  return (
    <>
      <PageHeader title="Courses" description="Teach clients how to use what you set up, or give leads a reason to leave their email." />
      <div className="grid gap-4 lg:grid-cols-[1.7fr_1fr]">
        <Card className="self-start">
          {rows.length === 0 ? (
            <EmptyState title="No courses yet" description="Start from one on this page. The words are yours to change before anyone sees them." />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Course</TH>
                  <TH className="text-right">People</TH>
                  <TH className="text-right">Finished</TH>
                  <TH />
                </TR>
              </THead>
              <TBody>
                {rows.map((c) => (
                  <TR key={c.id}>
                    <TD className="sm:min-w-52">
                      <Link href={`/outbound/courses/${c.id}`} className="font-medium hover:underline">
                        {c.title}
                      </Link>
                      <p className="text-[12.5px] text-muted-foreground">
                        {sizeText(c.sections)}. For {who(c)}
                      </p>
                      {c.toAnswer > 0 && (
                        <Link href={`/outbound/courses/${c.id}?tab=talk`} className="text-[12.5px] font-medium text-primary hover:underline">
                          {c.toAnswer === 1 ? "1 post needs you" : `${c.toAnswer} posts need you`}
                        </Link>
                      )}
                    </TD>
                    <TD className="text-right tabular-nums">{c.people}</TD>
                    <TD className="text-right tabular-nums">{c.finished}</TD>
                    <TD className="text-right">
                      <Badge tone={c.live ? "success" : "neutral"}>{c.live ? "On" : "Off"}</Badge>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
        {can(actor, "leads.edit") && (
          <Card className="self-start">
            <CardHeader title="Start a new one" />
            <ul className="divide-y divide-border">
              {[...COURSE_STARTS, { key: "blank", name: "Blank course", what: "Write it from the first lesson." }].map((t) => (
                <li key={t.key} className="px-5 py-3.5">
                  <Link href={`/outbound/courses/new?from=${t.key}`} className="text-[14px] font-medium hover:underline">
                    {t.name}
                  </Link>
                  <p className="text-[12.5px] leading-5 text-muted-foreground">{t.what}</p>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
