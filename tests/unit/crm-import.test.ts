import { describe, expect, it } from "vitest";
import { parseAddress, parseDate, parseMoney, parseTime, pinStatusOf, readCrmExport } from "@/lib/crm-import";

describe("crm import parsing", () => {
  it("reads money, dates and times the ways CRMs write them", () => {
    expect(parseMoney("250")).toBe(25000);
    expect(parseMoney("$1,250.50")).toBe(125050);
    expect(parseMoney("")).toBeNull();
    expect(parseDate("2026-03-04")).toBe("2026-03-04");
    expect(parseDate("2026-03-04T15:00:00.000Z")).toBe("2026-03-04");
    expect(parseDate("3/4/2026")).toBe("2026-03-04");
    expect(parseDate("Mar 4, 2026")).toBe("2026-03-04");
    expect(parseTime("09:30:00")).toBe("09:30");
    expect(parseTime("2:15 PM")).toBe("14:15");
    expect(parseTime("12:05 am")).toBe("00:05");
  });

  it("splits a one-line address into parts", () => {
    expect(parseAddress("12 Main St, Charlottetown, PE C1A 1A1, Canada", 46.2, -63.1)).toEqual({
      line1: "12 Main St",
      city: "Charlottetown",
      province: "PE",
      postalCode: "C1A 1A1",
      country: "CA",
      lat: 46.2,
      lng: -63.1,
    });
    expect(parseAddress("5 Elm Rd, Albany, NY 12207")?.country).toBe("US");
    expect(parseAddress("Somewhere rural")?.line1).toBe("Somewhere rural");
    expect(parseAddress("")).toBeNull();
  });

  it("maps door outcomes to our pin statuses", () => {
    expect(pinStatusOf("no_answer")).toBe("not_home");
    expect(pinStatusOf("check")).toBe("sold");
    expect(pinStatusOf("x")).toBe("not_interested");
    expect(pinStatusOf("revisit")).toBe("come_back");
    expect(pinStatusOf("something new")).toBe("not_home");
  });

  it("reads a RevDek-style export by file name", () => {
    const b = readCrmExport([
      {
        name: "revdek-customers-2026-12-01.csv",
        text: `"id","first_name","last_name","email","phone","address","notes","service_plan","lat","lng","created_at"\n"c1","Ada","Lane","","+19025550100","1 King St, Summerside, PE C1N 1A1, Canada","Gate code 12","Biannual Plan","46.39","-63.79","2026-01-01"\n"c2","Bo","","bo@x.test","","","","None (N/A)","",""\n"c1","Ada","Lane","","","","","","",""`,
      },
      {
        name: "revdek-jobs-2026-12-01.csv",
        text: `"id","customer_id","date","time","address","service_type","price","role_assignments_Rep","role_assignments_Tech","notes","completed"\n"j1","c1","2026-06-01","10:00:00","1 King St","[""Window Cleaning""]","250","Sam","Kim","","true"`,
      },
      { name: "revdek-invoices-2026-12-01.csv", text: `"id","customer_id","invoice_number","date","due_date","amount","status"\n"i1","c1","INV-1","2026-06-01","2026-06-15","250","Paid"` },
      { name: "revdek-expenses-2026-12-01.csv", text: `"id","vendor","amount","date","notes","category_name"\n"e1","Hardware store","42.10","2026-06-02","Squeegees","Supplies"` },
      { name: "revdek-map_pins-2026-12-01.csv", text: `"id","lat","lng","pin_type","pin_name","customer_id","customer_address"\n"p1","46.1","-63.2","no_answer","12 Oak","",""\n"p2","x","y","check","","",""` },
      { name: "revdek-leads-2026-12-01.csv", text: `"notice"\n"No leads to export"` },
      { name: "revdek-crew-2026-12-01.csv", text: `"id","name","role","email","phone"\n"u1","Kim Tran","Tech","kim@x.test",""` },
    ]);
    expect(b.source).toBe("revdek");
    expect(b.customers).toHaveLength(2);
    expect(b.customers[0]).toMatchObject({ ref: "c1", firstName: "Ada", email: null, tags: ["Biannual Plan"], notes: "Gate code 12" });
    expect(b.customers[0].address).toMatchObject({ city: "Summerside", province: "PE", lat: 46.39 });
    expect(b.customers[1].tags).toEqual([]);
    expect(b.jobs[0]).toMatchObject({ ref: "j1", date: "2026-06-01", time: "10:00", services: ["Window Cleaning"], priceCents: 25000, completed: true });
    expect(b.jobs[0].customer.ref).toBe("c1");
    expect(b.jobs[0].notes).toContain("Tech: Kim");
    expect(b.invoices[0]).toMatchObject({ number: "INV-1", amountCents: 25000, paid: true });
    expect(b.expenses[0]).toMatchObject({ vendor: "Hardware store", amountCents: 4210, category: "Supplies" });
    expect(b.pins).toHaveLength(1);
    expect(b.people[0].name).toBe("Kim Tran");
    expect(b.skipped.map((s) => s.reason).sort()).toEqual(["Listed twice", "No map position"]);
    expect(b.files.find((f) => f.name.includes("leads"))?.rows).toBe(0);
  });

  it("reads a generic client list with split address columns", () => {
    const b = readCrmExport([
      { name: "export.csv", text: "Client name,E-mail,Phone number,Street 1,City,Province,Postal code\nJo Bloggs,JO@X.TEST,902 555 0101,9 Pine Ave,Halifax,NS,B3H 1A1" },
    ]);
    expect(b.source).toBe("file");
    expect(b.customers[0]).toMatchObject({ firstName: "Jo", lastName: "Bloggs", email: "jo@x.test" });
    expect(b.customers[0].address).toMatchObject({ line1: "9 Pine Ave", city: "Halifax", province: "NS", postalCode: "B3H 1A1" });
  });
});
