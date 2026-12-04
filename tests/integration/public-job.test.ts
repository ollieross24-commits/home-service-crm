import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { jobs, organizations } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { createJob } from "@/server/domain/jobs";
import { confirmPublicJob, getPublicJob } from "@/server/domain/jobs/public";
import { myTeamProfile, setTeamPhoto, updateTeamProfile } from "@/server/domain/team/profile";
import { addMember, businessSlot, createOrgWithOwner } from "../support/factories";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("team profiles and the customer's job page", () => {
  it("shows who booked it, who's coming with their bio and photo, the price and the terms; the customer can confirm", async () => {
    const o = await createOrgWithOwner("Profile Washes");
    const tech = await addMember(o.actor, "technician", "Cohen Stewart");
    const sales = await addMember(o.actor, "sales", "Riley Rep");
    const settings = (await systemDb().select({ s: organizations.settings }).from(organizations).where(eq(organizations.id, o.organizationId)))[0].s;
    await systemDb().update(organizations).set({ settings: { ...settings, confirmationTerms: "48 hours notice to reschedule." } }).where(eq(organizations.id, o.organizationId));

    expect((await updateTeamProfile(tech.actor, { title: "Lead tech", bio: "Five summers on ladders.", yearsExperience: 5 })).ok).toBe(true);
    expect((await setTeamPhoto(tech.actor, { dataUrl: PNG })).ok).toBe(true);
    // A tech can't edit someone else's profile; the owner can.
    expect((await updateTeamProfile(tech.actor, { userId: sales.user.id, bio: "x" })).ok).toBe(false);
    expect((await updateTeamProfile(o.actor, { userId: sales.user.id, title: "Sales" })).ok).toBe(true);
    const mine = await myTeamProfile(tech.actor);
    expect(mine?.bio).toBe("Five summers on ladders.");
    expect(mine?.photoUrl).toMatch(/\/api\/team-photo\//);

    const c = await createCustomer(o.actor, { firstName: "Dana", lastName: "Home" });
    if (!c.ok) throw new Error(c.error.message);
    const start = businessSlot();
    const j = await createJob(o.actor, {
      customerId: c.data.id,
      items: [{ name: "Window cleaning", quantity: 1, unitPriceCents: 42000 }],
      startsAt: start.toISOString(),
      endsAt: new Date(start.getTime() + 2 * 3600_000).toISOString(),
      assigneeIds: [tech.user.id],
      salespersonId: sales.user.id,
    } as never);
    if (!j.ok) throw new Error(j.error.message);
    const [row] = await systemDb().select({ token: jobs.confirmationToken }).from(jobs).where(eq(jobs.id, j.data.id));

    const page = await getPublicJob(row.token);
    expect(page?.customer?.firstName).toBe("Dana");
    expect(page?.bookedBy?.name).toBe("Riley Rep");
    expect(page?.crew.map((p) => p.name)).toEqual(["Cohen Stewart"]);
    expect(page?.crew[0].bio).toBe("Five summers on ladders.");
    expect(page?.job.totalCents).toBeGreaterThanOrEqual(42000);
    expect(page?.terms).toBe("48 hours notice to reschedule.");

    expect((await confirmPublicJob(row.token)).ok).toBe(true);
    expect((await getPublicJob(row.token))?.job.confirmedAt).toBeTruthy();
    expect(await getPublicJob("not-a-real-token-at-all")).toBeNull();
  });
});
