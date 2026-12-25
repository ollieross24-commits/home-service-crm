import type { Metadata } from "next";
import { getOrganization } from "@/server/domain/organizations";
import { cardAccountFor } from "@/server/domain/payments";
import { centsToInput, formatMoney } from "@/lib/money";
import { connectedHosts, isGroupSlot, listBookingTypes, listBookings, listOwners, listWaiting, myCalendars } from "@/server/domain/outbound";
import { can } from "@/server/domain/_core/actor";
import { appUrl } from "@/lib/app-url";
import { MEET_EVERY } from "@/lib/repeats";
import { publicBase } from "@/server/own-address";
import { andList } from "@/lib/utils";
import { requireOutboundPage } from "../gate";
import { BookingsView } from "./bookings-view";

export const metadata: Metadata = { title: "Meetings" };

export default async function BookingsPage() {
  const actor = await requireOutboundPage("leads.view");
  const [org, types, bookings, owners, calendars, connected, waiting] = await Promise.all([getOrganization(actor), listBookingTypes(actor), listBookings(actor), listOwners(actor), myCalendars(actor), connectedHosts(actor), listWaiting(actor)]);
  // Your own meetings only say who else is in them.
  const hostWords = (b: (typeof bookings.upcoming)[number]) => {
    const all = [{ id: b.hostId, name: b.host }, ...b.others];
    const rest = all.filter((h) => h.id !== actor.userId).flatMap((h) => h.name ?? []);
    return rest.length === all.length ? andList(rest) || null : rest.length ? `With ${andList(rest)}` : null;
  };
  const row = (b: (typeof bookings.upcoming)[number]) => ({ id: b.id, typeId: b.typeId, series: b.seriesId, repeats: b.repeats ? MEET_EVERY[b.repeats] : null, title: b.title, startsAt: b.startsAt.toISOString(), endsAt: b.endsAt.toISOString(), how: b.how, place: b.place, status: b.status, answers: b.answers, cancelReason: b.cancelReason, group: isGroupSlot(b.slot) ? `${b.slot}|${b.hostId}` : null, seats: types.find((t) => t.id === b.typeId)?.seats ?? null, host: hostWords(b), several: b.others.length > 0, prospectId: b.prospectId, paid: b.paid ? { orderId: b.paid.orderId, total: formatMoney(b.paid.cents, b.paid.currency) } : null, who: b.contactName ?? b.company, company: b.company, phone: b.phone });
  return (
    <BookingsView
      base={appUrl()}
      shown={await publicBase(actor.organizationId)}
      money={{ currency: org.currency, canCharge: cardAccountFor(org) !== null, chargesTax: org.settings.chargeTax !== false }}
      me={actor.userId!}
      tz={actor.timezone}
      canEdit={can(actor, "leads.edit")}
      owners={owners.map((o) => ({ id: o.id, name: o.name, connected: connected.includes(o.id) }))}
      calendars={calendars.map((c) => ({ ...c, readAt: c.readAt.toISOString() }))}
      types={types.map((t) => ({ id: t.id, name: t.name, slug: t.slug, description: t.description ?? "", minutes: t.minutes, stepMinutes: t.stepMinutes, how: t.how as "phone", place: t.place ?? "", hostIds: t.hostIds, together: t.together, hours: t.hours, bufferMinutes: t.bufferMinutes, noticeHours: t.noticeHours, horizonDays: t.horizonDays, dailyMax: t.dailyMax, seats: t.seats, waitlist: t.waitlist, questions: t.questions, reminders: t.reminders, price: t.priceCents ? centsToInput(t.priceCents) : "", taxable: t.taxable, terms: t.terms ?? "", active: t.active }))}
      upcoming={bookings.upcoming.map(row)}
      waiting={waiting.map((w) => ({ id: w.id, typeId: w.typeId, startsAt: w.startsAt.toISOString(), told: w.toldAt !== null, prospectId: w.prospectId, who: w.contactName ?? w.company, company: w.company }))}
      past={bookings.past.map(row)}
    />
  );
}
