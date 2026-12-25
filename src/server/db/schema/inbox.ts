import { boolean, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { id, softDelete, timestamps, tstz } from "./_helpers";
import { organizations } from "./core";
import { user } from "./auth";
import { customers, leads } from "./crm";
import { outboundProspects } from "./outbound";
import type { ChatCard } from "@/lib/chat-cards";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

/** Business phone numbers connected through an SMS provider (Quo). Inbound webhooks find the organization by the number. */
export const messagingNumbers = pgTable(
  "messaging_numbers",
  {
    id: id(),
    organizationId: org(),
    provider: text("provider").notNull().default("quo"),
    e164: text("e164").notNull(),
    /** Provider's id for the number (Quo "PN…"), used when sending. */
    providerNumberId: text("provider_number_id"),
    label: text("label"),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [uniqueIndex("messaging_numbers_provider_e164_uq").on(t.provider, t.e164)],
);

export const conversationStatus = pgEnum("conversation_status", ["open", "closed"]);

/**
 * One thread per outside person: a text thread per phone number, or a chat from the business's website
 * (channel "web", where contact_phone is only a made-up unique value and nobody has proved who they are).
 */
export const conversations = pgTable(
  "conversations",
  {
    id: id(),
    organizationId: org(),
    channel: text("channel").notNull().default("sms"),
    contactPhone: text("contact_phone").notNull(), // E.164
    contactName: text("contact_name"),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    prospectId: uuid("prospect_id").references(() => outboundProspects.id, { onDelete: "set null" }),
    numberId: uuid("number_id").references(() => messagingNumbers.id, { onDelete: "set null" }),
    assignedTo: uuid("assigned_to").references(() => user.id, { onDelete: "set null" }),
    status: conversationStatus("status").notNull().default("open"),
    unreadCount: integer("unread_count").notNull().default(0),
    lastMessageAt: tstz("last_message_at"),
    lastMessagePreview: text("last_message_preview"),
    /** Website chats: a hash of the secret the visitor's browser holds, and what they typed about themselves. */
    visitorKey: text("visitor_key"),
    visitorEmail: text("visitor_email"),
    visitorPhone: text("visitor_phone"), // 10 digits
    /** They asked for answers by text when they've left the page. */
    visitorTextOk: boolean("visitor_text_ok").notNull().default(false),
    visitorPage: text("visitor_page"),
    visitorSeenAt: tstz("visitor_seen_at"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("conversations_org_channel_phone_uq").on(t.organizationId, t.channel, t.contactPhone), index("conversations_org_last_idx").on(t.organizationId, t.lastMessageAt), index("conversations_prospect_idx").on(t.prospectId), uniqueIndex("conversations_visitor_key_uq").on(t.visitorKey)],
);

export const messageDirection = pgEnum("message_direction", ["inbound", "outbound"]);
export const messageStatus = pgEnum("message_status", ["queued", "sent", "delivered", "failed", "not_sent", "received"]);

export const messages = pgTable(
  "messages",
  {
    id: id(),
    organizationId: org(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    direction: messageDirection("direction").notNull(),
    body: text("body").notNull().default(""),
    media: jsonb("media").$type<{ url: string; type?: string }[]>().notNull().default([]),
    status: messageStatus("status").notNull(),
    provider: text("provider"),
    providerMessageId: text("provider_message_id"),
    error: text("error"),
    sentBy: uuid("sent_by").references(() => user.id, { onDelete: "set null" }),
    /** What triggered an outbound message, e.g. "manual", "estimate", "invoice", "review_request". */
    category: text("category").notNull().default("manual"),
    deliveredAt: tstz("delivered_at"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("messages_conversation_idx").on(t.conversationId, t.createdAt),
    uniqueIndex("messages_provider_id_uq").on(t.provider, t.providerMessageId).where(sql`provider_message_id is not null`),
  ],
);

/**
 * What the team writes to each other inside a conversation. Kept apart from the messages on purpose, so a note can
 * never be sent, shown to a visitor, put into a reply the AI drafts or counted as an answer.
 */
export const conversationNotes = pgTable(
  "conversation_notes",
  {
    id: id(),
    organizationId: org(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => user.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("conversation_notes_conversation_idx").on(t.conversationId, t.createdAt)],
);

/** Saved replies for the inbox. */
export const messageTemplates = pgTable("message_templates", {
  id: id(),
  organizationId: org(),
  name: text("name").notNull(),
  body: text("body").notNull(),
  ...timestamps(),
});

// ---------- Team chat ----------

export const chatChannels = pgTable(
  "chat_channels",
  {
    id: id(),
    organizationId: org(),
    kind: text("kind").notNull().default("channel"), // channel (everyone) | group (members only) | direct
    name: text("name").notNull(),
    /** For direct messages: the two user ids sorted and joined, so a pair has one DM. */
    directKey: text("direct_key"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
    archivedAt: tstz("archived_at"),
  },
  (t) => [uniqueIndex("chat_channels_direct_uq").on(t.organizationId, t.directKey).where(sql`direct_key is not null`)],
);

export const chatMembers = pgTable(
  "chat_members",
  {
    organizationId: org(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => chatChannels.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    lastReadAt: tstz("last_read_at"),
    joinedAt: tstz("joined_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.channelId, t.userId] })],
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: id(),
    organizationId: org(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => chatChannels.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => user.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    /** A customer, job, lead, estimate or invoice someone shared, as it looked when they shared it. */
    card: jsonb("card").$type<ChatCard>(),
    createdAt: tstz("created_at").notNull().defaultNow(),
    editedAt: tstz("edited_at"),
    ...softDelete(),
  },
  (t) => [index("chat_messages_channel_idx").on(t.channelId, t.createdAt)],
);

// ---------- Notification preferences ----------

/** Per-person choice for one notification type. No row = the type's default. */
export const notificationPreferences = pgTable(
  "notification_preferences",
  {
    organizationId: org(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    inApp: boolean("in_app").notNull().default(true),
    email: boolean("email").notNull().default(false),
    updatedAt: tstz("updated_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.userId, t.type] })],
);
