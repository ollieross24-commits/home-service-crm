import { describe, expect, it } from "vitest";
import { asc, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { checklistTemplates, organizations, services } from "@/server/db/schema";
import { setupOrganization } from "@/server/domain/organizations";
import { firstWeekSteps, type SetupFacts } from "@/lib/onboarding";
import { createUser } from "../support/factories";

const none: SetupFacts = { pricedServices: 0, customers: 0, quotesSent: 0, jobs: 0, invoices: 0, cardPayments: false, teammates: 0, doors: 0 };

describe("sign-up answers", () => {
  it("seeds only the services they picked and saves their goal and team size", async () => {
    const u = await createUser("Picky Owner");
    const { organizationId } = await setupOrganization(u.id, { name: "Lights Only", province: "PE", timezone: "America/Halifax", services: ["Christmas Lights", "Gutter Cleaning"], goal: "doors", teamSize: "solo" });
    const db = systemDb();
    const svc = await db.select({ name: services.name }).from(services).where(eq(services.organizationId, organizationId)).orderBy(asc(services.sortOrder));
    expect(svc.map((s) => s.name)).toEqual(["Christmas Lights", "Gutter Cleaning"]);
    // No window cleaning, so no window cleaning checklist either.
    expect(await db.select().from(checklistTemplates).where(eq(checklistTemplates.organizationId, organizationId))).toHaveLength(0);
    const [org] = await db.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, organizationId));
    expect(org.settings.onboarding).toEqual({ goal: "doors", teamSize: "solo" });
  });

  it("orders the first week by goal, skips the invite for a one-person business, and ticks off what's done", () => {
    expect(firstWeekSteps("doors", "small", none).map((s) => s.key)).toEqual(["door", "customer", "quote", "team", "prices"]);
    expect(firstWeekSteps("paid", "solo", none).map((s) => s.key)).toEqual(["prices", "customer", "invoice", "cards"]);
    expect(firstWeekSteps(undefined, undefined, none)).toHaveLength(5);
    const ticked = firstWeekSteps("quotes", "small", { ...none, pricedServices: 1, customers: 2 });
    expect(ticked.filter((s) => s.done).map((s) => s.key)).toEqual(["prices", "customer"]);
  });
});
