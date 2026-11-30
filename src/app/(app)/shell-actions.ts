"use server";
import { requireActor } from "@/server/auth/context";
import { globalSearch } from "@/server/domain/search";
import { listMyNotifications, markNotificationsRead } from "@/server/domain/notifications";

export async function searchAction(q: string) {
  const actor = await requireActor();
  return globalSearch(actor, q);
}

export async function notificationsAction() {
  const actor = await requireActor();
  const { items, unread } = await listMyNotifications(actor, 30);
  return {
    unread,
    items: items.map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, read: Boolean(n.readAt), createdAt: n.createdAt.toISOString() })),
  };
}

export async function markAllNotificationsReadAction() {
  const actor = await requireActor();
  const res = await markNotificationsRead(actor, {});
  return res.ok;
}
