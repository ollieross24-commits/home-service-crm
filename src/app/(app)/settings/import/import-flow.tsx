"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { unzipSync } from "fflate";
import { CheckCircle2, FileArchive, FileWarning, Upload, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardFooter, CardHeader } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/switch";
import { Alert } from "@/components/ui/misc";
import { formatMoney } from "@/lib/money";
import { IMPORT_BATCH, readCrmExport, type ImportBundle } from "@/lib/crm-import";
import { cn } from "@/lib/utils";
import { importBatchAction } from "./actions";

type Kind = "customers" | "jobs" | "invoices" | "expenses" | "pins";
const ORDER: Kind[] = ["customers", "jobs", "invoices", "expenses", "pins"];
const LABEL: Record<Kind, string> = { customers: "Customers", jobs: "Jobs", invoices: "Invoices", expenses: "Expenses", pins: "Map pins" };
const SOURCE_NAME: Record<string, string> = { revdek: "RevDek", jobber: "Jobber", housecall: "Housecall Pro", servicetitan: "ServiceTitan", workiz: "Workiz", markate: "Markate", gorilladesk: "GorillaDesk", squeegee: "Squeegee", file: "your file" };
const MAX_BYTES = 50 * 1024 * 1024;

type Tally = { created: number; matched: number; skipped: number; done: number; total: number };
const empty = (): Record<Kind, Tally> => Object.fromEntries(ORDER.map((k) => [k, { created: 0, matched: 0, skipped: 0, done: 0, total: 0 }])) as Record<Kind, Tally>;

async function readFiles(list: FileList): Promise<{ name: string; text: string }[]> {
  const out: { name: string; text: string }[] = [];
  const dec = new TextDecoder("utf-8");
  for (const f of Array.from(list)) {
    if (f.size > MAX_BYTES) throw new Error(`${f.name} is over 50 MB. Export a smaller date range, or send the files one at a time.`);
    if (/\.zip$/i.test(f.name)) {
      const files = unzipSync(new Uint8Array(await f.arrayBuffer()), { filter: (e) => /\.csv$/i.test(e.name) && !/(^|\/)(__MACOSX|\.)/.test(e.name) });
      for (const [name, bytes] of Object.entries(files)) out.push({ name, text: dec.decode(bytes) });
    } else if (/\.csv$/i.test(f.name)) {
      out.push({ name: f.name, text: await f.text() });
    }
  }
  if (!out.length) throw new Error("We couldn't find any CSV files in that. Choose the .zip your old CRM gave you, or its .csv files.");
  return out;
}

export function ImportFlow() {
  const input = useRef<HTMLInputElement>(null);
  const [bundle, setBundle] = useState<ImportBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [drag, setDrag] = useState(false);
  const [pick, setPick] = useState<Record<Kind, boolean>>({ customers: true, jobs: true, invoices: true, expenses: true, pins: true });
  const [stage, setStage] = useState<"preview" | "running" | "done">("preview");
  const [tally, setTally] = useState(empty);
  const [problems, setProblems] = useState<string[]>([]);

  async function load(list: FileList | null) {
    if (!list?.length) return;
    setError(null);
    setReading(true);
    try {
      const b = readCrmExport(await readFiles(list));
      if (!ORDER.some((k) => b[k].length)) throw new Error("We read the files but found nothing we know how to bring in. Check they're customer, job or invoice lists.");
      setBundle(b);
      setStage("preview");
      setTally(empty());
      setProblems([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "We couldn't read that file.");
      setBundle(null);
    } finally {
      setReading(false);
      if (input.current) input.current.value = "";
    }
  }

  async function run() {
    if (!bundle) return;
    setStage("running");
    const t = empty();
    for (const k of ORDER) t[k].total = pick[k] ? bundle[k].length : 0;
    setTally({ ...t });
    const probs: string[] = [];
    for (const k of ORDER) {
      if (!pick[k]) continue;
      const rows = bundle[k];
      const size = IMPORT_BATCH[k];
      for (let i = 0; i < rows.length; i += size) {
        const r = await importBatchAction({ source: bundle.source, batch: { kind: k, rows: rows.slice(i, i + size) } });
        if (!r.ok) {
          probs.push(`${LABEL[k]} ${i + 1}–${Math.min(i + size, rows.length)}: ${r.message}`);
          t[k].skipped += Math.min(size, rows.length - i);
        } else {
          t[k].created += r.data.created;
          t[k].matched += r.data.matched;
          t[k].skipped += r.data.skipped;
          probs.push(...r.data.problems);
        }
        t[k].done = Math.min(i + size, rows.length);
        setTally({ ...t, [k]: { ...t[k] } });
      }
    }
    setProblems(probs);
    setStage("done");
  }

  if (!bundle || error) {
    return (
      <Card>
        <CardHeader title="Bring your data over" description="Upload the export from your old CRM. We'll show you what's in it before anything is saved." />
        <CardBody className="space-y-4">
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              void load(e.dataTransfer.files);
            }}
            className={cn(
              "flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed border-border-strong px-6 py-10 text-center transition-colors hover:border-primary hover:bg-primary-soft/40",
              drag && "border-primary bg-primary-soft/60",
            )}
          >
            <FileArchive className="size-8 text-primary" aria-hidden />
            <span className="text-[15px] font-medium">{reading ? "Reading your files…" : "Choose your export (.zip or .csv)"}</span>
            <span className="text-[13px] text-muted-foreground">or drag it here. It&apos;s read on your device first, nothing is saved yet.</span>
            <input ref={input} type="file" accept=".zip,.csv,application/zip,text/csv" multiple className="sr-only" aria-label="Export file" onChange={(e) => void load(e.target.files)} disabled={reading} />
          </label>
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="text-[13px] text-muted-foreground">
            <p className="font-medium text-foreground">Where to get the export</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              <li>RevDek: upload the export zip as it is. Customers, jobs, invoices, expenses and map pins all come across.</li>
              <li>Jobber and others: export your clients (and jobs and invoices, if you can) to CSV and choose them all at once.</li>
              <li>Anything else: a spreadsheet of customers with name, phone, email and address columns, saved as CSV.</li>
            </ul>
          </div>
        </CardBody>
      </Card>
    );
  }

  const total = ORDER.reduce((n, k) => n + (pick[k] ? bundle[k].length : 0), 0);
  const invoiceSum = bundle.invoices.reduce((t, i) => t + i.amountCents, 0);
  const rows: { k: Kind; detail: string }[] = [
    { k: "customers", detail: `${bundle.customers.filter((c) => c.address).length} with an address, ${bundle.customers.filter((c) => c.phone).length} with a phone number` },
    { k: "jobs", detail: `${bundle.jobs.filter((j) => j.completed).length} finished, ${bundle.jobs.filter((j) => !j.completed).length} still to do` },
    { k: "invoices", detail: `${formatMoney(invoiceSum)} in total, ${bundle.invoices.filter((i) => i.paid).length} paid` },
    { k: "expenses", detail: `${formatMoney(bundle.expenses.reduce((t, e) => t + e.amountCents, 0))} across ${new Set(bundle.expenses.map((e) => e.category)).size} categories` },
    { k: "pins", detail: `${bundle.pins.filter((p) => p.status === "sold").length} sold, ${bundle.pins.filter((p) => p.status === "come_back").length} to revisit` },
  ];
  const running = stage === "running";
  const done = stage === "done";
  const sumOf = (f: keyof Tally) => ORDER.reduce((n, k) => n + tally[k][f], 0);

  return (
    <Card>
      <CardHeader
        title={done ? "Import finished" : `From ${SOURCE_NAME[bundle.source] ?? bundle.source}`}
        description={
          done
            ? `${sumOf("created")} added${sumOf("matched") ? `, ${sumOf("matched")} already here` : ""}${sumOf("skipped") ? `, ${sumOf("skipped")} couldn't be brought in` : ""}.`
            : "Untick anything you don't want. Running it again later skips what's already in."
        }
      />
      <CardBody className="p-0">
        <ul className="divide-y divide-border">
          {rows.map(({ k, detail }) => {
            const n = bundle[k].length;
            const t = tally[k];
            const pct = t.total ? Math.round((t.done / t.total) * 100) : 0;
            return (
              <li key={k} className={cn("flex items-center gap-3 px-5 py-3", !n && "opacity-50")}>
                <Checkbox
                  checked={pick[k] && n > 0}
                  disabled={!n || running || done}
                  onCheckedChange={(v) => setPick((p) => ({ ...p, [k]: v === true }))}
                  aria-label={`Import ${LABEL[k].toLowerCase()}`}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-medium">
                    {LABEL[k]} <span className="tabular text-muted-foreground">{n}</span>
                  </p>
                  <p className="truncate text-[12.5px] text-muted-foreground">
                    {done && pick[k] && n ? `${t.created} added${t.matched ? `, ${t.matched} already here` : ""}${t.skipped ? `, ${t.skipped} skipped` : ""}` : n ? detail : "None in this export"}
                  </p>
                  {(running || done) && pick[k] && n > 0 && (
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label={`${LABEL[k]} progress`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                      <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
                    </div>
                  )}
                </div>
                {done && pick[k] && n > 0 && <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden />}
              </li>
            );
          })}
          {bundle.people.length > 0 && (
            <li className="flex items-start gap-3 bg-surface-2/40 px-5 py-3">
              <Users className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              <p className="text-[13px] text-muted-foreground">
                <span className="font-medium text-foreground">
                  {bundle.people.length} team {bundle.people.length === 1 ? "member" : "members"}
                </span>{" "}
                ({bundle.people.map((p) => p.name.split(" ")[0]).join(", ")}) aren&apos;t added for you. Invite them from{" "}
                <Link href="/team" className="font-medium text-primary hover:underline">
                  Team
                </Link>{" "}
                so they get their own sign-in, then set their pay.
              </p>
            </li>
          )}
        </ul>
        {(bundle.skipped.length > 0 || problems.length > 0 || bundle.files.some((f) => !f.kind && f.rows === 0)) && (
          <div className="space-y-2 border-t border-border px-5 py-3 text-[13px]">
            {bundle.files.filter((f) => !f.kind).length > 0 && (
              <p className="text-muted-foreground">
                Not used: {bundle.files.filter((f) => !f.kind).map((f) => f.name).join(", ")} (nothing in them we can bring in).
              </p>
            )}
            {bundle.skipped.length > 0 && (
              <details>
                <summary className="flex cursor-pointer items-center gap-1.5 text-muted-foreground">
                  <FileWarning className="size-3.5" aria-hidden /> {bundle.skipped.length} rows left out when reading
                </summary>
                <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                  {bundle.skipped.slice(0, 30).map((s, i) => (
                    <li key={i}>
                      {s.file} line {s.row}: {s.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {problems.length > 0 && (
              <details open>
                <summary className="cursor-pointer font-medium text-foreground">{problems.length} couldn&apos;t be saved</summary>
                <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                  {problems.slice(0, 30).map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </CardBody>
      <CardFooter className="flex-wrap justify-between">
        {done ? (
          <>
            <Button variant="ghost" onClick={() => setBundle(null)}>
              Import another file
            </Button>
            <div className="flex gap-2">
              {tally.pins.created > 0 && (
                <Link href="/canvassing" className="inline-flex h-9 items-center whitespace-nowrap rounded-md border border-border px-3 text-[13.5px] font-medium hover:bg-surface-2">
                  Open the map
                </Link>
              )}
              <Link href="/customers" className="inline-flex h-9 items-center whitespace-nowrap rounded-md bg-primary px-3 text-[13.5px] font-medium text-primary-foreground hover:bg-primary/90">
                See customers
              </Link>
            </div>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => setBundle(null)} disabled={running}>
              Choose a different file
            </Button>
            <Button onClick={run} loading={running} disabled={!total}>
              <Upload className="size-4" aria-hidden /> {running ? "Importing…" : `Import ${total} ${total === 1 ? "record" : "records"}`}
            </Button>
          </>
        )}
      </CardFooter>
    </Card>
  );
}
