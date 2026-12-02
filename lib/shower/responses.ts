import "server-only";

import { eq, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  showerActivity,
  showerInvitees,
  type ShowerInvitee,
} from "@/lib/db/schema";
import type { ShowerRsvpInput } from "@/lib/validation/shower";

export type SaveResponseContext = {
  actor: "guest" | "admin";
  ip?: string | null;
  userAgent?: string | null;
};

export type SaveResponseResult = {
  invitee: ShowerInvitee;
  /** False when the submitted answer matched what was already stored. */
  changed: boolean;
  isFirstResponse: boolean;
};

type Answer = {
  status: "attending" | "declined";
  attendingCount: number | null;
  guestNames: string | null;
  noteToHost: string | null;
};

/** Clamps the submitted values to what this invitation allows. */
export function normalizeAnswer(
  input: ShowerRsvpInput,
  maxGuests: number,
): Answer {
  const attending = input.attending === "yes";
  const count = attending
    ? Math.min(Math.max(input.attendingCount ?? 1, 1), Math.max(maxGuests, 1))
    : null;

  return {
    status: attending ? "attending" : "declined",
    attendingCount: count,
    // Extra names only make sense when more than one person is coming.
    guestNames: attending && count !== null && count > 1 && input.guestNames
      ? input.guestNames
      : null,
    noteToHost: input.noteToHost || null,
  };
}

/**
 * Saves a response and its activity row in one transaction. Submitting again
 * replaces the previous answer.
 */
export async function saveShowerResponse(
  inviteeId: number,
  input: ShowerRsvpInput,
  context: SaveResponseContext,
): Promise<SaveResponseResult | null> {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(showerInvitees)
      .where(eq(showerInvitees.id, inviteeId))
      .for("update")
      .limit(1);

    if (!existing) {
      return null;
    }

    const answer = normalizeAnswer(input, existing.maxGuests);
    const isFirstResponse = existing.respondedAt === null;
    const changed =
      existing.status !== answer.status ||
      (existing.attendingCount ?? null) !== answer.attendingCount ||
      (existing.guestNames ?? null) !== answer.guestNames ||
      (existing.noteToHost ?? null) !== answer.noteToHost;

    if (!changed && !isFirstResponse) {
      return { invitee: existing, changed: false, isFirstResponse: false };
    }

    const [invitee] = await tx
      .update(showerInvitees)
      .set({
        ...answer,
        respondedAt: sql`coalesce(${showerInvitees.respondedAt}, now())`,
        lastResponseAt: sql`now()`,
        updatedAt: sql`now()`,
      })
      .where(eq(showerInvitees.id, inviteeId))
      .returning();

    await tx.insert(showerActivity).values({
      inviteeId,
      type:
        context.actor === "admin"
          ? "admin_edit"
          : isFirstResponse
            ? "submit"
            : "update",
      ip: context.ip ?? null,
      userAgent: context.userAgent ?? null,
      metadata: {
        actor: context.actor,
        before: {
          status: existing.status,
          attendingCount: existing.attendingCount,
        },
        after: {
          status: answer.status,
          attendingCount: answer.attendingCount,
        },
      },
    });

    return { invitee, changed: true, isFirstResponse };
  });
}

/** Host action: return an invitee to Pending. */
export async function clearShowerResponse(inviteeId: number): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(showerInvitees)
      .set({
        status: "pending",
        attendingCount: null,
        guestNames: null,
        noteToHost: null,
        respondedAt: null,
        lastResponseAt: null,
        updatedAt: sql`now()`,
      })
      .where(eq(showerInvitees.id, inviteeId));

    await tx.insert(showerActivity).values({
      inviteeId,
      type: "admin_edit",
      metadata: { actor: "admin", cleared: true },
    });
  });
}
