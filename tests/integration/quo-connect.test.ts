import { afterEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { messagingNumbers } from "@/server/db/schema";
import { setupOrganization } from "@/server/domain/organizations";
import { connectQuo, disconnectQuo } from "@/server/integrations/sms/quo-connect";
import { createOrgWithOwner } from "../support/factories";

const KEY = "quo_test_key_0123456789abcdef";

/** Pretends to be Quo: one phone number, and webhooks that can't be created (so no secret comes back). */
function fakeQuo(number: string) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (String(url).endsWith("/phone-numbers")) return new Response(JSON.stringify({ data: [{ id: "PN1", number, name: "Main" }] }), { status: 200 });
      return new Response(JSON.stringify({ message: "no" }), { status: 400 });
    }),
  );
}
const owner = async (org: string, e164: string) => (await systemDb().select().from(messagingNumbers).where(and(eq(messagingNumbers.e164, e164), eq(messagingNumbers.provider, "quo"))))[0]?.organizationId === org;

afterEach(() => vi.unstubAllGlobals());

describe("connecting a Quo key", () => {
  it("a number moves to a second business the same person owns", async () => {
    const a = await createOrgWithOwner("First Co");
    const { organizationId: b } = await setupOrganization(a.owner.id, { name: "Second Co", province: "PE", timezone: "America/Halifax", industries: ["exterior_cleaning"] }, { additional: true });
    const num = "+19025550" + String(Math.floor(100 + Math.random() * 899));
    fakeQuo(num);
    await connectQuo(a.organizationId, a.owner.id, KEY, "https://x.test/hook/a");
    expect(await owner(a.organizationId, num)).toBe(true);
    await connectQuo(b, a.owner.id, KEY, "https://x.test/hook/b");
    expect(await owner(b, num)).toBe(true);
  });

  it("a number in someone else's business is refused, by name; a disconnected one can be taken", async () => {
    const a = await createOrgWithOwner("Their Co");
    const b = await createOrgWithOwner("My Co");
    const num = "+19025551" + String(Math.floor(100 + Math.random() * 899));
    fakeQuo(num);
    await connectQuo(a.organizationId, a.owner.id, KEY, "https://x.test/hook/a");
    await expect(connectQuo(b.organizationId, b.owner.id, KEY, "https://x.test/hook/b")).rejects.toThrow(/Their Co/);
    await disconnectQuo(a.organizationId);
    await connectQuo(b.organizationId, b.owner.id, KEY, "https://x.test/hook/b");
    expect(await owner(b.organizationId, num)).toBe(true);
  });
});
