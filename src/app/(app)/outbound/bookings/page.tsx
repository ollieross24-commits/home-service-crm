import type { Metadata } from "next";
import { getOrganization } from "@/server/domain/organizations";
import { cardAccountFor } from "@/server/domain/payments";
import { centsToInput, formatMoney } from "@/lib/money";
import { connectedHosts, isGroupSlot, listBookingTypes, listBookings, listOwners, myCalendars } from "@/server/domain/outbound";
import { can } from "@/server/domain/_core/actor";
import { appUrl } from "@/lib/app-url";
import { requireOutboundPage } from "../gate";
import { BookingsView } from "./bookings-view";

export const metadata: Metadata = { title: "Meetings" };

export default async function BookingsPage() {
  const actor = await requireOutboundPage("leads.view");
  const [org, types, bookings, owners, calendars, connected] = await Promise.all([getOrganization(actor), listBookingTypes(actor), listBookings(actor), listOwners(actor), myCalendars(actor), connectedHosts(actor)]);
  const row = (b: (typeof bookings.upcoming)[number]) => ({ id: b.id, title: b.title, startsAt: b.startsAt.toISOString(), endsAt: b.endsAt.toISOString(), how: b.how, place: b.place, status: b.status, answers: b.answers, cancelReason: b.cancelReason, group: isGroupSlot(b.slot) ? `${b.slot}|${b.hostId}` : null, seats: types.find((t) => t.id === b.typeId)?.seats ?? null, host: b.host, mine: b.hostId === actor.userId, prospectId: b.prospectId, paid: b.paid ? { orderId: b.paid.orderId, total: formatMoney(b.paid.cents, b.paid.currency) } : null, who: b.contactName ?? b.company, company: b.company, phone: b.phone });
  return (
    <BookingsView
      base={appUrl()}
      money={{ currency: org.currency, canCharge: cardAccountFor(org) !== null, chargesTax: org.settings.chargeTax !== false }}
      me={actor.userId!}
      tz={actor.timezone}
      canEdit={can(actor, "leads.edit")}
      owners={owners.map((o) => ({ id: o.id, name: o.name, connected: connected.includes(o.id) }))}
      calendars={calendars.map((c) => ({ ...c, readAt: c.readAt.toISOString() }))}
      types={types.map((t) => ({ id: t.id, name: t.name, slug: t.slug, description: t.description ?? "", minutes: t.minutes, stepMinutes: t.stepMinutes, how: t.how as "phone", place: t.place ?? "", hostIds: t.hostIds, hours: t.hours, bufferMinutes: t.bufferMinutes, noticeHours: t.noticeHours, horizonDays: t.horizonDays, dailyMax: t.dailyMax, seats: t.seats, questions: t.questions, reminders: t.reminders, price: t.priceCents ? centsToInput(t.priceCents) : "", taxable: t.taxable, terms: t.terms ?? "", active: t.active }))}
      upcoming={bookings.upcoming.map(row)}
      past={bookings.past.map(row)}
    />
  );
}
