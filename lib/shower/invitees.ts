import "server-only";

import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  showerEmailSends,
  showerInvitees,
  type ShowerInvitee,
} from "@/lib/db/schema";
import type { ShowerInviteeInput } from "@/lib/validation/shower";

import { logShowerEvent } from "./activity";
import {
  funnelStage,
  hasNoActivity,
  type FunnelStage,
  type InviteeMailState,
} from "./recipients";
import { generateToken, isTokenShape } from "./tokens";

export type InviteeRow = ShowerInvitee & {
  inviteSentAt: Date | null;
  invitePending: boolean;
  lastReminderAt: Date | null;
  stage: FunnelStage;
};

type SendSummary = {
  inviteSentAt: Date | null;
  invitePending: boolean;
  lastReminderAt: Date | null;
};

function toDate(value: unknown): Date | null {
  if (!value) {
    return null;
  }

  const date = value instanceof Date ? value : new Date(String(value));

  return Number.isNaN(date.getTime()) ? null : date;
}

async function sendSummaries(): Promise<Map<number, SendSummary>> {
  const rows = await db
    .select({
      inviteeId: showerEmailSends.inviteeId,
      inviteSentAt: sql<
        string | null
      >`max(${showerEmailSends.sentAt}) filter (where ${showerEmailSends.kind} = 'invite' and ${showerEmailSends.status} = 'sent')`,
      invitePending: sql<boolean>`coalesce(bool_or(${showerEmailSends.kind} = 'invite' and ${showerEmailSends.status} in ('queued', 'sending', 'unknown')), false)`,
      lastReminderAt: sql<
        string | null
      >`max(${showerEmailSends.sentAt}) filter (where ${showerEmailSends.kind} = 'reminder' and ${showerEmailSends.status} = 'sent')`,
    })
    .from(showerEmailSends)
    .where(sql`${showerEmailSends.inviteeId} is not null`)
    .groupBy(showerEmailSends.inviteeId);

  const map = new Map<number, SendSummary>();

  for (const row of rows) {
    if (row.inviteeId === null) {
      continue;
    }

    map.set(row.inviteeId, {
      inviteSentAt: toDate(row.inviteSentAt),
      invitePending: Boolean(row.invitePending),
      lastReminderAt: toDate(row.lastReminderAt),
    });
  }

  return map;
}

function withSummary(
  invitee: ShowerInvitee,
  summary: SendSummary | undefined,
): InviteeRow {
  const merged = {
    ...invitee,
    inviteSentAt: summary?.inviteSentAt ?? null,
    invitePending: summary?.invitePending ?? false,
    lastReminderAt: summary?.lastReminderAt ?? null,
  };

  return { ...merged, stage: funnelStage(merged) };
}

/** Every invitee with the send facts the funnel and recipient rules need. */
export async function listInviteeRows(): Promise<InviteeRow[]> {
  const [invitees, summaries] = await Promise.all([
    db.select().from(showerInvitees).orderBy(asc(showerInvitees.name)),
    sendSummaries(),
  ]);

  return invitees.map((invitee) => withSummary(invitee, summaries.get(invitee.id)));
}

export async function getInviteeRow(id: number): Promise<InviteeRow | null> {
  const rows = await listInviteeRows();

  return rows.find((row) => row.id === id) ?? null;
}

export async function getInviteeByToken(
  token: string,
): Promise<ShowerInvitee | null> {
  if (!isTokenShape(token)) {
    return null;
  }

  const [row] = await db
    .select()
    .from(showerInvitees)
    .where(eq(showerInvitees.token, token))
    .limit(1);

  return row ?? null;
}

export async function getInviteeById(id: number): Promise<ShowerInvitee | null> {
  if (!Number.isInteger(id) || id < 1) {
    return null;
  }

  const [row] = await db
    .select()
    .from(showerInvitees)
    .where(eq(showerInvitees.id, id))
    .limit(1);

  return row ?? null;
}

/** Case-insensitive, matching the unique index. */
export async function findInviteeByEmail(
  email: string,
): Promise<ShowerInvitee | null> {
  const [row] = await db
    .select()
    .from(showerInvitees)
    .where(sql`lower(${showerInvitees.email}) = ${email.trim().toLowerCase()}`)
    .limit(1);

  return row ?? null;
}

export type InviteeSaveResult =
  | { ok: true; invitee: ShowerInvitee }
  | { ok: false; field: string; message: string };

export async function createInvitee(
  input: ShowerInviteeInput,
  source: "admin" | "import" = "admin",
): Promise<InviteeSaveResult> {
  const email = input.email || null;

  if (email && (await findInviteeByEmail(email))) {
    return {
      ok: false,
      field: "email",
      message: "Another invitee has this email address.",
    };
  }

  const [invitee] = await db
    .insert(showerInvitees)
    .values({
      token: generateToken(),
      name: input.name,
      email,
      phone: input.phone || null,
      maxGuests: input.maxGuests,
      adminNotes: input.adminNotes || null,
    })
    .returning();

  await logShowerEvent({
    inviteeId: invitee.id,
    type: "admin_create",
    metadata: { source },
  });

  return { ok: true, invitee };
}

export async function updateInvitee(
  id: number,
  input: ShowerInviteeInput,
): Promise<InviteeSaveResult> {
  const existing = await getInviteeById(id);

  if (!existing) {
    return { ok: false, field: "name", message: "Invitee not found." };
  }

  const email = input.email || null;

  if (email) {
    const owner = await findInviteeByEmail(email);

    if (owner && owner.id !== id) {
      return {
        ok: false,
        field: "email",
        message: "Another invitee has this email address.",
      };
    }
  }

  const emailChanged =
    (existing.email ?? "").toLowerCase() !== (email ?? "").toLowerCase();

  const [invitee] = await db
    .update(showerInvitees)
    .set({
      name: input.name,
      email,
      phone: input.phone || null,
      maxGuests: input.maxGuests,
      adminNotes: input.adminNotes || null,
      // A corrected address starts clean: the flag described the old one.
      ...(emailChanged ? { bouncedAt: null, bounceNote: null } : {}),
      // An answer above the new allowance is brought down to it.
      ...(existing.attendingCount && existing.attendingCount > input.maxGuests
        ? { attendingCount: input.maxGuests }
        : {}),
      updatedAt: sql`now()`,
    })
    .where(eq(showerInvitees.id, id))
    .returning();

  // An invitation that went to a bounced address was never received, so it
  // must not block a fresh one to the corrected address.
  if (emailChanged && existing.bouncedAt) {
    await db
      .update(showerEmailSends)
      .set({ status: "failed", error: "Sent to a previous address that bounced" })
      .where(
        and(
          eq(showerEmailSends.inviteeId, id),
          eq(showerEmailSends.kind, "invite"),
          inArray(showerEmailSends.status, ["sent", "unknown"]),
        ),
      );
  }

  await logShowerEvent({
    inviteeId: id,
    type: "admin_edit",
    metadata: { emailChanged },
  });

  return { ok: true, invitee };
}

export async function deleteInvitee(id: number): Promise<void> {
  const existing = await getInviteeById(id);

  if (!existing) {
    return;
  }

  await db.delete(showerInvitees).where(eq(showerInvitees.id, id));
  await logShowerEvent({
    type: "admin_delete",
    metadata: { name: existing.name, email: existing.email },
  });
}

export async function markBounced(id: number, note: string): Promise<void> {
  await db
    .update(showerInvitees)
    .set({
      bouncedAt: sql`now()`,
      bounceNote: note.trim().slice(0, 500) || null,
      updatedAt: sql`now()`,
    })
    .where(eq(showerInvitees.id, id));

  await logShowerEvent({
    inviteeId: id,
    type: "admin_edit",
    metadata: { bounced: true },
  });
}

export async function clearBounce(id: number): Promise<void> {
  await db
    .update(showerInvitees)
    .set({ bouncedAt: null, bounceNote: null, updatedAt: sql`now()` })
    .where(eq(showerInvitees.id, id));

  await logShowerEvent({
    inviteeId: id,
    type: "admin_edit",
    metadata: { bounced: false },
  });
}

export async function setSharedManually(
  id: number,
  shared: boolean,
): Promise<void> {
  await db
    .update(showerInvitees)
    .set({
      sharedManuallyAt: shared ? sql`now()` : null,
      updatedAt: sql`now()`,
    })
    .where(eq(showerInvitees.id, id));

  if (shared) {
    await logShowerEvent({ inviteeId: id, type: "link_copied" });
  }
}

export async function setOptOut(id: number, optOut: boolean): Promise<void> {
  await db
    .update(showerInvitees)
    .set({ emailOptOut: optOut, updatedAt: sql`now()` })
    .where(eq(showerInvitees.id, id));
}

export type ShowerStats = {
  invited: number;
  attendingInvites: number;
  attendingPeople: number;
  declined: number;
  pending: number;
  bounced: number;
  optedOut: number;
  noActivity: number;
  notSent: number;
};

export function computeStats(
  rows: (InviteeMailState & { attendingCount: number | null })[],
  now: Date = new Date(),
): ShowerStats {
  const stats: ShowerStats = {
    invited: rows.length,
    attendingInvites: 0,
    attendingPeople: 0,
    declined: 0,
    pending: 0,
    bounced: 0,
    optedOut: 0,
    noActivity: 0,
    notSent: 0,
  };

  for (const row of rows) {
    if (row.status === "attending") {
      stats.attendingInvites += 1;
      stats.attendingPeople += row.attendingCount ?? 1;
    } else if (row.status === "declined") {
      stats.declined += 1;
    } else {
      stats.pending += 1;
    }

    if (row.bouncedAt) {
      stats.bounced += 1;
    }

    if (row.emailOptOut) {
      stats.optedOut += 1;
    }

    if (hasNoActivity(row, now)) {
      stats.noActivity += 1;
    }

    if (funnelStage(row) === "not_sent") {
      stats.notSent += 1;
    }
  }

  return stats;
}
