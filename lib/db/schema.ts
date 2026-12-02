import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  customType,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/** Postgres `inet`. Drizzle has no first-class inet type, so declare it. */
const inet = customType<{ data: string; driverData: string }>({
  dataType() {
    return "inet";
  },
});

/** Postgres `bytea`, read and written as a Node Buffer. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

export const guestKind = pgEnum("guest_kind", ["named", "plus_one"]);

export const rsvpStatus = pgEnum("rsvp_status", [
  "pending",
  "both",
  "ceremony",
  "reception",
  "declined",
]);

export const settings = pgTable("settings", {
  id: integer("id").primaryKey().default(1),
  rsvpOpen: boolean("rsvp_open").notNull().default(false),
  rsvpDeadline: timestamp("rsvp_deadline", { withTimezone: true }),
  siteUrl: text("site_url").notNull().default(""),
  ceremonyLabel: text("ceremony_label").notNull().default("Ceremony"),
  receptionLabel: text("reception_label").notNull().default("Reception"),
  ceremonyEnabled: boolean("ceremony_enabled").notNull().default(true),
  receptionEnabled: boolean("reception_enabled").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const parties = pgTable(
  "parties",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"),
    /** How many extra guests this party may bring, 0 to MAX_PLUS_ONES. */
    plusOnesAllowed: integer("plus_ones_allowed").notNull().default(0),
    tags: text("tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    adminNotes: text("admin_notes"),
    guestMessage: text("guest_message"),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    lastResponseAt: timestamp("last_response_at", { withTimezone: true }),
    firstViewedAt: timestamp("first_viewed_at", { withTimezone: true }),
    lastViewedAt: timestamp("last_viewed_at", { withTimezone: true }),
    viewCount: integer("view_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("parties_code_key").on(table.code),
    index("parties_tags_idx").using("gin", table.tags),
  ],
);

export const guests = pgTable(
  "guests",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    partyId: integer("party_id")
      .notNull()
      .references(() => parties.id, { onDelete: "cascade" }),
    kind: guestKind("kind").notNull().default("named"),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    rsvpStatus: rsvpStatus("rsvp_status").notNull().default("pending"),
    /** Allergies and dietary restrictions, free text from the guest. */
    dietaryNotes: text("dietary_notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("guests_party_id_idx").on(table.partyId)],
);

/**
 * Upper bound on extra guests per party. The count is stored per party, so
 * raising this only needs the constant and the check constraint to change.
 */
export const MAX_PLUS_ONES = 3;

export const ACTIVITY_TYPES = [
  "view",
  "submit",
  "update",
  "lookup_failed",
  "admin_edit",
  "admin_create",
  "admin_delete",
  "code_regenerated",
  "import",
] as const;

export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const activityEvents = pgTable(
  "activity_events",
  {
    id: bigint("id", { mode: "number" })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    partyId: integer("party_id").references(() => parties.id, {
      onDelete: "cascade",
    }),
    type: text("type").$type<ActivityType>().notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    ip: inet("ip"),
    userAgent: text("user_agent"),
    path: text("path"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  },
  (table) => [
    index("activity_party_occurred_idx").on(
      table.partyId,
      table.occurredAt.desc(),
    ),
    index("activity_occurred_idx").on(table.occurredAt.desc()),
  ],
);

export type Party = typeof parties.$inferSelect;
export type NewParty = typeof parties.$inferInsert;
export type Guest = typeof guests.$inferSelect;
export type NewGuest = typeof guests.$inferInsert;
export type ActivityEvent = typeof activityEvents.$inferSelect;
export type Settings = typeof settings.$inferSelect;
export type GuestKind = (typeof guestKind.enumValues)[number];
export type RsvpStatusValue = (typeof rsvpStatus.enumValues)[number];

// ---------------------------------------------------------------------------
// Bridal shower e-vite. Nothing below references the wedding tables above.
// See docs/shower-evite-plan.md.
// ---------------------------------------------------------------------------

export const showerEventStatus = pgEnum("shower_event_status", [
  "active",
  "cancelled",
]);

export const showerInviteeStatus = pgEnum("shower_invitee_status", [
  "pending",
  "attending",
  "declined",
]);

export type RegistryLink = { label: string; url: string };

/** Upper bound on the headcount one invitation may cover. */
export const SHOWER_MAX_GUESTS = 10;

export const showerAssets = pgTable(
  "shower_assets",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    contentType: text("content_type").notNull(),
    bytes: bytea("bytes").notNull(),
    sha256: text("sha256").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    byteSize: integer("byte_size").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("shower_assets_sha256_key").on(table.sha256)],
);

export const showerEvent = pgTable("shower_event", {
  id: integer("id").primaryKey().default(1),
  title: text("title").notNull().default(""),
  hostNames: text("host_names").notNull().default(""),
  startsAt: timestamp("starts_at", { withTimezone: true }),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  timezone: text("timezone").notNull().default("America/Vancouver"),
  venueName: text("venue_name").notNull().default(""),
  address: text("address").notNull().default(""),
  mapUrl: text("map_url"),
  detailsNote: text("details_note"),
  rsvpOpen: boolean("rsvp_open").notNull().default(true),
  rsvpDeadline: timestamp("rsvp_deadline", { withTimezone: true }),
  registryLinks: jsonb("registry_links")
    .$type<RegistryLink[]>()
    .notNull()
    .default(sql`'[]'::jsonb`),
  registryInEmail: boolean("registry_in_email").notNull().default(true),
  emailSubject: text("email_subject").notNull().default(""),
  emailMessage: text("email_message").notNull().default(""),
  fromName: text("from_name").notNull().default(""),
  /** One or more comma-separated addresses. Null falls back to the sender. */
  replyTo: text("reply_to"),
  notifyEmails: text("notify_emails")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  /** Button and link colour in the email and on the guest page. */
  accentColor: text("accent_color").notNull().default("#3f4a44"),
  cardAssetId: integer("card_asset_id").references(() => showerAssets.id, {
    onDelete: "set null",
  }),
  status: showerEventStatus("status").notNull().default("active"),
  /** Bumped when date, time or place changes, so calendars replace the entry. */
  icsSequence: integer("ics_sequence").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const showerInvitees = pgTable(
  "shower_invitees",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    token: text("token").notNull(),
    name: text("name").notNull(),
    /** Null means link-only: invited by text, excluded from every blast. */
    email: text("email"),
    phone: text("phone"),
    /** Total people this invitation covers, including the invitee. */
    maxGuests: integer("max_guests").notNull().default(1),
    status: showerInviteeStatus("status").notNull().default("pending"),
    attendingCount: integer("attending_count"),
    guestNames: text("guest_names"),
    noteToHost: text("note_to_host"),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    lastResponseAt: timestamp("last_response_at", { withTimezone: true }),
    firstViewedAt: timestamp("first_viewed_at", { withTimezone: true }),
    lastViewedAt: timestamp("last_viewed_at", { withTimezone: true }),
    viewCount: integer("view_count").notNull().default(0),
    firstOpenedAt: timestamp("first_opened_at", { withTimezone: true }),
    openCount: integer("open_count").notNull().default(0),
    sharedManuallyAt: timestamp("shared_manually_at", { withTimezone: true }),
    bouncedAt: timestamp("bounced_at", { withTimezone: true }),
    bounceNote: text("bounce_note"),
    emailOptOut: boolean("email_opt_out").notNull().default(false),
    adminNotes: text("admin_notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("shower_invitees_token_key").on(table.token),
    uniqueIndex("shower_invitees_email_key")
      .on(sql`lower(${table.email})`)
      .where(sql`${table.email} is not null`),
  ],
);

export const SHOWER_BLAST_KINDS = [
  "invite",
  "reminder",
  "update",
  "cancellation",
] as const;

export type ShowerBlastKind = (typeof SHOWER_BLAST_KINDS)[number];

export type ShowerEmailKind = ShowerBlastKind | "test" | "host_notice";

export const SHOWER_SEND_STATUSES = [
  "queued",
  "sending",
  "sent",
  "failed",
  "unknown",
] as const;

export type ShowerSendStatus = (typeof SHOWER_SEND_STATUSES)[number];

/** One blast. Holds what the host wrote so a past batch can show it. */
export const showerEmailBatches = pgTable("shower_email_batches", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: text("kind").$type<ShowerBlastKind>().notNull(),
  subject: text("subject").notNull(),
  note: text("note"),
  includeDeclined: boolean("include_declined").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** One row per message. */
export const showerEmailSends = pgTable(
  "shower_email_sends",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    /** Null for test sends and host notifications. */
    inviteeId: integer("invitee_id").references(() => showerInvitees.id, {
      onDelete: "cascade",
    }),
    /** Null for test sends and host notifications. */
    batchId: uuid("batch_id").references(() => showerEmailBatches.id, {
      onDelete: "cascade",
    }),
    kind: text("kind").$type<ShowerEmailKind>().notNull(),
    toAddress: text("to_address").notNull(),
    subject: text("subject").notNull(),
    openToken: text("open_token").notNull(),
    status: text("status").$type<ShowerSendStatus>().notNull().default("queued"),
    smtpMessageId: text("smtp_message_id"),
    smtpResponse: text("smtp_response"),
    error: text("error"),
    queuedAt: timestamp("queued_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("shower_email_sends_open_token_key").on(table.openToken),
    // The double-send guard: one message per invitee per blast.
    uniqueIndex("shower_email_sends_batch_invitee_key").on(
      table.batchId,
      table.inviteeId,
    ),
    index("shower_email_sends_status_idx").on(table.status),
    index("shower_email_sends_invitee_idx").on(table.inviteeId),
  ],
);

export const SHOWER_ACTIVITY_TYPES = [
  "view",
  "open",
  "submit",
  "update",
  "opt_out",
  "email_sent",
  "email_failed",
  "admin_edit",
  "admin_create",
  "admin_delete",
  "link_copied",
  "import",
] as const;

export type ShowerActivityType = (typeof SHOWER_ACTIVITY_TYPES)[number];

export const showerActivity = pgTable(
  "shower_activity",
  {
    id: bigint("id", { mode: "number" })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    inviteeId: integer("invitee_id").references(() => showerInvitees.id, {
      onDelete: "cascade",
    }),
    type: text("type").$type<ShowerActivityType>().notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    ip: inet("ip"),
    userAgent: text("user_agent"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  },
  (table) => [
    index("shower_activity_invitee_occurred_idx").on(
      table.inviteeId,
      table.occurredAt.desc(),
    ),
    index("shower_activity_occurred_idx").on(table.occurredAt.desc()),
  ],
);

export type ShowerEvent = typeof showerEvent.$inferSelect;
export type ShowerInvitee = typeof showerInvitees.$inferSelect;
export type NewShowerInvitee = typeof showerInvitees.$inferInsert;
export type ShowerEmailBatch = typeof showerEmailBatches.$inferSelect;
export type ShowerEmailSend = typeof showerEmailSends.$inferSelect;
export type ShowerAsset = typeof showerAssets.$inferSelect;
export type ShowerActivityEvent = typeof showerActivity.$inferSelect;
export type ShowerInviteeStatus =
  (typeof showerInviteeStatus.enumValues)[number];
