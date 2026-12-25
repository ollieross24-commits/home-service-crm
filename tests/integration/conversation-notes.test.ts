import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { conversationNotes, conversations, jobs, messages, notes, notifications, organizations, outboundMessages, roles } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { addConversationNote, createGroup, deleteConversationNote, getConversation, listChannels, listConversations, openDirect, postChat } from "@/server/domain/inbox";
import { addNote as addAnyNote } from "@/server/domain/notes";
import * as o from "@/server/domain/outbound";
import { saveWebChat, startChat, visitorReads } from "@/server/domain/webchat";
import { DEFAULT_WEB_CHAT } from "@/lib/web-chat";
import type { Actor } from "@/server/domain/_core/actor";
import { createAgency } from "../support/agency";
import { actorFor, addMember, createOrgWithOwner } from "../support/factories";

const alerts = async (a: Actor, type = "note.mention") => (await systemDb().select().from(notifications).where(and(eq(notifications.organizationId, a.organizationId), eq(notifications.userId, a.userId!), eq(notifications.type, type)))).map((n) => ({ title: n.title, body: n.body, link: n.link }));
const talk = async (org: string, v: object = {}) => (await systemDb().insert(conversations).values({ organizationId: org, contactPhone: `+1902${Math.floor(2_000_000 + Math.random() * 7_999_999)}`, contactName: "Jane Texter", ...v }).returning())[0];

describe("notes in a conversation", () => {
  it("are kept apart from the messages and alert who they mention", async () => {
    const s = await createOrgWithOwner("Notes");
    const { actor: tess } = await addMember(s.actor, "technician", "Tess Reid");
    const c = await talk(s.organizationId, { unreadCount: 1 });
    const r = await addConversationNote.orThrow(s.actor, { conversationId: c.id, body: "  @Tess Reid she wants the late slot  " });
    expect(r.missed).toEqual([]);
    expect(await alerts(tess)).toEqual([{ title: expect.stringMatching(/mentioned you in a note about Jane Texter$/), body: "@Tess Reid she wants the late slot", link: `/inbox/${c.id}` }]);
    const seen = await getConversation(tess, c.id);
    expect(seen.notes.map(({ n }) => n.body)).toEqual(["@Tess Reid she wants the late slot"]);
    expect(seen.messages).toEqual([]);
    expect(await systemDb().select().from(messages).where(eq(messages.conversationId, c.id))).toEqual([]);
    // It doesn't count as an answer or as something new from them.
    const [row] = (await listConversations(s.actor)).filter((x) => x.c.id === c.id);
    expect(row.c).toMatchObject({ unreadCount: 1, lastMessagePreview: null, lastMessageAt: null });
    // Mentioning yourself says nothing.
    await addConversationNote.orThrow(tess, { conversationId: c.id, body: "@Tess does it" });
    expect(await alerts(tess)).toHaveLength(1);
  });

  it("stay inside the business, and only the writer or a manager deletes one", async () => {
    const [s, other] = [await createOrgWithOwner("Notes A"), await createOrgWithOwner("Notes B")];
    const [{ actor: tess }, { actor: tom }] = [await addMember(s.actor, "technician", "Tess"), await addMember(s.actor, "technician", "Tom")];
    const c = await talk(s.organizationId);
    await expect(addConversationNote.orThrow(other.actor, { conversationId: c.id, body: "Hi" })).rejects.toThrow(/not found/i);
    await expect(addConversationNote.orThrow({ ...tess, permissions: ["inbox.view"] }, { conversationId: c.id, body: "Hi" })).rejects.toThrow();
    await expect(addConversationNote.orThrow(tess, { conversationId: c.id, body: "   " })).rejects.toThrow();
    const { id } = await addConversationNote.orThrow(tess, { conversationId: c.id, body: "Mine" });
    const second = await addConversationNote.orThrow(tess, { conversationId: c.id, body: "Mine too" });
    await expect(deleteConversationNote.orThrow(other.actor, { id })).rejects.toThrow(/not found/i);
    await expect(deleteConversationNote.orThrow(tom, { id })).rejects.toThrow();
    await deleteConversationNote.orThrow(tess, { id });
    await deleteConversationNote.orThrow(s.actor, { id: second.id });
    expect(await systemDb().select().from(conversationNotes).where(eq(conversationNotes.conversationId, c.id))).toEqual([]);
  });

  it("never reach a visitor on the website", async () => {
    const s = await createOrgWithOwner("Notes Web");
    await saveWebChat.orThrow(s.actor, { ...DEFAULT_WEB_CHAT, enabled: true });
    const [{ slug }] = await systemDb().select().from(organizations).where(eq(organizations.id, s.organizationId));
    const { key } = await startChat(slug, { name: "Gail Guest", contact: "gail@guest.test", body: "Do you clean gutters?" }, "10.1.2.3");
    const [c] = await systemDb().select().from(conversations).where(eq(conversations.organizationId, s.organizationId));
    await addConversationNote.orThrow(s.actor, { conversationId: c.id, body: "SECRET haggles a lot" });
    expect((await visitorReads(key, true))!.map((l) => l.body)).toEqual(["Do you clean gutters?"]);
  });

  it("follow who sees which prospects, and show in the prospect's history", async () => {
    const s = await createAgency("Notes Agency");
    const [{ actor: ben }, { actor: amy }] = [await addMember(s.actor, "sales", "Ben Bell"), await addMember(s.actor, "sales", "Amy Ames")];
    const { id: prospectId } = await o.addProspect.orThrow(s.actor, { company: "Harbour Roofing", ownerId: amy.userId } as never);
    await systemDb().execute(`update outbound_prospects set owner_id = '${amy.userId}' where id = '${prospectId}'`);
    const c = await talk(s.organizationId, { prospectId });
    await o.setOwnProspectsOnly.orThrow(s.actor, { on: true });
    const [b, a] = [await actorFor(ben.userId!, s.organizationId), await actorFor(amy.userId!, s.organizationId)];
    const { id, missed } = await addConversationNote.orThrow(s.actor, { conversationId: c.id, body: "@Ben Bell and @Amy Ames: price is 900" });
    expect(missed).toEqual(["Ben Bell"]);
    expect([await alerts(b), (await alerts(a)).length]).toEqual([[], 1]);
    await expect(getConversation(b, c.id)).rejects.toThrow(/not found/i);
    await expect(addConversationNote.orThrow(b, { conversationId: c.id, body: "Hi" })).rejects.toThrow(/not found/i);
    await expect(deleteConversationNote.orThrow({ ...b, permissions: ["*"] }, { id })).rejects.toThrow(/not found/i);
    expect((await o.prospectDetail(a, prospectId)).timeline).toContainEqual(expect.objectContaining({ id, type: "note", title: "Note in the inbox", conversationId: c.id }));
    expect(await systemDb().select().from(outboundMessages).where(eq(outboundMessages.prospectId, prospectId))).toEqual([]);

    // The same for a note on the prospect's own page.
    expect((await o.addNote.orThrow(s.actor, { prospectId, body: "@Ben Bell @Amy Ames done" })).missed).toEqual(["Ben Bell"]);
    expect([(await alerts(b)).length, (await alerts(a)).at(-1)]).toEqual([0, { title: expect.stringContaining("Harbour Roofing"), body: "@Ben Bell @Amy Ames done", link: `/outbound/prospects/${prospectId}` }]);
  });
});

describe("mentions in other notes", () => {
  it("only alert somebody who can open the page", async () => {
    const [s, other] = [await createOrgWithOwner("Mentions"), await createOrgWithOwner("Mentions B")];
    const [{ actor: tess }, { actor: tom }] = [await addMember(s.actor, "technician", "Tess"), await addMember(s.actor, "technician", "Tom")];
    const cust = await createCustomer.orThrow(s.actor, { firstName: "Jane", lastName: "Texter" });
    expect((await addAnyNote.orThrow(s.actor, { entityType: "customer", entityId: cust.id, body: "@Tess gate code changed" })).missed).toEqual([]);
    expect(await alerts(tess)).toMatchObject([{ link: `/customers/${cust.id}` }]);
    const [job] = await systemDb().insert(jobs).values({ organizationId: s.organizationId, number: 1, customerId: cust.id, title: "Wash", createdBy: tom.userId, confirmationToken: `tok-${Math.random()}` } as never).returning();
    expect((await addAnyNote.orThrow(s.actor, { entityType: "job", entityId: job.id, body: "@Tess @Tom bring the ladder" })).missed).toEqual(["Tess"]);
    expect([(await alerts(tess)).length, await alerts(tom)]).toMatchObject([1, [{ title: expect.stringContaining("job #1") }]]);
    // Somebody else's customer isn't a place to write.
    await expect(addAnyNote.orThrow(other.actor, { entityType: "customer", entityId: cust.id, body: "@Tess hi" })).rejects.toThrow(/not found/i);
    expect(await systemDb().select().from(notes).where(eq(notes.organizationId, other.organizationId))).toEqual([]);
    // Somebody who left gets nothing.
    await systemDb().execute(`update memberships set status = 'deactivated' where user_id = '${tess.userId}'`);
    await addAnyNote.orThrow(s.actor, { entityType: "customer", entityId: cust.id, body: "@Tess again" });
    expect(await alerts(tess)).toHaveLength(1);
  });

  it("in the team chat reach the team, never from a private group", async () => {
    const s = await createOrgWithOwner("Mention Chat");
    const [{ actor: tess }, { actor: tom }] = [await addMember(s.actor, "technician", "Tess Reid"), await addMember(s.actor, "technician", "Tom Hall")];
    const general = (await listChannels(s.actor)).find((c) => c.kind === "channel")!;
    await postChat.orThrow(s.actor, { channelId: general.id, body: "@Tom Hall van is ready" });
    expect((await alerts(tom, "chat.message")).length).toBe(1);
    // Nor to somebody whose role has no team chat.
    await systemDb().update(roles).set({ permissions: ["inbox.view"] }).where(and(eq(roles.organizationId, s.organizationId), eq(roles.key, "sales")));
    const { actor: amy } = await addMember(s.actor, "sales", "Amy Ames");
    await postChat.orThrow(s.actor, { channelId: general.id, body: "@Amy Ames hello" });
    expect(await alerts(amy, "chat.message")).toEqual([]);
    const group = await createGroup.orThrow(s.actor, { name: "Bosses", members: [tess.userId!] });
    await postChat.orThrow(s.actor, { channelId: group.id, body: "@Tom Hall is getting a raise" });
    const direct = await openDirect.orThrow(s.actor, { userId: tess.userId! });
    await postChat.orThrow(s.actor, { channelId: direct.id, body: "@Tom Hall too" });
    expect((await alerts(tom, "chat.message")).length).toBe(1);
    expect((await alerts(tess, "chat.message")).length).toBe(2);
  });
});
