import { describe, expect, it } from "vitest";
import { systemDb } from "@/server/db/client";
import { outboundBookings } from "@/server/db/schema";
import * as o from "@/server/domain/outbound";
import { FIRST_LAYOUT } from "@/lib/outbound-home";
import { loadActor } from "@/server/auth/context";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const rnd = () => String(Math.floor(2000000 + Math.random() * 7999999));

async function setup() {
  const a = await createAgency(`Home ${rnd()}`);
  const add = async (v: Record<string, unknown> = {}) => (await o.addProspect.orThrow(a.actor, { company: "Island HVAC", phone: `902${rnd()}`, ...v } as never)).id;
  const view = async (name: string, city: string) => (await o.saveView.orThrow(a.actor, { name, rules: [{ field: "city", op: "is", value: city }] } as never)).id;
  return { ...a, add, view };
}
const plain = { ...FIRST_LAYOUT };

describe("an Outbound home of your own", () => {
  it("is each person's own, and counts the smart lists they chose", async () => {
    const s = await setup();
    const { actor: ann } = await addMember(s.actor, "sales", "Ann");
    await s.add({ city: "Souris" });
    await s.add({ city: "Souris" });
    await s.add({ city: "Tignish" });
    const [east, west] = [await s.view("East", "Souris"), await s.view("West", "Tignish")];
    expect((await o.outboundHome(s.actor)).mine).toMatchObject({ layout: FIRST_LAYOUT, counted: [], views: [{ name: "East" }, { name: "West" }] });
    await o.saveHome.orThrow(s.actor, { ...plain, hidden: ["team"], lists: [west, east] });
    expect((await o.outboundHome(s.actor)).mine).toMatchObject({ layout: { hidden: ["team"] }, counted: [{ id: west, count: 1 }, { id: east, count: 2 }] });
    expect((await o.outboundHome(ann)).mine).toMatchObject({ layout: FIRST_LAYOUT, counted: [] });
    // Saving again replaces it, and a deleted smart list drops off.
    await o.saveHome.orThrow(s.actor, { ...plain, lists: [west, east] });
    await o.deleteView.orThrow(s.actor, { id: west });
    expect((await o.outboundHome(s.actor)).mine).toMatchObject({ layout: { hidden: [], lists: [east] }, counted: [{ id: east }] });
  });

  it("counts only what somebody may see", async () => {
    const s = await setup();
    const { actor } = await addMember(s.actor, "sales", "Ann");
    for (const ownerId of [s.actor.userId!, actor.userId!]) await o.setOwner.orThrow(s.actor, { id: await s.add({ city: "Souris" }), ownerId });
    const east = await s.view("East", "Souris");
    await o.setOwnProspectsOnly.orThrow(s.actor, { on: true });
    const ann = (await loadActor(actor.userId!, s.organizationId))!;
    await o.saveHome.orThrow(ann, { ...plain, lists: [east] });
    expect((await o.outboundHome(ann)).mine.counted).toMatchObject([{ count: 1 }]);
  });

  it("takes nothing from another business, and nothing it doesn't know", async () => {
    const s = await setup();
    const t = await setup();
    const theirs = await t.view("Theirs", "Souris");
    expect((await o.saveHome.orThrow(s.actor, { ...plain, lists: [theirs] })).lists).toEqual([]);
    await expect(o.saveHome.orThrow(s.actor, { ...plain, order: ["nope"] } as never)).rejects.toThrow();
    await expect(o.saveHome.orThrow(s.actor, { ...plain, lists: Array.from({ length: 9 }, () => crypto.randomUUID()) })).rejects.toThrow(/up to 8/);
    const other = await createOrgWithOwner();
    expect((await o.saveHome(other.actor, plain)).ok).toBe(false);
  });

  it("shows somebody's own to-dos and meetings, also ones they only join", async () => {
    const s = await setup();
    const { actor: ann } = await addMember(s.actor, "sales", "Ann");
    const id = await s.add();
    const todo = (title: string, who: string, dueAt: string | null = null) => o.addProspectTask.orThrow(s.actor, { prospectId: id, title, assigneeId: who, dueAt } as never);
    await todo("Someday", ann.userId!);
    const first = await todo("Send the quote", ann.userId!, new Date(Date.now() + 3600_000).toISOString());
    await todo("Not Ann's", s.actor.userId!);
    const meet = async (title: string, hostId: string, days: number, v: object = {}) => {
      const startsAt = new Date(Date.now() + days * 86400_000);
      return (await systemDb().insert(outboundBookings).values({ organizationId: s.organizationId, prospectId: id, hostId, title, startsAt, endsAt: new Date(startsAt.getTime() + 1800_000), ...v }).returning())[0].id;
    };
    const joint = await meet("Joint", s.actor.userId!, 2);
    await meet("Joint", ann.userId!, 2, { withId: joint });
    await meet("Mine", ann.userId!, 1);
    await meet("Later", ann.userId!, 9);
    await meet("Off", ann.userId!, 3, { status: "canceled" });
    const h = await o.outboundHome(ann);
    expect(h.todos.map((t) => t.title)).toEqual(["Send the quote", "Someday"]);
    expect(h.meetings.map((m) => m.title)).toEqual(["Mine", "Joint"]);
    await o.finishProspectTask.orThrow(ann, { id: first.id, done: true });
    expect((await o.outboundHome(ann)).todos.map((t) => t.title)).toEqual(["Someday"]);
  });
});
