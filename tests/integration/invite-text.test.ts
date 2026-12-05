import { afterEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { invitations, memberships, roles } from "@/server/db/schema";
import { saveNumber } from "@/server/domain/inbox";
import { acceptInvitation, inviteMemberAndEmail } from "@/server/domain/team";
import { setSmsProviderForTests, type SmsProvider } from "@/server/integrations/sms";
import { createOrgWithOwner, createUser } from "../support/factories";

const rnd = () => String(Math.floor(1000000 + Math.random() * 8999999));
const sent: { to: string; body: string }[] = [];
const fake: SmsProvider = {
  name: "quo",
  isConfigured: () => true,
  send: async (i) => {
    sent.push({ to: i.to, body: i.body });
    return { providerMessageId: `AC${rnd()}`, status: "queued" };
  },
  parseWebhook: () => {
    throw new Error("unused");
  },
};
afterEach(() => setSmsProviderForTests(null));

describe("inviting a team member by text", () => {
  it("texts the invitation link from the business number and keeps the mobile on their profile", async () => {
    setSmsProviderForTests(fake);
    const o = await createOrgWithOwner("Text Invite Co");
    await saveNumber.orThrow(o.actor, { phone: `902${rnd()}`, providerNumberId: "PNtest", label: "Main" });
    const [tech] = await systemDb().select().from(roles).where(and(eq(roles.organizationId, o.actor.organizationId), eq(roles.key, "technician")));
    const mobile = `902${rnd()}`;
    const email = `tech-${rnd()}@example.test`;

    const res = await inviteMemberAndEmail(o.actor, { email, name: "Tess", phone: `(${mobile.slice(0, 3)}) ${mobile.slice(3, 6)}-${mobile.slice(6)}`, roleId: tech.id });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.textStatus).toBe("queued");
    const text = sent.find((s) => s.to === `+1${mobile}`);
    expect(text?.body).toContain(res.data.inviteUrl);

    const [inv] = await systemDb().select().from(invitations).where(eq(invitations.id, res.data.id));
    expect(inv.phone).toBe(`+1${mobile}`);
    const u = await createUser("Tess", email);
    await acceptInvitation(u.id, email, res.data.inviteUrl.split("/invite/")[1]);
    const [m] = await systemDb().select().from(memberships).where(and(eq(memberships.organizationId, o.actor.organizationId), eq(memberships.userId, u.id)));
    expect(m.phone).toBe(`+1${mobile}`);
  });

  it("rejects a mobile that isn't a real number and invites without one", async () => {
    const o = await createOrgWithOwner("No Text Co");
    const [tech] = await systemDb().select().from(roles).where(and(eq(roles.organizationId, o.actor.organizationId), eq(roles.key, "technician")));
    const bad = await inviteMemberAndEmail(o.actor, { email: `a-${rnd()}@example.test`, phone: "12", roleId: tech.id });
    expect(bad.ok).toBe(false);
    const none = await inviteMemberAndEmail(o.actor, { email: `b-${rnd()}@example.test`, roleId: tech.id });
    expect(none.ok && none.data.textStatus).toBe(null);
  });
});
