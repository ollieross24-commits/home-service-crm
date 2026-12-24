import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Progress } from "@/components/learn/frame";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { sizeText } from "@/lib/courses";
import { requireActor } from "@/server/auth/context";
import { training } from "@/server/domain/courses/learn";
import { openTrainingAction } from "./actions";

export const metadata: Metadata = { title: "Training" };

/** Courses the agency behind a client account shares with it. Each person keeps their own place. */
export default async function TrainingPage() {
  const actor = await requireActor();
  const t = await training(actor);
  if (!t) notFound();
  return (
    <>
      <PageHeader title="Training" description={`Courses from ${t.agency}. Everyone on your team keeps their own place.`} />
      <ul className="grid gap-4 md:grid-cols-2">
        {t.courses.map((c) => (
          <li key={c.id}>
            <Card className="flex h-full flex-col overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {c.coverId && <img src={`/api/page-image/${c.coverId}`} alt="" className="aspect-[2.4] w-full object-cover" />}
              <div className="flex flex-1 flex-col p-5">
                <h2 className="text-[17px] font-semibold leading-snug">{c.title}</h2>
                {c.summary && <p className="mt-1.5 text-[14px] text-muted-foreground">{c.summary}</p>}
                <div className="mt-auto pt-5">
                  {c.started ? <Progress done={c.done} total={c.total} /> : <p className="text-[13.5px] text-muted-foreground">{sizeText(c.sections)}</p>}
                  <form action={openTrainingAction.bind(null, c.id)} className="mt-4">
                    <Button type="submit" variant={c.finished ? "secondary" : "primary"} aria-label={`${c.finished ? "Look again at" : c.done ? "Continue" : "Start"} ${c.title}`}>
                      {c.finished ? "Look again" : c.done ? "Continue" : "Start"}
                    </Button>
                  </form>
                </div>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
}
