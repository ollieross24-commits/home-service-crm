import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { estimates } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { createEstimate, publicEstimateId } from "@/server/domain/estimates";
import { uploadFile } from "@/server/domain/files";
import { attachMockup, createMockup, getMockup, listMockups, publicMockupImage, publicMockupsFor, saveMockup, setMockupPhoto } from "@/server/domain/lighting/mockups";
import { DEFAULT_DESIGN } from "@/lib/mockup";
import { createOrgWithOwner } from "../support/factories";

const png = new Uint8Array(readFileSync("tests/e2e/receipt.png"));
const design = { ...DEFAULT_DESIGN, strands: [{ id: "a", points: [[0.1, 0.3], [0.9, 0.3]] as [number, number][], style: "c9" as const, palette: "multi" as const, pattern: "solid" as const, size: 1 }] };

describe("lights photo mockups", () => {
  it("saves a drawn mockup and shows it on the customer's online quote only", async () => {
    const o = await createOrgWithOwner("Glow Mock", ["holiday_lighting"]);
    const c = await createCustomer.orThrow(o.actor, { firstName: "Holly" } as never);
    const { id } = await createMockup.orThrow(o.actor, { customerId: c.id, label: "12 Holly Lane" });
    const photo = await uploadFile(o.actor, { name: "house.png", bytes: png, kind: "photo", entityType: "light_mockup", entityId: id });
    await setMockupPhoto.orThrow(o.actor, { id, fileId: photo.id });

    // the rendered picture must be one uploaded for this mockup
    const stray = await uploadFile(o.actor, { name: "x.png", bytes: png, kind: "photo", entityType: null, entityId: null });
    expect((await saveMockup(o.actor, { id, design, imageFileId: stray.id })).ok).toBe(false);
    const image = await uploadFile(o.actor, { name: "lights.png", bytes: png, kind: "photo", entityType: "light_mockup", entityId: id });
    await saveMockup.orThrow(o.actor, { id, design, imageFileId: image.id });

    const est = await createEstimate.orThrow(o.actor, { customerId: c.id, title: "Lights", items: [{ name: "Christmas Lights", quantity: 1, unitPriceCents: 50000 }] } as never);
    const m = await getMockup(o.actor, id);
    expect(m.quotes.map((q) => q.id)).toEqual([est.id]);
    expect(m.mockup.design.strands).toHaveLength(1);

    await attachMockup.orThrow(o.actor, { id, estimateId: est.id });
    const [row] = await systemDb().select({ token: estimates.publicToken }).from(estimates).where(eq(estimates.id, est.id));
    const estimateId = await publicEstimateId(row.token!);
    expect(estimateId).toBe(est.id);
    expect((await publicMockupsFor(est.id)).map((x) => x.label)).toEqual(["12 Holly Lane"]);
    expect((await publicMockupImage(est.id, id))?.contentType).toBe("image/png");

    // another business can't reach it, nor can another quote's link
    const other = await createOrgWithOwner("Other Glow", ["holiday_lighting"]);
    expect(await listMockups(other.actor)).toEqual([]);
    expect((await attachMockup(other.actor, { id, estimateId: null })).ok).toBe(false);
    const oc = await createCustomer.orThrow(other.actor, { firstName: "Ned" } as never);
    const otherEst = await createEstimate.orThrow(other.actor, { customerId: oc.id, items: [{ name: "X", quantity: 1, unitPriceCents: 100 }] } as never);
    expect(await publicMockupImage(otherEst.id, id)).toBeNull();

    await attachMockup.orThrow(o.actor, { id, estimateId: null });
    expect(await publicMockupsFor(est.id)).toEqual([]);
  });
});
