import { describe, expect, it } from "vitest";
import { guessDelimiter, parseCsv } from "@/lib/csv";
import { batches, guessTargets, importProblems, importSummary, readField, readImportRow, readPhone, repeatedCompanies, targetProblem, type ImportField } from "@/lib/prospect-import";

const FIELDS: ImportField[] = [
  { key: "trucks", label: "Trucks", type: "number", options: [] },
  { key: "renewal", label: "Renewal date", type: "date", options: [] },
  { key: "plan", label: "Plan", type: "select", options: ["Basic", "Pro"] },
  { key: "vip", label: "VIP", type: "checkbox", options: [] },
];

describe("a contact list", () => {
  it("guesses what the columns are, once each", () => {
    // What GoHighLevel exports.
    expect(guessTargets(["Contact Id", "First Name", "Last Name", "Business Name", "Phone", "Email", "Created", "Last Activity", "Tags"], [])).toEqual(["", "firstName", "lastName", "company", "phone", "email", "", "", "tags"]);
    expect(guessTargets(["Name", "Phone Number", "Mobile", "TRUCKS", "Province"], FIELDS)).toEqual(["company", "phone", "", "field:trucks", "region"]);
    expect(guessTargets(["Name", "Company Name"], [])).toEqual(["contactName", "company"]);
    expect(guessTargets(["Name", "First Name", "Company", ""], [])).toEqual(["", "firstName", "company", ""]);
    expect(guessTargets(["Notes", "Comments"], [])).toEqual(["notes", "notes"]);
  });

  it("says what's wrong with a choice of columns", () => {
    expect(targetProblem(["phone", "email"])).toMatch(/business name, or the person/);
    expect(targetProblem(["company", "phone", "phone"])).toBe("Two columns go to Phone. Leave one of them out.");
    expect(targetProblem(["company", "", "", "notes", "notes"])).toBeNull();
    expect(targetProblem(["lastName"])).toBeNull();
  });

  it("reads numbers as they're written, and never half of one", () => {
    expect(readPhone("(902) 555-0142")).toBe("9025550142");
    expect(readPhone("+1 902.555.0142")).toBe("9025550142");
    expect(readPhone("902-555-0142 ext. 31")).toBe("9025550142");
    expect(readPhone("902-555-0142 x31")).toBe("9025550142");
    expect(readPhone("555-0142 / 902-555-0143")).toBe("9025550143");
    for (const s of ["+44 20 7946 0958", "555-0142", "call the office", "", "9.02556E+09"]) expect(readPhone(s)).toBeNull();
  });

  it("reads values of their own fields, or leaves them out", () => {
    const f = (k: string, s: string) => readField(FIELDS.find((x) => x.key === k)!, s);
    expect([f("trucks", "$1,200"), f("trucks", "a few"), f("trucks", "0")]).toEqual([1200, undefined, 0]);
    expect([f("renewal", "03/04/2026"), f("renewal", "13/02/2026"), f("renewal", "2026-02-30"), f("renewal", "Jan 5, 2026"), f("renewal", "soon")]).toEqual(["2026-03-04", "2026-02-13", undefined, "2026-01-05", undefined]);
    expect([f("plan", "pro"), f("plan", "Gold")]).toEqual(["Pro", undefined]);
    expect([f("vip", "Yes"), f("vip", "no"), f("vip", "maybe")]).toEqual([true, false, undefined]);
  });

  it("reads a row, and says what it couldn't use", () => {
    const t = guessTargets(["First Name", "Last Name", "Company", "Phone", "Email", "Tags", "DNC", "Trucks", "Notes", "Comment"], FIELDS);
    const r = readImportRow(t, [" Hana ", "Lee", "Harbour Roofing", "12", "Hana <HANA@x.test>, other@x.test", "hot;  big   job, hot", "TRUE", "many", "One", "Two"], FIELDS);
    expect(r).toMatchObject({ contactName: "Hana Lee", company: "Harbour Roofing", phone: null, email: "hana@x.test", tags: ["hot", "big job"], dnc: true, noEmail: false, custom: {}, notes: "One\nTwo" });
    expect(r.bad.sort()).toEqual(["field", "phone"]);
    // Short rows, long cells and things that aren't there.
    expect(readImportRow(t, ["Al"], FIELDS)).toMatchObject({ contactName: "Al", company: null, bad: [] });
    expect(readImportRow(["company"], ["x".repeat(900)], []).company).toHaveLength(160);
    expect(readImportRow(["field:gone", "company"], ["1", "A"], FIELDS).bad).toEqual(["field"]);
  });

  it("reads tabs, semicolons and commas", () => {
    expect(guessDelimiter("Company\tPhone\nA, B\t1")).toBe("\t");
    expect(guessDelimiter('Company;"A, B, C";Phone\n')).toBe(";");
    expect(guessDelimiter("\uFEFFCompany,Phone")).toBe(",");
    expect(parseCsv("a\tb\n\"x\ty\"\tz", "\t")).toEqual([["a", "b"], ["x\ty", "z"]]);
  });

  it("splits a long list into requests that fit", () => {
    const rows = Array.from({ length: 1201 }, (_, i) => [String(i)]);
    expect(batches(rows).map((b) => b.length)).toEqual([500, 500, 201]);
    const long = Array.from({ length: 5 }, () => ["x".repeat(90_000)]);
    expect(batches(long).map((b) => b.length)).toEqual([2, 2, 1]);
    expect(batches([["x".repeat(900_000)]])).toHaveLength(1);
    expect(batches(long).flat()).toEqual(long);
  });

  it("counts repeated names and sums it up", () => {
    expect(repeatedCompanies(["company", "phone"], [["A", "1"], ["a ", "2"], ["B", "3"], ["", "4"], ["", "5"]])).toBe(1);
    const c = { rows: 9, added: 1, people: 2, filled: 0, already: 1, unnamed: 1, stops: 0, phone: 1, email: 0, field: 0 };
    expect(importSummary(c)).toEqual(["1 prospect added", "2 more people added to them", "1 already on file, left alone", "1 row had no name and was skipped"]);
    expect(importSummary({ ...c, added: 0 })[0]).toBe("No new prospects");
    expect(importProblems(c)).toEqual(["1 phone number wasn't a 10-digit one"]);
  });
});
