import { describe, expect, it } from "vitest";
import { createCustomer } from "@/server/domain/customers";
import { createJob } from "@/server/domain/jobs";
import { listEntityFiles, readFileForActor, uploadFile } from "@/server/domain/files";
import { sniffType } from "@/server/integrations/storage";
import { addMember, businessSlot, createOrgWithOwner } from "../support/factories";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const HTML = new TextEncoder().encode("<html><script>alert(1)</script></html>");

describe("file uploads", () => {
  it("detects real file types from content", () => {
    expect(sniffType(PNG)).toBe("image/png");
    expect(sniffType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffType(HTML)).toBeNull();
  });

  it("stores job photos for assigned staff; blocks other businesses and unassigned techs", async () => {
    const a = await createOrgWithOwner("Alpha");
    const b = await createOrgWithOwner("Bravo");
    const c = await createCustomer(a.actor, { firstName: "Cust" });
    if (!c.ok) throw new Error();
    const tech = await addMember(a.actor, "technician", "Assigned Tech");
    const other = await addMember(a.actor, "technician", "Other Tech");
    const j = await createJob(a.actor, { customerId: c.data.id, items: [{ name: "W", quantity: 1, unitPriceCents: 10000 }], startsAt: businessSlot().toISOString(), assigneeIds: [tech.user.id] });
    if (!j.ok) throw new Error(j.error.message);

    const up = await uploadFile(tech.actor, { name: "before.png", bytes: PNG, kind: "photo_before", entityType: "job", entityId: j.data.id });
    expect(up.contentType).toBe("image/png");
    expect((await listEntityFiles(a.actor, "job", j.data.id)).map((f) => f.kind)).toEqual(["photo_before"]);
    const got = await readFileForActor(a.actor, up.id);
    expect(got?.body.byteLength).toBe(PNG.byteLength);

    await expect(uploadFile(other.actor, { name: "x.png", bytes: PNG, kind: "photo", entityType: "job", entityId: j.data.id })).rejects.toThrow(/not assigned/);
    await expect(uploadFile(a.actor, { name: "evil.html", bytes: HTML, kind: "photo", entityType: "job", entityId: j.data.id })).rejects.toThrow(/Only photos/);
    expect(await readFileForActor(b.actor, up.id)).toBeNull();
  });
});
