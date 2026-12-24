/** Every kind of alert the app sends, for the preferences screen. `perm` = who can receive it (any of). */
export type NotificationType = { key: string; label: string; group: string; perm?: string[]; defaultEmail?: boolean };

export const NOTIFICATION_TYPES: NotificationType[] = [
  { key: "sms.received", label: "A customer texts in", group: "Inbox", perm: ["inbox.send"] },
  { key: "chat.received", label: "Someone writes in the website chat", group: "Inbox", perm: ["inbox.send"] },
  { key: "conversation.assigned", label: "A conversation is assigned to me", group: "Inbox", perm: ["inbox.view"] },
  { key: "chat.message", label: "Direct messages and @mentions in team chat", group: "Inbox", perm: ["inbox.team_chat"] },
  { key: "review.words", label: "A customer writes something for your website", group: "Sales", perm: ["marketing.manage"], defaultEmail: false },
  { key: "review.low", label: "A customer gives fewer than 4 stars", group: "Sales", perm: ["marketing.manage"], defaultEmail: true },
  { key: "social.due", label: "It's time to put up a social post", group: "Sales", perm: ["marketing.manage"], defaultEmail: true },
  { key: "lead.created", label: "New lead", group: "Sales", perm: ["leads.view"] },
  { key: "outbound.booked", label: "A prospect books, moves or cancels a meeting with me", group: "Sales", perm: ["leads.edit"], defaultEmail: true },
  { key: "outbound.form", label: "Someone fills in one of our forms or landing pages", group: "Sales", perm: ["leads.edit"], defaultEmail: true },
  { key: "outbound.proposal", label: "A prospect opens, signs or turns down my proposal", group: "Sales", perm: ["leads.edit"], defaultEmail: true },
  { key: "outbound.report", label: "A prospect opens the website report I sent", group: "Sales", perm: ["leads.edit"], defaultEmail: false },
  { key: "outbound.workflow", label: "A workflow alerts me about a prospect", group: "Sales", perm: ["leads.edit"], defaultEmail: true },
  { key: "course.finished", label: "Someone finishes a course", group: "Sales", perm: ["leads.view"] },
  { key: "affiliate.news", label: "Someone asks to be an affiliate, or changes how they get paid", group: "Sales", perm: ["settings.billing"], defaultEmail: true },
  { key: "canvass.territory", label: "I'm given a canvassing territory", group: "Sales", perm: ["canvassing.view"] },
  { key: "canvass.revisit", label: "A door I said I'd come back to is coming up", group: "Sales", perm: ["canvassing.view"], defaultEmail: true },
  { key: "estimate.viewed", label: "A customer opens an estimate", group: "Sales", perm: ["estimates.view"] },
  { key: "estimate.accepted", label: "An estimate is accepted", group: "Sales", perm: ["estimates.view"] },
  { key: "estimate.declined", label: "An estimate is declined", group: "Sales", perm: ["estimates.view"] },
  { key: "service_plan.signed", label: "A service plan is signed", group: "Sales", perm: ["service_plans.view"] },
  { key: "service_plan.renewal_due", label: "A service plan is due for renewal", group: "Sales", perm: ["service_plans.view"] },
  { key: "job.assigned", label: "I'm assigned to a job", group: "Jobs", perm: ["jobs.view", "jobs.view_assigned"] },
  { key: "job.booking_requested", label: "A customer asks for a time online", group: "Jobs", perm: ["calendar.schedule"], defaultEmail: true },
  { key: "vending.report", label: "Someone reports a machine problem (QR code)", group: "Vending", perm: ["vending.service"] },
  { key: "payment.received", label: "A payment comes in", group: "Money", perm: ["payments.view"] },
  { key: "gift_certificate.sold", label: "A gift certificate is bought online", group: "Money", perm: ["invoices.view"], defaultEmail: true },
  { key: "time_off.requested", label: "Someone requests time off", group: "Team", perm: ["team.manage"] },
  { key: "time_off.decided", label: "My time-off request is answered", group: "Team" },
  { key: "availability.added", label: "Someone adds days they can work", group: "Team", perm: ["team.manage"] },
  { key: "member.joined", label: "Someone joins the team", group: "Team", perm: ["team.manage"] },
  { key: "payroll.stub_ready", label: "My pay stub is ready / I've been paid", group: "Pay", perm: ["payroll.view_own", "payroll.view"] },
];

export const NOTIFICATION_TYPE_KEYS = new Set(NOTIFICATION_TYPES.map((t) => t.key));
