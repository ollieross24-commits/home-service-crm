import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { leadSources, leads, teamLocations } from "@/server/db/schema";
import { canvassLeaderboard, canvassMap, deletePin, dropPin, leadFromPin, logVisit, pinHistory, saveTerritory, shareLocation, stopSharingLocation } from "@/server/domain/canvassing";
import { addMember, createOrgWithOwner } from "../support/factories";

async function setup() {
  const o = await createOrgWithOwner();
  const rep = await addMember(o.actor, "sales", "Riley Rep");
  const rep2 = await addMember(o.actor, "sales", "Sam Seller");
  const map = await canvassMap(rep.actor);
  const st = (key: string) => map.statuses.find((s) => s.key === key)!.id;
  return { ...o, rep, rep2, st };
}

describe("canvassing", () => {
  it("default statuses; dropping a door records a visit; logging visits updates the door", async () => {
    const o = await setup();
    expect((await canvassMap(o.rep.actor)).statuses.map((s) => s.key)).toEqual(["not_home", "come_back", "not_interested", "interested", "quoted", "sold", "do_not_knock"]);
    const pin = await dropPin.orThrow(o.rep.actor, { lat: 46.2382, lng: -63.1311, statusId: o.st("not_home"), address: "10 Queen St" });
    await logVisit.orThrow(o.rep2.actor, { pinId: pin.id, statusId: o.st("interested"), note: "Wants gutters" });
    const m = await canvassMap(o.actor);
    const p = m.pins.find((x) => x.id === pin.id)!;
    expect(p).toMatchObject({ statusId: o.st("interested"), visitCount: 2, note: "Wants gutters", lastVisitedBy: o.rep2.user.id });
    const h = await pinHistory(o.actor, pin.id);
    expect(h.map((x) => x.status)).toEqual(["Interested", "Not home"]);
    expect((await dropPin(o.rep.actor, { lat: 999, lng: 0, statusId: o.st("sold") })).ok).toBe(false);
  });

  it("creates one lead per door with the Door Knock source, and the leaderboard counts doors, talks, leads and sales", async () => {
    const o = await setup();
    const a = await dropPin.orThrow(o.rep.actor, { lat: 46.24, lng: -63.13, statusId: o.st("interested"), address: "5 King St" });
    await dropPin.orThrow(o.rep.actor, { lat: 46.241, lng: -63.131, statusId: o.st("not_home") });
    const b = await dropPin.orThrow(o.rep2.actor, { lat: 46.242, lng: -63.132, statusId: o.st("sold") });
    const lead = await leadFromPin.orThrow(o.rep.actor, { pinId: a.id, firstName: "Kim", phone: "902 555 0144" });
    expect(lead.existing).toBe(false);
    expect((await leadFromPin.orThrow(o.rep.actor, { pinId: a.id, firstName: "Kim" })).id).toBe(lead.id);
    const [l] = await systemDb().select({ l: leads, src: leadSources.key }).from(leads).leftJoin(leadSources, eq(leadSources.id, leads.sourceId)).where(eq(leads.id, lead.id));
    expect(l).toMatchObject({ src: "door_knock", l: { addressLine1: "5 King St", lat: 46.24 } });
    void b;
    const board = await canvassLeaderboard(o.actor, new Date(Date.now() - 3600_000));
    expect(board.map((r) => [r.name, r.doors, r.contacts, r.leads, r.sales])).toEqual([
      ["Sam Seller", 1, 1, 0, 1],
      ["Riley Rep", 2, 1, 1, 0],
    ]);
  });

  it("reps can't remove other people's doors or draw territories; managers can", async () => {
    const o = await setup();
    const pin = await dropPin.orThrow(o.rep.actor, { lat: 46.2, lng: -63.1, statusId: o.st("not_home") });
    expect((await deletePin(o.rep2.actor, { pinId: pin.id })).ok).toBe(false);
    const poly: [number, number][] = [[46.2, -63.2], [46.3, -63.2], [46.3, -63.1]];
    expect((await saveTerritory(o.rep.actor, { name: "North", polygon: poly })).ok).toBe(false);
    expect((await saveTerritory(o.actor, { name: "North", polygon: poly, assignedTo: o.rep.user.id })).ok).toBe(true);
    expect((await saveTerritory(o.actor, { name: "Bad", polygon: poly.slice(0, 2) })).ok).toBe(false);
    expect((await deletePin(o.actor, { pinId: pin.id })).ok).toBe(true);
  });

  it("locations are shared only while sharing, only recent ones show, and only to people allowed to see them", async () => {
    const o = await setup();
    await shareLocation.orThrow(o.rep.actor, { lat: 46.23, lng: -63.12, accuracy: 10 });
    expect((await canvassMap(o.actor)).team.map((t) => t.name)).toEqual(["Riley Rep"]);
    expect((await canvassMap(o.rep2.actor)).team).toEqual([]); // sales reps can't see the team by default
    await systemDb().update(teamLocations).set({ recordedAt: sql`now() - interval '1 hour'` }).where(eq(teamLocations.userId, o.rep.user.id));
    expect((await canvassMap(o.actor)).team).toEqual([]);
    await shareLocation.orThrow(o.rep.actor, { lat: 46.23, lng: -63.12 });
    await stopSharingLocation.orThrow(o.rep.actor, {});
    expect((await canvassMap(o.actor)).team).toEqual([]);
  });

  it("doors are private to each business", async () => {
    const a = await setup();
    const b = await setup();
    const pin = await dropPin.orThrow(a.rep.actor, { lat: 46.2, lng: -63.1, statusId: a.st("not_home") });
    expect((await canvassMap(b.actor)).pins).toHaveLength(0);
    expect((await logVisit(b.rep.actor, { pinId: pin.id, statusId: b.st("sold") })).ok).toBe(false);
  });
});
