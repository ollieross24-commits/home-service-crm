import { describe, expect, it } from "vitest";
import { asc, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { checklistTemplates, organizations, services } from "@/server/db/schema";
import { setupOrganization } from "@/server/domain/organizations";
import { firstWeekSteps, type SetupFacts } from "@/lib/onboarding";
import { allowsIndustry, homeFor } from "@/lib/industries";
import { serviceCategories } from "@/server/db/schema";
import { updateIndustries } from "@/server/domain/organizations";
import { actorFor } from "../support/factories";
import { createUser } from "../support/factories";

const none: SetupFacts = { pricedServices: 0, customers: 0, quotesSent: 0, jobs: 0, invoices: 0, cardPayments: false, teammates: 0, doors: 0 };

describe("sign-up answers", () => {
  it("seeds only the services they picked and saves their goal and team size", async () => {
    const u = await createUser("Picky Owner");
    const { organizationId } = await setupOrganization(u.id, { name: "Lights Only", province: "PE", timezone: "America/Halifax", services: ["Christmas Lights", "Gutter Cleaning"], goal: "doors", teamSize: "solo" });
    const db = systemDb();
    const svc = await db.select({ name: services.name }).from(services).where(eq(services.organizationId, organizationId)).orderBy(asc(services.sortOrder));
    expect(svc.map((s) => s.name)).toEqual(["Christmas Lights", "Gutter Cleaning"]);
    // No window cleaning, so no window cleaning checklist; picking Christmas lights brings the light install checklist.
    const lists = await db.select({ name: checklistTemplates.name }).from(checklistTemplates).where(eq(checklistTemplates.organizationId, organizationId));
    expect(lists.map((l) => l.name)).toEqual(["Light install"]);
    const [org] = await db.select({ settings: organizations.settings, industries: organizations.industries }).from(organizations).where(eq(organizations.id, organizationId));
    // Picking a lighting service means the business runs the lighting trade.
    expect(org.industries).toEqual(["exterior_cleaning", "holiday_lighting"]);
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

describe("trades under one business", () => {
  it("seeds each picked trade's price book, saves trade answers and leads the first week with trade steps", async () => {
    const u = await createUser("Multi Trade");
    const { organizationId } = await setupOrganization(u.id, {
      name: "Glow & Go",
      province: "PE",
      timezone: "America/Halifax",
      industries: ["holiday_lighting", "bin_cleaning"],
      trades: { lightingMode: "both", binArea: "Charlottetown" },
    });
    const db = systemDb();
    const cats = await db.select({ name: serviceCategories.name }).from(serviceCategories).where(eq(serviceCategories.organizationId, organizationId)).orderBy(asc(serviceCategories.sortOrder));
    expect(cats.map((c) => c.name)).toEqual(["Holiday lighting", "Bin cleaning"]);
    const svc = await db.select({ name: services.name, unit: services.unit }).from(services).where(eq(services.organizationId, organizationId)).orderBy(asc(services.sortOrder));
    expect(svc.map((s) => s.name)).toEqual(["Christmas Lights", "Christmas Light Takedown", "Bin Cleaning", "Extra Bin"]);
    expect(svc[0].unit).toBe("linear_ft");
    const [org] = await db.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, organizationId));
    expect(org.settings.trades).toEqual({ lightingMode: "both", binArea: "Charlottetown" });
    const steps = firstWeekSteps("quotes", "small", none, ["holiday_lighting", "bin_cleaning"]).map((s) => s.key);
    expect(steps).toEqual(["lighting_prices", "measure", "pickup", "prices", "customer"]);
  });

  it("switching a trade on seeds it once; switching off hides it and keeps its services", async () => {
    const u = await createUser("Switcher");
    const { organizationId } = await setupOrganization(u.id, { name: "Switch Co", province: "PE", timezone: "America/Halifax", industries: ["exterior_cleaning"] });
    const owner = await actorFor(u.id, organizationId);
    const names = async () => (await systemDb().select({ name: services.name }).from(services).where(eq(services.organizationId, organizationId))).map((s) => s.name);
    expect(await names()).not.toContain("Full Detail");
    await updateIndustries.orThrow(owner, { industries: ["exterior_cleaning", "car_detailing"] });
    await updateIndustries.orThrow(owner, { industries: ["exterior_cleaning"] });
    await updateIndustries.orThrow(owner, { industries: ["exterior_cleaning", "car_detailing"] });
    expect((await names()).filter((n) => n === "Full Detail")).toHaveLength(1);
    expect((await names()).filter((n) => n === "Window Cleaning")).toHaveLength(1);
  });

  it("menus follow the trades: shared service pages for any service trade, trade pages only for that trade", () => {
    expect(allowsIndustry("service", ["bin_cleaning"])).toBe(true);
    expect(allowsIndustry("service", ["vending"])).toBe(false);
    expect(allowsIndustry("service", [])).toBe(true);
    expect(allowsIndustry("holiday_lighting", ["exterior_cleaning"])).toBe(false);
    expect(allowsIndustry("holiday_lighting", ["exterior_cleaning", "holiday_lighting"])).toBe(true);
    expect(homeFor(["vending"])).toBe("/vending");
    expect(homeFor(["vending", "car_detailing"])).toBe("/dashboard");
  });
});
