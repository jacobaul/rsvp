import "server-only";

import { and, desc, eq, gt, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  showerActivity,
  showerEmailSends,
  showerInvitees,
  type ShowerActivityType,
} from "@/lib/db/schema";
import { isPreviewBot } from "@/lib/rsvp/activity";

export type ShowerLogInput = {
  inviteeId?: number | null;
  type: ShowerActivityType;
  ip?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
};

export async function logShowerEvent(input: ShowerLogInput): Promise<void> {
  try {
    await db.insert(showerActivity).values({
      inviteeId: input.inviteeId ?? null,
      type: input.type,
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
      metadata: input.metadata ?? null,
    });
  } catch (error) {
    // Logging must never break the request it is describing.
    console.error("[shower] failed to record event", input.type, error);
  }
}

const VIEW_DEDUPE_SECONDS = 30;

/**
 * Records a guest-page view reported by the page's own script. Repeat reports
 * from the same invitee and IP inside 30 seconds count once.
 */
export async function recordShowerView(input: {
  inviteeId: number;
  ip: string | null;
  userAgent: string | null;
}): Promise<void> {
  if (isPreviewBot(input.userAgent)) {
    return;
  }

  try {
    await db.transaction(async (tx) => {
      const since = new Date(Date.now() - VIEW_DEDUPE_SECONDS * 1000);

      const recent = await tx
        .select({ id: showerActivity.id })
        .from(showerActivity)
        .where(
          and(
            eq(showerActivity.inviteeId, input.inviteeId),
            eq(showerActivity.type, "view"),
            gt(showerActivity.occurredAt, since),
            input.ip
              ? eq(showerActivity.ip, input.ip)
              : sql`${showerActivity.ip} is null`,
          ),
        )
        .limit(1);

      if (recent.length > 0) {
        return;
      }

      await tx.insert(showerActivity).values({
        inviteeId: input.inviteeId,
        type: "view",
        ip: input.ip,
        userAgent: input.userAgent,
      });

      await tx
        .update(showerInvitees)
        .set({
          viewCount: sql`${showerInvitees.viewCount} + 1`,
          lastViewedAt: sql`now()`,
          firstViewedAt: sql`coalesce(${showerInvitees.firstViewedAt}, now())`,
        })
        .where(eq(showerInvitees.id, input.inviteeId));
    });
  } catch (error) {
    console.error("[shower] failed to record view", error);
  }
}

/**
 * Records a tracking-pixel request. Only the first open writes an activity
 * row; later ones just bump the counter, since clients re-fetch images freely.
 */
export async function recordShowerOpen(input: {
  openToken: string;
  ip: string | null;
  userAgent: string | null;
}): Promise<void> {
  try {
    const [send] = await db
      .select({
        inviteeId: showerEmailSends.inviteeId,
        kind: showerEmailSends.kind,
      })
      .from(showerEmailSends)
      .where(eq(showerEmailSends.openToken, input.openToken))
      .limit(1);

    if (!send?.inviteeId) {
      return;
    }

    const [updated] = await db
      .update(showerInvitees)
      .set({
        openCount: sql`${showerInvitees.openCount} + 1`,
        firstOpenedAt: sql`coalesce(${showerInvitees.firstOpenedAt}, now())`,
      })
      .where(eq(showerInvitees.id, send.inviteeId))
      .returning({ openCount: showerInvitees.openCount });

    if (updated?.openCount === 1) {
      await logShowerEvent({
        inviteeId: send.inviteeId,
        type: "open",
        ip: input.ip,
        userAgent: input.userAgent,
        metadata: { kind: send.kind },
      });
    }
  } catch (error) {
    console.error("[shower] failed to record open", error);
  }
}

export async function listInviteeActivity(inviteeId: number, limit = 100) {
  return db
    .select()
    .from(showerActivity)
    .where(eq(showerActivity.inviteeId, inviteeId))
    .orderBy(desc(showerActivity.occurredAt))
    .limit(limit);
}

export async function listRecentShowerActivity(limit = 25) {
  return db
    .select({
      id: showerActivity.id,
      type: showerActivity.type,
      occurredAt: showerActivity.occurredAt,
      inviteeId: showerActivity.inviteeId,
      inviteeName: showerInvitees.name,
      metadata: showerActivity.metadata,
    })
    .from(showerActivity)
    .leftJoin(showerInvitees, eq(showerInvitees.id, showerActivity.inviteeId))
    .orderBy(desc(showerActivity.occurredAt))
    .limit(limit);
}

export const SHOWER_ACTIVITY_LABELS: Record<ShowerActivityType, string> = {
  view: "Invitation viewed",
  open: "Email opened (approx.)",
  submit: "Response submitted",
  update: "Response changed",
  opt_out: "Opted out of email",
  email_sent: "Email sent",
  email_failed: "Email failed",
  admin_edit: "Edited by host",
  admin_create: "Added by host",
  admin_delete: "Deleted by host",
  link_copied: "Link marked as sent",
  import: "CSV import",
};
