import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { leadSources, leads, teamLocations } from "@/server/db/schema";
import { canvassLeaderboard, canvassMap, deletePin, dropPin, leadFromPin, logVisit, pinHistory, saveTerritory, shareLocation, stopSharingLocation } from "@/server/domain/canvassing";
import { addMember, createOrgWithOwner } from "../support/factories";
import { afterEach } from "vitest";
import { canvassPins } from "@/server/db/schema";
import { createLead, importLeadsCsv, updateLead } from "@/server/domain/leads";
import { pinLead } from "@/server/domain/canvassing/lead-pins";
import { fakeGeocoder, setGeocoderForTests } from "@/server/integrations/geocoding";
import { processEvents } from "@/server/events/processor";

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
    expect((await canvassMap(o.rep.actor)).statuses.map((s) => s.key)).toEqual(["not_home", "come_back", "not_interested", "interested", "quoted", "sold", "do_not_knock", "lead"]);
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

  describe("new leads go on the map", () => {
    afterEach(() => setGeocoderForTests(null));

    it("looks up a typed address, pins it once, and saves the point on the lead", async () => {
      setGeocoderForTests(fakeGeocoder);
      const o = await setup();
      const lead = await createLead.orThrow(o.actor, { firstName: "Ana", phone: "902 555 0101", addressLine1: "77 Water St", city: "Charlottetown", province: "PE" } as never);
      await processEvents();
      const pins = await systemDb().select().from(canvassPins).where(eq(canvassPins.leadId, lead.id));
      expect(pins).toHaveLength(1);
      expect(pins[0]).toMatchObject({ address: "77 Water St, Charlottetown", lat: 46.2382, lng: -63.1311, statusId: o.st("lead") });
      const [l] = await systemDb().select().from(leads).where(eq(leads.id, lead.id));
      expect(l).toMatchObject({ lat: 46.2382, lng: -63.1311 });
      // Running again (a retry) adds nothing.
      expect(await pinLead(o.actor.organizationId, lead.id)).toBe("skipped");
      expect(await systemDb().select().from(canvassPins).where(eq(canvassPins.leadId, lead.id))).toHaveLength(1);
      // Reps never see "New lead" as something to pick at a door, but the map shows it.
      expect((await canvassMap(o.rep.actor)).pins.some((p) => p.leadId === lead.id)).toBe(true);
    });

    it("a lead that arrives before anyone opens the map still leaves reps every door status", async () => {
      const o = await createOrgWithOwner();
      const lead = await createLead.orThrow(o.actor, { firstName: "Eve", phone: "902 555 0104", addressLine1: "1 Sea St", lat: 46.2, lng: -63.1 } as never);
      expect(await pinLead(o.actor.organizationId, lead.id)).toBe("pinned");
      const keys = (await canvassMap(o.actor)).statuses.map((s) => s.key);
      expect(keys).toEqual(["not_home", "come_back", "not_interested", "interested", "quoted", "sold", "do_not_knock", "lead"]);
    });

    it("uses the lead's own point without a lookup, and skips leads with no address", async () => {
      setGeocoderForTests({ search: async () => { throw new Error("should not look up"); }, reverse: async () => null } as never);
      const o = await setup();
      const withPoint = await createLead.orThrow(o.actor, { firstName: "Bo", phone: "902 555 0102", addressLine1: "3 Elm St", lat: 46.3, lng: -63.2 } as never);
      const noAddress = await createLead.orThrow(o.actor, { firstName: "Cy", phone: "902 555 0103" } as never);
      expect(await pinLead(o.actor.organizationId, withPoint.id)).toBe("pinned");
      expect(await pinLead(o.actor.organizationId, noAddress.id)).toBe("skipped");
      const [p] = await systemDb().select().from(canvassPins).where(eq(canvassPins.leadId, withPoint.id));
      expect(p).toMatchObject({ lat: 46.3, lng: -63.2, address: "3 Elm St" });
    });

    it("a lead made from a door keeps that door's pin instead of getting a second one", async () => {
      const o = await setup();
      const door = await dropPin.orThrow(o.rep.actor, { lat: 46.25, lng: -63.14, statusId: o.st("interested"), address: "9 Pine St" });
      const lead = await leadFromPin.orThrow(o.rep.actor, { pinId: door.id, firstName: "Dee" });
      await processEvents();
      const pins = await systemDb().select().from(canvassPins).where(sql`${canvassPins.organizationId} = ${o.actor.organizationId}`);
      expect(pins).toHaveLength(1);
      expect(pins[0]).toMatchObject({ id: door.id, leadId: lead.id, statusId: o.st("interested") });
    });
  });

  describe("lead pins always match the lead's address", () => {
    afterEach(() => setGeocoderForTests(null));
    // Each street gets its own spot so a move shows up.
    const streets: Record<string, { lat: number; lng: number }> = { "5 Oak St": { lat: 46.21, lng: -63.11 }, "9 Elm St": { lat: 46.27, lng: -63.17 } };
    const geo = {
      name: "streets",
      search: async (q: string) => {
        const line1 = q.split(",")[0].trim();
        const at = streets[line1];
        return at ? [{ label: line1, line1, city: "Charlottetown", province: "PE", postalCode: null, country: "CA", ...at }] : [];
      },
      reverse: async () => null,
    };
    const pinOf = async (leadId: string) => (await systemDb().select().from(canvassPins).where(eq(canvassPins.leadId, leadId)))[0];
    const base = { firstName: "Flo", phone: "902 555 0110", city: "Charlottetown", province: "PE" };

    it("editing the address moves the pin; clearing it removes a New lead pin", async () => {
      setGeocoderForTests(geo as never);
      const o = await setup();
      const lead = await createLead.orThrow(o.actor, { ...base, addressLine1: "5 Oak St" } as never);
      await processEvents();
      expect(await pinOf(lead.id)).toMatchObject({ lat: 46.21, lng: -63.11, address: "5 Oak St, Charlottetown" });

      await updateLead.orThrow(o.actor, { id: lead.id, ...base, addressLine1: "9 Elm St" } as never);
      await processEvents();
      expect(await pinOf(lead.id)).toMatchObject({ lat: 46.27, lng: -63.17, address: "9 Elm St, Charlottetown" });
      const [l] = await systemDb().select().from(leads).where(eq(leads.id, lead.id));
      expect(l).toMatchObject({ lat: 46.27, lng: -63.17 });

      // Saving other fields leaves the pin alone.
      await updateLead.orThrow(o.actor, { id: lead.id, ...base, firstName: "Florence", addressLine1: "9 Elm St" } as never);
      await processEvents();
      expect(await pinOf(lead.id)).toMatchObject({ lat: 46.27, lng: -63.17 });

      await updateLead.orThrow(o.actor, { id: lead.id, ...base, addressLine1: "" } as never);
      await processEvents();
      expect(await pinOf(lead.id)).toBeUndefined();
    });

    it("a point picked on the map wins over the lookup", async () => {
      setGeocoderForTests(geo as never);
      const o = await setup();
      const lead = await createLead.orThrow(o.actor, { ...base, addressLine1: "5 Oak St" } as never);
      await processEvents();
      await updateLead.orThrow(o.actor, { id: lead.id, ...base, addressLine1: "5 Oak St", lat: 46.215, lng: -63.115 } as never);
      await processEvents();
      expect(await pinOf(lead.id)).toMatchObject({ lat: 46.215, lng: -63.115 });
    });

    it("leads imported from a spreadsheet are pinned, without the new-lead auto-reply event", async () => {
      setGeocoderForTests(geo as never);
      const o = await setup();
      const csv = "First name,Phone,Address,City\nGus,902 555 0120,5 Oak St,Charlottetown\nHal,902 555 0121,,\n";
      const res = await importLeadsCsv.orThrow(o.actor, { csv });
      expect(res.created).toBe(2);
      await processEvents();
      const pins = await systemDb().select().from(canvassPins).where(eq(canvassPins.organizationId, o.actor.organizationId));
      expect(pins.map((p) => p.address)).toEqual(["5 Oak St, Charlottetown"]);
      const created = await systemDb().execute(sql`select count(*)::int as n from domain_events where organization_id = ${o.actor.organizationId} and type = 'lead.created'`);
      expect([...created][0]).toMatchObject({ n: 0 });
    });
  });
});
