import { describe, expect, it } from "vitest";
import { linesOf, nameOf, verbOf, type Told } from "@/lib/change-history";

const told: Told = { tz: "America/Halifax", currency: "CAD", names: new Map([["u1", "Cleo Park"], ["c1", "Jane Smith"]]) };
const lines = (table: string, before: Record<string, unknown>, after: Record<string, unknown>) => linesOf(table, "update", before, after, told);

describe("how a change reads", () => {
  it("shows the old and the new value in plain words", () => {
    expect(lines("invoices", { number: 12, due_date: "2026-12-03", total_cents: 5000, status: "draft" }, { number: 12, due_date: "2026-12-10", total_cents: 6500, status: "partially_paid" })).toEqual([
      { label: "Due", from: "Dec 3, 2026", to: "Dec 10, 2026" },
      { label: "Total", from: "$50.00", to: "$65.00" },
      { label: "Status", from: "Draft", to: "Partially paid" },
    ]);
    expect(lines("leads", { owner_id: null }, { owner_id: "u1" })).toEqual([{ label: "Owner", from: null, to: "Cleo Park" }]);
    expect(lines("leads", { owner_id: "gone" }, { owner_id: null })).toEqual([{ label: "Owner", from: "somebody who left", to: null }]);
    expect(lines("estimates", { accepted_at: null }, { accepted_at: "2026-12-04T02:30:00Z" })).toEqual([{ label: "Accepted", from: null, to: "Dec 3, 2026, 10:30 PM" }]);
  });

  it("only names what it may not show", () => {
    expect(lines("customers", { notes: "a secret", surprise: "x" }, { notes: "b", surprise: "y" })).toEqual([{ label: "Notes" }, { label: "Surprise" }]);
    expect(lines("integrations", { config: { hidden: true } }, { config: { hidden: true } })).toEqual([{ label: "Connection settings" }]);
    expect(lines("customers", { name: { long: 9000, print: "a" } }, { name: { long: 9001, print: "b" } })).toEqual([{ label: "Name" }]);
    // The new employee's rate shows that it changed, never the number: a rate can be cents or a percentage.
    expect(lines("pay_rates", { amount: 2500 }, { amount: 2600 })).toEqual([{ label: "Amount" }]);
  });

  it("says which switches of the settings moved, without what they hold", () => {
    expect(lines("organizations", { settings: { chargeTax: true, vendingFeedToken: "abc" } }, { settings: { chargeTax: false, agreementsVersion: 2, invoiceDueDays: 14 } })).toEqual([{ label: "Adding tax" }, { label: "Card reader link" }, { label: "Invoice due days" }]);
  });

  it("says what a role can do now and what it can't anymore", () => {
    expect(lines("roles", { permissions: ["leads.view", "payroll.view"] }, { permissions: ["leads.view", "leads.export"] })).toEqual([{ label: "Permissions", note: "added Export leads; removed View payroll" }]);
    expect(lines("customers", { tags: ["vip"] }, { tags: ["vip", "north"] })).toEqual([{ label: "Tags", note: "added north" }]);
  });

  it("doesn't say the name twice", () => {
    expect(lines("customers", { first_name: "Jane", last_name: "S", display_name: "Jane S" }, { first_name: "Jo", last_name: "S", display_name: "Jo S" })).toEqual([{ label: "Name", from: "Jane S", to: "Jo S" }]);
  });

  it("calls deleting and archiving what they are", () => {
    expect(verbOf("update", { deleted_at: null }, { deleted_at: "2026-01-01" })).toBe("deleted");
    expect(verbOf("update", { archived_at: "2026-01-01" }, { archived_at: null })).toBe("restored");
    expect(verbOf("update", { archived: false }, { archived: true })).toBe("archived");
    expect(verbOf("update", { status: "active", deactivated_at: null }, { status: "deactivated", deactivated_at: "2026-01-01" })).toBe("removed");
    expect(verbOf("update", { merged_into_id: null, deleted_at: null }, { merged_into_id: "x", deleted_at: "2026-01-01" })).toBe("merged");
    expect(verbOf("update", { name: "a" }, { name: "b" })).toBe("changed");
  });

  it("finds a name for anything", () => {
    expect(nameOf("customers", { display_name: "Jane Smith", email: "j@x.test" }, told)).toBe("Jane Smith");
    expect(nameOf("payments", { amount_cents: 25000, currency: "USD", customer_id: "c1" }, told)).toMatch(/250\.00, Jane Smith$/);
    expect(nameOf("memberships", { user_id: "u1" }, told)).toBe("Cleo Park");
    expect(nameOf("notes", { body: "Gate code 1234" }, told)).toBe("");
    expect(nameOf("constructor", {}, told)).toBe("");
  });
});
