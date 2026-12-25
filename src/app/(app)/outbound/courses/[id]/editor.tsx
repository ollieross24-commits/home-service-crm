"use client";
import { useEffect, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { Copy, ExternalLink, MoreHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { LearnTitle } from "@/components/learn/frame";
import { LessonBody } from "@/components/learn/lesson-body";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Alert, PageHeader } from "@/components/ui/misc";
import { Switch, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/switch";
import { courseProblem, lessonsOf, sizeText, type Section } from "@/lib/courses";
import { DEFAULT_STYLE, pageTokens, videoEmbed } from "@/lib/landing-pages";
import { useRun } from "@/lib/use-run";
import type { AgencyPost } from "@/server/domain/courses/talk";
import { copyCourseAction, deleteCourseAction, saveCourseAction, setCourseLiveAction } from "../actions";
import { Picture } from "../../pages/pictures/picture";
import { LessonsEditor } from "./lessons";
import { People, type Person } from "./people";
import { Talk } from "./talk";

type Draft = { title: string; summary: string; slug: string; coverId: string; sections: Section[]; open: boolean; forClients: boolean; inOrder: boolean; passPercent: string; certificate: boolean; talk: boolean; tag: string };
type Props = { id: string | null; live: boolean; savedSlug: string | null; messageKey: string | null; start: Draft; base: string; tz: string; canEdit: boolean; tab: "lessons" | "people" | "settings" | "talk"; accent: string | null; tags: string[]; doneByLesson: Record<string, number>; total: number; people: Person[]; canEmail: boolean; posts: AgencyPost[] };

export function Editor({ id, live, savedSlug, messageKey, start, base, tz, canEdit, tab, accent, tags, doneByLesson, total, people, canEmail, posts }: Props) {
  const router = useRouter();
  const { pending, run } = useRun();
  const [v, setV] = useState(start);
  const [saved, setSaved] = useState(id ? JSON.stringify(start) : "");
  const [open, setOpen] = useState<string | null>(id ? null : (lessonsOf(start.sections)[0]?.id ?? null));
  const [deleting, setDeleting] = useState(false);
  const set = (p: Partial<Draft>) => setV((x) => ({ ...x, ...p }));
  const dirty = JSON.stringify(v) !== saved;
  const problem = courseProblem(v);
  // Follows what's saved, not a switch somebody just touched.
  const talkOn = saved ? !!(JSON.parse(saved) as Draft).talk : false;
  const toAnswer = posts.filter((p) => p.waiting || p.waitingReplies || (!p.agency && !p.gone && !p.replies)).length;
  const link = savedSlug ? `${base}/learn/${savedSlug}` : null;
  const shown = lessonsOf(v.sections).find((l) => l.id === open);
  const hasQuiz = lessonsOf(v.sections).some((l) => l.quiz.length);
  const copy = (text: string, what: string) => void navigator.clipboard.writeText(text).then(() => toast.success(`${what} copied`), () => toast.error("Couldn't copy. Select it instead."));

  // Long lessons are easy to lose to a closed tab.
  useEffect(() => {
    if (!dirty || !canEdit) return;
    const stop = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stop);
    return () => window.removeEventListener("beforeunload", stop);
  }, [dirty, canEdit]);

  const save = (then?: (id: string) => void) =>
    run(
      () => saveCourseAction({ id: id ?? undefined, ...v }),
      (r) => {
        const d = r.data as { id: string; slug: string };
        const now = { ...v, slug: d.slug };
        setV(now);
        setSaved(JSON.stringify(now));
        if (then) then(d.id);
        else if (!id) router.replace(`/outbound/courses/${d.id}`);
      },
    );
  const turn = (to: boolean) => {
    const go = (cid: string) => run(() => setCourseLiveAction(cid, to), () => { if (!id) router.replace(`/outbound/courses/${cid}`); });
    if (to && (dirty || !id)) save(go);
    else go(id!);
  };
  const choice = (k: "open" | "forClients" | "inOrder" | "certificate" | "talk", label: string, what: string) => (
    <label className="flex items-start justify-between gap-4">
      <span>
        <span className="block text-[13.5px] font-medium">{label}</span>
        <span className="block text-[12.5px] text-muted-foreground">{what}</span>
      </span>
      <Switch checked={v[k]} disabled={!canEdit} onCheckedChange={(x) => set({ [k]: x })} aria-label={label} />
    </label>
  );

  return (
    <>
      <PageHeader
        title={v.title || "New course"}
        description={
          live && link && v.open ? (
            <a href={link} target="_blank" rel="noreferrer" className="break-all underline underline-offset-4 hover:text-foreground">
              {link.replace(/^https?:\/\//, "")}
            </a>
          ) : (
            `${sizeText(v.sections)}.`
          )
        }
        actions={
          canEdit ? (
            <>
              <label className="mr-2 flex items-center gap-2 text-[13.5px]">
                <Switch checked={live} disabled={pending} onCheckedChange={turn} aria-label="On" /> {live ? "On" : "Off"}
              </label>
              {live && link && v.open && (
                <Button variant="secondary" onClick={() => copy(link, "Link")}>
                  <Copy /> Copy link
                </Button>
              )}
              <Button onClick={() => save()} loading={pending} disabled={!dirty || !v.title.trim()}>
                {dirty ? "Save" : "Saved"}
              </Button>
              {id && (
                <Dropdown>
                  <DropdownTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="More">
                      <MoreHorizontal />
                    </Button>
                  </DropdownTrigger>
                  <DropdownContent>
                    {live && link && v.open && (
                      <DropdownItem onSelect={() => window.open(link, "_blank", "noopener")}>
                        <ExternalLink /> Open its page
                      </DropdownItem>
                    )}
                    {live && messageKey && (
                      <DropdownItem onSelect={() => copy(`{{course.${messageKey}}}`, "Fill-in for messages")}>
                        <Copy /> Copy the fill-in for messages
                      </DropdownItem>
                    )}
                    <DropdownItem onSelect={() => run(() => copyCourseAction(id), (r) => router.push(`/outbound/courses/${(r.data as { id: string }).id}`))}>
                      <Copy /> Make a copy
                    </DropdownItem>
                    <DropdownItem onSelect={() => setDeleting(true)}>
                      <Trash2 /> Delete
                    </DropdownItem>
                  </DropdownContent>
                </Dropdown>
              )}
            </>
          ) : (
            <Badge tone={live ? "success" : "neutral"}>{live ? "On" : "Off"}</Badge>
          )
        }
      />
      <Tabs defaultValue={tab}>
        <TabsList className="mb-4">
          <TabsTrigger value="lessons">Lessons</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
          {id && <TabsTrigger value="people">People{total ? ` ${total}` : ""}</TabsTrigger>}
          {id && (talkOn || posts.length > 0) && <TabsTrigger value="talk">Discussion{toAnswer ? ` ${toAnswer}` : ""}</TabsTrigger>}
        </TabsList>
        {canEdit && !live && problem && <Alert tone="warning" title="Before you turn it on" className="mb-4">{problem}.</Alert>}

        <TabsContent value="lessons">
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
            <Card>
              <CardBody className="space-y-5">
                <Field label="Course name" htmlFor="co-title">
                  <Input id="co-title" value={v.title} disabled={!canEdit} onChange={(e) => set({ title: e.target.value })} maxLength={120} />
                </Field>
                <LessonsEditor sections={v.sections} onChange={(sections) => set({ sections })} open={open} setOpen={setOpen} done={doneByLesson} readOnly={!canEdit} />
              </CardBody>
            </Card>
            <div className="max-lg:hidden lg:sticky lg:top-20">
              <div className="max-h-[82dvh] overflow-auto rounded-lg border border-border" style={pageTokens({ ...DEFAULT_STYLE, accent: accent && /^#[0-9a-f]{6}$/i.test(accent) ? accent : DEFAULT_STYLE.accent }) as CSSProperties}>
                <div className="min-h-72 bg-background p-8 text-foreground" aria-label="The lesson as people see it" role="region" tabIndex={0}>
                  {shown ? (
                    <>
                      <LearnTitle className="mb-7">{shown.title || "New lesson"}</LearnTitle>
                      <LessonBody lesson={{ ...shown, embed: videoEmbed(shown.video), links: shown.links.filter((x) => x.label) }} />
                      {shown.quiz.length > 0 && <p className="mt-8 border-t border-border pt-6 text-[15px] text-muted-foreground">{shown.quiz.length === 1 ? "One quiz question comes here." : `${shown.quiz.length} quiz questions come here.`}</p>}
                    </>
                  ) : (
                    <p className="text-[15px] text-muted-foreground">Open a lesson to see it the way people will.</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="settings">
          <div className="grid max-w-4xl items-start gap-4 md:grid-cols-2">
            <Card>
              <CardBody className="space-y-5">
                <h2 className="text-[15px] font-semibold">Who can take it</h2>
                {choice("forClients", "Show it to clients", "It's under Training in every client's account, for everyone on their team.")}
                {choice("open", "Let anyone join", "People sign up on the course's page and become prospects. It's free for them.")}
                <p className="text-[12.5px] text-muted-foreground">You can always add someone yourself, or put the course in a message or workflow.</p>
                {v.open && (
                  <>
                    <Field label="Address" htmlFor="co-slug" hint={live ? "Changing it breaks links you've already shared." : `${base.replace(/^https?:\/\//, "")}/learn/${v.slug || "your-course"}`}>
                      <Input id="co-slug" value={v.slug} disabled={!canEdit} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })} maxLength={60} placeholder="stop-losing-calls" />
                    </Field>
                    <Field label="Tag people who join" htmlFor="co-tag">
                      <Input id="co-tag" list="co-tags" value={v.tag} disabled={!canEdit} onChange={(e) => set({ tag: e.target.value })} maxLength={40} />
                      <datalist id="co-tags">
                        {tags.map((t) => (
                          <option key={t} value={t} />
                        ))}
                      </datalist>
                    </Field>
                  </>
                )}
              </CardBody>
            </Card>
            <Card>
              <CardBody className="space-y-5">
                <h2 className="text-[15px] font-semibold">How it works</h2>
                <Field label="What it's about" htmlFor="co-sum">
                  <Textarea id="co-sum" rows={3} value={v.summary} disabled={!canEdit} onChange={(e) => set({ summary: e.target.value })} maxLength={600} />
                </Field>
                <fieldset disabled={!canEdit}>
                  <Picture value={v.coverId} onChange={(coverId) => set({ coverId })} />
                </fieldset>
                {choice("inOrder", "One lesson at a time", "Each lesson opens once the one before it is done.")}
                {choice("certificate", "Give a certificate", "A page with their name on it, ready to print, once every lesson is done.")}
                {choice("talk", "Open a discussion", "People taking it can ask questions and help each other. They see first names, also between different clients.")}
                {hasQuiz && (
                  <Field label="Pass mark for quizzes" htmlFor="co-pass" hint="Percent of answers that have to be right.">
                    <Input id="co-pass" inputMode="numeric" className="w-24" value={v.passPercent} disabled={!canEdit} onChange={(e) => set({ passPercent: e.target.value.replace(/\D/g, "").slice(0, 3) })} />
                  </Field>
                )}
              </CardBody>
            </Card>
          </div>
        </TabsContent>

        {id && (
          <TabsContent value="people">
            <Card>
              <CardBody>
                <People courseId={id} live={live} people={people} total={total} sections={v.sections} tz={tz} canEdit={canEdit} canEmail={canEmail} />
              </CardBody>
            </Card>
          </TabsContent>
        )}
        {id && (talkOn || posts.length > 0) && (
          <TabsContent value="talk">
            <Card>
              <CardBody>
                <Talk courseId={id} on={talkOn} posts={posts} canEdit={canEdit} />
              </CardBody>
            </Card>
          </TabsContent>
        )}
      </Tabs>

      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent size="sm" title="Delete this course?" description={total ? `${total === 1 ? "One person" : `${total} people`} can't open it any more, and what they finished is deleted too.` : "Its lessons are deleted for good."}>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDeleting(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={pending} onClick={() => run(() => deleteCourseAction(id!), () => router.push("/outbound/courses"))}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
