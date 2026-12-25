// Booking pages: meeting types prospects can pick a time for, and the meetings themselves.
import { sql } from "drizzle-orm";
import { bigint, boolean, index, integer, jsonb, pgTable, text, uniqueIndex, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import type { Hours, Question, Reminder } from "@/lib/booking-slots";
import type { MeetEvery } from "@/lib/repeats";
import { id, timestamps, tstz } from "./_helpers";
import { user } from "./auth";
import { organizations } from "./core";
import { outboundProspects } from "./outbound";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

export const outboundBookingTypes = pgTable(
  "outbound_booking_types",
  {
    id: id(),
    organizationId: org(),
    name: text("name").notNull(),
    /** The address of the page: /b/<slug>. Unique across every business. */
    slug: text("slug").notNull(),
    /** Used in a message as {{book.intro_call}}. */
    key: text("key").notNull(),
    description: text("description"),
    minutes: integer("minutes").notNull().default(30),
    stepMinutes: integer("step_minutes").notNull().default(30),
    /** phone | video | in_person */
    how: text("how").notNull().default("phone"),
    /** The video link or the address. Only shown to someone who has booked. */
    place: text("place"),
    /** Who takes these meetings. With several, they go to whoever has the fewest coming up, unless they're all in it together. */
    hostIds: uuid("host_ids").array().notNull(),
    /** Everybody in hostIds is in every meeting, so all of them have to be free. */
    together: boolean("together").notNull().default(false),
    hours: jsonb("hours").$type<Hours>().notNull(),
    bufferMinutes: integer("buffer_minutes").notNull().default(0),
    noticeHours: integer("notice_hours").notNull().default(4),
    horizonDays: integer("horizon_days").notNull().default(30),
    dailyMax: integer("daily_max"),
    /** How many people fit in one time. Above 1 they all come to the same meeting. */
    seats: integer("seats").notNull().default(1),
    /** Groups only: a time that's full stays on the page, and people can wait for a place. */
    waitlist: boolean("waitlist").notNull().default(false),
    questions: jsonb("questions").$type<Question[]>().notNull().default([]),
    reminders: jsonb("reminders").$type<Reminder[]>().notNull().default([]),
    /** Before tax. Above 0 it's paid by card before the time is theirs. */
    priceCents: bigint("price_cents", { mode: "number" }).notNull().default(0),
    taxable: boolean("taxable").notNull().default(true),
    /** What happens to the money when somebody cancels, in the agency's own words. */
    terms: text("terms"),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [uniqueIndex("outbound_booking_types_slug_uq").on(t.slug), uniqueIndex("outbound_booking_types_key_uq").on(t.organizationId, t.key)],
);

/**
 * One person's place in a meeting, or a stretch of time someone blocked off. Two that overlap for the same host can't be
 * saved, unless they share a `slot`: then they're places in the same group meeting.
 */
export const outboundBookings = pgTable(
  "outbound_bookings",
  {
    id: id(),
    organizationId: org(),
    typeId: uuid("type_id").references(() => outboundBookingTypes.id, { onDelete: "set null" }),
    prospectId: uuid("prospect_id").references(() => outboundProspects.id, { onDelete: "cascade" }),
    hostId: uuid("host_id").references(() => user.id, { onDelete: "set null" }),
    /**
     * Set on a row that only keeps somebody else's time for a meeting they're in too. The database moves it, frees it and
     * holds it along with that meeting (0107), so nothing here has to.
     */
    withId: uuid("with_id").references((): AnyPgColumn => outboundBookings.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    startsAt: tstz("starts_at").notNull(),
    endsAt: tstz("ends_at").notNull(),
    how: text("how").notNull().default("phone"),
    place: text("place"),
    /** The time zone the prospect booked in, for the times in their emails. */
    guestTimezone: text("guest_timezone"),
    /** booked | done | no_show | canceled | blocked | held (somebody is paying for it) | lapsed (they never did) */
    status: text("status").notNull().default("booked"),
    answers: jsonb("answers").$type<{ label: string; answer: string }[]>().notNull().default([]),
    /** The number they typed for this meeting. The prospect's own record can hold a different one. */
    guestPhone: text("guest_phone"),
    /** They ticked the box to get reminders by text. */
    textOk: boolean("text_ok").notNull().default(false),
    /** page | team */
    source: text("source").notNull().default("page"),
    /** "<type>|<start>" for a group meeting, otherwise its own random value. */
    slot: text("slot").notNull().default(sql`gen_random_uuid()::text`),
    /** While it's held: until then nobody else can have it. */
    heldUntil: tstz("held_until"),
    cancelReason: text("cancel_reason"),
    moved: integer("moved").notNull().default(0),
    /** Shared by the meetings booked together as one that repeats. How often is only for the words: moving one doesn't change it. */
    seriesId: uuid("series_id"),
    repeats: text("repeats").$type<MeetEvery>(),
    ...timestamps(),
  },
  (t) => [index("outbound_bookings_org_idx").on(t.organizationId, t.startsAt), index("outbound_bookings_host_idx").on(t.hostId, t.startsAt), index("outbound_bookings_prospect_idx").on(t.prospectId), index("outbound_bookings_slot_idx").on(t.slot), index("outbound_bookings_with_idx").on(t.withId), index("outbound_bookings_series_idx").on(t.seriesId)],
);

/** Somebody waiting for a place at a time that was full. Kept afterwards, so the link in their email still says what came of it. */
export const outboundWaitlist = pgTable(
  "outbound_waitlist",
  {
    id: id(),
    organizationId: org(),
    typeId: uuid("type_id")
      .notNull()
      .references(() => outboundBookingTypes.id, { onDelete: "cascade" }),
    prospectId: uuid("prospect_id")
      .notNull()
      .references(() => outboundProspects.id, { onDelete: "cascade" }),
    startsAt: tstz("starts_at").notNull(),
    /** The time zone they looked in, for the times in their emails. */
    timezone: text("timezone").notNull(),
    /** When they heard about the place that's open now. Empty again once it's taken, so they hear about the next one. */
    toldAt: tstz("told_at"),
    /** How often they heard about one, so a place that keeps opening and closing doesn't fill their inbox. */
    told: integer("told").notNull().default(0),
    /** Empty while they wait. */
    ended: text("ended").$type<"booked" | "left" | "removed" | "canceled">(),
    ...timestamps(),
  },
  (t) => [index("outbound_waitlist_time_idx").on(t.typeId, t.startsAt), index("outbound_waitlist_org_idx").on(t.organizationId, t.startsAt), index("outbound_waitlist_prospect_idx").on(t.prospectId)],
);

/**
 * A calendar somebody keeps elsewhere (Google, Apple, Outlook), read so booking pages don't offer times they're busy.
 * Only the busy times are kept, never what they're for.
 */
export const calendarLinks = pgTable(
  "calendar_links",
  {
    id: id(),
    organizationId: org(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The private address, encrypted. Anyone who has it can read the whole calendar, so it's never shown again. */
    url: text("url").notNull(),
    /** google.com and so on, to tell them apart. */
    host: text("host").notNull(),
    name: text("name"),
    /** [start, end] in milliseconds, in order, from yesterday to half a year ahead. */
    busy: jsonb("busy").$type<[number, number][]>().notNull().default([]),
    /** Repeating events that couldn't be followed. */
    unread: integer("unread").notNull().default(0),
    /** Last time somebody tried, and last time it worked. */
    checkedAt: tstz("checked_at").notNull().defaultNow(),
    readAt: tstz("read_at").notNull().defaultNow(),
    error: text("error"),
    /** When the person was told it stopped working. Cleared once it works again. */
    toldAt: tstz("told_at"),
    ...timestamps(),
  },
  (t) => [index("calendar_links_user_idx").on(t.userId), index("calendar_links_org_idx").on(t.organizationId), index("calendar_links_checked_idx").on(t.checkedAt)],
);
