"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileSpreadsheet } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardFooter, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { Checkbox } from "@/components/ui/switch";
import { guessDelimiter, parseCsv } from "@/lib/csv";
import { batches, guessTargets, importProblems, importSummary, MAX_CELL, MAX_COLUMNS, MAX_ROWS, repeatedCompanies, targetProblem, TARGETS, type ImportCounts, type ImportField, type Target } from "@/lib/prospect-import";
import { andList, cn } from "@/lib/utils";
import { importRowsAction, startImportAction } from "../../crm-actions";

type Table = { name: string; head: string[]; rows: string[][] };
const count = (n: number, one: string) => `${n.toLocaleString("en-CA")} ${one}${n === 1 ? "" : "s"}`;
const NEW_LIST = "new";

/** Excel saves accents its own way, so a file that isn't UTF-8 is read as that. */
async function readText(f: File) {
  const bytes = await f.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function readTable(name: string, text: string): Table | string {
  const all = parseCsv(text, guessDelimiter(text)).filter((r) => r.some((c) => c.trim()));
  if (all.length < 2) return "That needs a first row with column names and at least one row under it.";
  const [head, ...rows] = all;
  if (head.length > MAX_COLUMNS) return `That has ${head.length} columns. Up to ${MAX_COLUMNS} work.`;
  if (rows.length > MAX_ROWS) return `That has ${rows.length.toLocaleString("en-CA")} rows. Split it into files of up to ${MAX_ROWS.toLocaleString("en-CA")}.`;
  return { name, head: head.map((h) => h.trim()), rows: rows.map((r) => r.slice(0, head.length).map((c) => c.slice(0, MAX_CELL))) };
}

export function ImportFlow({ lists, fields, canEdit }: { lists: { id: string; name: string }[]; fields: ImportField[]; canEdit: boolean }) {
  const router = useRouter();
  const [table, setTable] = useState<Table | null>(null);
  const [targets, setTargets] = useState<Target[]>([]);
  const [pasted, setPasted] = useState("");
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [list, setList] = useState("");
  const [newList, setNewList] = useState("");
  const [tags, setTags] = useState("");
  const [fill, setFill] = useState(false);
  const [together, setTogether] = useState(true);
  const [importId, setImportId] = useState<string | null>(null);
  /** Where they went, which can be a list made on the way. */
  const [into, setInto] = useState<string | null>(null);
  const [counts, setCounts] = useState<ImportCounts | null>(null);
  const [state, setState] = useState<"ready" | "running" | "done">("ready");

  const samples = useMemo(() => table?.head.map((_, i) => [...new Set(table.rows.slice(0, 200).map((r) => (r[i] ?? "").trim()).filter(Boolean))].slice(0, 3)) ?? [], [table]);
  const filled = useMemo(() => table?.head.map((_, i) => table.rows.some((r) => (r[i] ?? "").trim())) ?? [], [table]);
  const repeats = useMemo(() => (table ? repeatedCompanies(targets, table.rows) : 0), [table, targets]);

  const open = (name: string, text: string) => {
    const t = readTable(name, text);
    if (typeof t === "string") return setError(t);
    setError(null);
    setTable(t);
    setTargets(guessTargets(t.head, fields).map((x, i) => (t.rows.some((r) => (r[i] ?? "").trim()) ? x : "")));
    setNewList(name.replace(/\.[a-z]+$/i, "").slice(0, 80));
  };
  const pick = async (f: File | undefined) => {
    if (!f) return;
    if (/\.xlsx?$/i.test(f.name)) return setError("That's an Excel file. In Excel, choose Save As and pick CSV, or copy the rows and paste them below.");
    if (f.size > 20_000_000) return setError("That file is over 20 MB. Split it into smaller files.");
    open(f.name, await readText(f));
  };
  const reset = () => {
    setTable(null);
    setPasted("");
    setError(null);
    setImportId(null);
    setCounts(null);
    setState("ready");
  };

  const problem = table ? targetProblem(targets) ?? (list === NEW_LIST && !newList.trim() ? "Name the new list." : null) : null;

  async function run() {
    if (!table) return;
    setState("running");
    setError(null);
    try {
      let id = importId;
      if (!id) {
        const r = await startImportAction({ name: table.name, columns: targets, listId: list === NEW_LIST ? "" : list, newList: list === NEW_LIST ? newList : "", tags: tags.split(","), fill, together: together && repeats > 0 });
        if (!r.ok) throw new Error(Object.values(r.fieldErrors ?? {})[0]?.[0] ?? r.message);
        const made = r.data as { id: string; listId: string | null };
        id = made.id;
        setInto(made.listId);
        setImportId(id);
      }
      let from = 0;
      for (const rows of batches(table.rows)) {
        // Picks up where it stopped after a lost connection.
        if (from + rows.length > (counts?.rows ?? 0)) {
          const r = await importRowsAction(id, from, rows);
          if (!r.ok) throw new Error(r.message);
          setCounts(r.data as ImportCounts);
        }
        from += rows.length;
      }
      setState("done");
      router.refresh();
    } catch (e) {
      setState("ready");
      setError((e instanceof Error && e.message) || "The connection dropped. Nothing is lost, press Continue.");
      router.refresh();
    }
  }

  if (!table)
    return (
      <Card>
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
              void pick(e.dataTransfer.files[0]);
            }}
            className={cn("flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed border-border-strong px-6 py-10 text-center transition-colors focus-within:border-primary hover:border-primary hover:bg-primary-soft/40", drag && "border-primary bg-primary-soft/60")}
          >
            <FileSpreadsheet className="size-8 text-primary" aria-hidden />
            <span className="text-[15px] font-medium">Choose a CSV file</span>
            <span className="text-[13px] text-muted-foreground">or drag it here. In GoHighLevel: Contacts, select all, Export.</span>
            <input type="file" accept=".csv,.tsv,.txt,.xlsx,.xls,text/csv,text/plain" className="sr-only" aria-label="Choose a CSV file" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {error && <Alert tone="danger">{error}</Alert>}
          <Field label="Or paste rows from a spreadsheet" htmlFor="imp-text" hint="Include the row with the column names.">
            <Textarea id="imp-text" value={pasted} onChange={(e) => setPasted(e.target.value)} rows={5} />
          </Field>
          <Button variant="secondary" disabled={!pasted.trim()} onClick={() => open("Pasted list", pasted)}>
            Use these rows
          </Button>
        </CardBody>
      </Card>
    );

  if (state === "done" && counts) {
    const problems = importProblems(counts);
    return (
      <Card>
        <CardHeader title="Import finished" description={table.name} />
        <CardBody className="space-y-3 text-[13.5px]">
          <ul className="space-y-1">
            {importSummary(counts).map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
          {problems.length > 0 && <p className="text-muted-foreground">Left out: {andList(problems)}. The rest of those rows came in.</p>}
        </CardBody>
        <CardFooter>
          <Button variant="secondary" onClick={reset}>
            Import another
          </Button>
          <Link href={`/outbound/prospects${into ? `?list=${into}` : ""}`} className={buttonVariants()}>
            See prospects
          </Link>
        </CardFooter>
      </Card>
    );
  }

  const running = state === "running";
  const locked = running || !!importId;
  const empty = filled.filter((x) => !x).length;
  const dates = targets.some((t) => fields.some((f) => f.type === "date" && t === `field:${f.key}`));
  return (
    <>
      <Card>
        <CardHeader
          title="What each column is"
          description={`${table.name}, ${count(table.rows.length, "row")}`}
          actions={
            <Button size="sm" variant="secondary" onClick={reset} disabled={running}>
              Other file
            </Button>
          }
        />
        <ul className="divide-y divide-border">
          {table.head.map((h, i) =>
            filled[i] ? (
              <li key={i} className="grid gap-x-4 gap-y-1.5 px-5 py-3 text-[13.5px] sm:grid-cols-[minmax(0,1fr)_15rem] sm:items-center">
                <span className="min-w-0">
                  <span className={cn("block break-words font-medium", !targets[i] && "text-muted-foreground")}>{h || `Column ${i + 1}`}</span>
                  <span className="block truncate text-[12.5px] text-muted-foreground">{samples[i].join(", ")}</span>
                </span>
                <Select
                  aria-label={`What ${h || `column ${i + 1}`} is`}
                  value={targets[i]}
                  disabled={locked}
                  onChange={(e) => setTargets(targets.map((t, n) => (n === i ? (e.target.value as Target) : t)))}
                >
                  <option value="">Leave it out</option>
                  <optgroup label="Prospect">
                    {TARGETS.map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.label}
                      </option>
                    ))}
                  </optgroup>
                  {fields.length > 0 && (
                    <optgroup label="Your own fields">
                      {fields.map((f) => (
                        <option key={f.key} value={`field:${f.key}`}>
                          {f.label}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {canEdit && h && (
                    <optgroup label="Not there yet">
                      <option value={`new:${h.slice(0, 60)}`}>New field: {h.slice(0, 60)}</option>
                    </optgroup>
                  )}
                </Select>
              </li>
            ) : null,
          )}
        </ul>
        {(empty > 0 || dates) && (
          <CardBody className="border-t border-border py-3 text-[12.5px] text-muted-foreground">
            {[empty ? `${count(empty, "column")} with nothing in ${empty === 1 ? "it isn't" : "them aren't"} shown.` : null, dates ? "Dates like 03/04/2026 are read as March 4." : null].filter(Boolean).join(" ")}
          </CardBody>
        )}
      </Card>

      <Card>
        <CardHeader title="Where they go" />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Call list" htmlFor="imp-list">
              <Select id="imp-list" value={list} disabled={locked} onChange={(e) => setList(e.target.value)}>
                <option value="">No list</option>
                <option value={NEW_LIST}>Make a new list</option>
                {lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </Field>
            {list === NEW_LIST && (
              <Field label="Name of the new list" htmlFor="imp-newlist">
                <Input id="imp-newlist" value={newList} disabled={locked} maxLength={80} onChange={(e) => setNewList(e.target.value)} />
              </Field>
            )}
            <Field label="Tag everybody" htmlFor="imp-tags" hint="Several with commas between them.">
              <Input id="imp-tags" value={tags} disabled={locked} maxLength={300} onChange={(e) => setTags(e.target.value)} placeholder="From GoHighLevel" />
            </Field>
          </div>
          {canEdit && (
            <fieldset className="space-y-2 text-[13.5px]" disabled={locked}>
              <legend className="mb-1.5 text-[13px] font-medium">People you already have</legend>
              {([[false, "Leave them as they are"], [true, "Fill in what's missing, and change nothing else"]] as const).map(([v, label]) => (
                <label key={label} className="flex items-center gap-2">
                  <input type="radio" name="imp-fill" checked={fill === v} onChange={() => setFill(v)} className="size-4 accent-primary" /> {label}
                </label>
              ))}
              <p className="text-[12.5px] text-muted-foreground">We go by phone number and email. If the file says do not call, email or text, that always counts.</p>
            </fieldset>
          )}
          {repeats > 0 && (
            <label className="flex items-start gap-2 text-[13.5px]">
              <Checkbox className="mt-0.5" checked={together} disabled={locked} onCheckedChange={(c) => setTogether(c === true)} />
              <span>
                Keep people at the same business together
                <span className="block text-[12.5px] text-muted-foreground">{repeats === 1 ? "1 business name is" : `${repeats.toLocaleString("en-CA")} business names are`} on more than one row. The first person becomes the main contact.</span>
              </span>
            </label>
          )}
          <p className="text-[13px] text-muted-foreground">Importing sends nobody a message and starts no workflow. A list isn&apos;t consent, so automatic emails and texts skip these people until you record it.</p>
        </CardBody>
        {running && counts && (
          <CardBody className="space-y-1.5 border-t border-border">
            <div role="progressbar" aria-label="Import" aria-valuemin={0} aria-valuemax={table.rows.length} aria-valuenow={counts.rows} className="h-1.5 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full origin-left bg-primary transition-transform duration-300 motion-reduce:transition-none" style={{ transform: `scaleX(${counts.rows / table.rows.length})` }} />
            </div>
            <p className="text-[12.5px] tabular-nums text-muted-foreground">
              {counts.rows.toLocaleString("en-CA")} of {count(table.rows.length, "row")}. Keep this page open.
            </p>
          </CardBody>
        )}
        <CardFooter className="flex-wrap">
          {(error || problem) && (
            <p role="alert" className="mr-auto text-[13px] text-danger">
              {error ?? problem}
            </p>
          )}
          <Button onClick={run} loading={running} disabled={!!problem}>
            {importId && !running ? "Continue" : `Import ${count(table.rows.length, "row")}`}
          </Button>
        </CardFooter>
      </Card>
    </>
  );
}
