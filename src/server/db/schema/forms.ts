import { boolean, index, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, timestamps, tstz } from "./_helpers";
import { organizations } from "./core";
import { leads } from "./crm";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

export type FormFieldType = "text" | "textarea" | "email" | "phone" | "number" | "date" | "select" | "checkboxes" | "address" | "photos";
/** Where an answer lands on the lead. "none" answers are added to the lead's notes as "Question: answer". */
export type FormFieldMap = "fullName" | "firstName" | "lastName" | "company" | "email" | "phone" | "address" | "city" | "postalCode" | "services" | "message" | "heardAbout" | "none";
export type FormField = { id: string; label: string; type: FormFieldType; required: boolean; options?: string[]; placeholder?: string; mapTo: FormFieldMap };
export type FormSettings = {
  /** A plain form (nothing here), a landing page with an offer, or a page designed by the AI that edits their website. */
  kind?: "landing" | "ai";
  /** What a landing page says beside its form. */
  offer?: { headline: string; detail: string; points: string[]; terms: string; image: string; imageAlt: string; showPhone: boolean };
  /** The offer in the owner's words, passed on to their AI. */
  brief?: string;
  title?: string;
  intro?: string;
  submitLabel?: string;
  successMessage?: string;
  /** Send people here after submitting (e.g. a thank-you page on your website). */
  redirectUrl?: string;
  /** Lead source key: website, qr, facebook… */
  sourceKey?: string;
  /** Show an optional marketing-consent checkbox (CASL express consent). */
  askConsent?: boolean;
  /** Colour for the button, hex. */
  accentColor?: string;
  /** How the form looks on the customer's website. */
  theme?: "light" | "dark";
  corners?: "square" | "soft" | "round";
  /** "site" uses the website's own font. */
  font?: "site" | "system" | "serif";
  fieldStyle?: "outline" | "filled" | "underline";
  /** "" follows the Look; "transparent" lets the website show through; a hex colour fills the card. */
  background?: string;
  /** Hex colour for questions and answers. Empty follows the Look. */
  textColor?: string;
  card?: "plain" | "outlined" | "shadow";
  button?: "solid" | "outline" | "pill";
  density?: "compact" | "comfortable" | "roomy";
  textSize?: "small" | "medium" | "large";
};

/** A website form built in the app, embeddable on any site. Each submission becomes a lead. */
export const webForms = pgTable(
  "web_forms",
  {
    id: id(),
    organizationId: org(),
    name: text("name").notNull(),
    /** Public id used in embed codes and the submit URL. */
    publicId: text("public_id").notNull(),
    fields: jsonb("fields").$type<FormField[]>().notNull(),
    settings: jsonb("settings").$type<FormSettings>().notNull().default({}),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [uniqueIndex("web_forms_public_id_uq").on(t.publicId)],
);

export const formSubmissions = pgTable(
  "form_submissions",
  {
    id: id(),
    organizationId: org(),
    formId: uuid("form_id")
      .notNull()
      .references(() => webForms.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    data: jsonb("data").$type<Record<string, string | string[]>>().notNull(),
    pageUrl: text("page_url"),
    referrer: text("referrer"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("form_submissions_form_idx").on(t.formId, t.createdAt)],
);
