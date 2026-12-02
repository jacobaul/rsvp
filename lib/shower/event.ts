import "server-only";

import { cache } from "react";
import { eq } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  showerAssets,
  showerEvent,
  type ShowerBlastKind,
  type ShowerEvent,
} from "@/lib/db/schema";
import { getSettings, resolveSiteUrl } from "@/lib/rsvp/settings";

import type { TemplateCard } from "./email-template";

/**
 * Reads the single event row, creating it on first call. Memoized per request.
 */
export const getShowerEvent = cache(async (): Promise<ShowerEvent> => {
  const existing = await db
    .select()
    .from(showerEvent)
    .where(eq(showerEvent.id, 1))
    .limit(1);

  if (existing[0]) {
    return existing[0];
  }

  const [created] = await db
    .insert(showerEvent)
    .values({ id: 1 })
    .onConflictDoNothing()
    .returning();

  if (created) {
    return created;
  }

  // Another request inserted it between the select and the insert.
  const [row] = await db
    .select()
    .from(showerEvent)
    .where(eq(showerEvent.id, 1))
    .limit(1);

  return row;
});

export type CardMeta = TemplateCard & {
  id: number;
  contentType: string;
  byteSize: number;
};

/** Card metadata only; the image bytes are never loaded for a page render. */
export async function getCardMeta(
  event: Pick<ShowerEvent, "cardAssetId">,
): Promise<CardMeta | null> {
  if (!event.cardAssetId) {
    return null;
  }

  const [row] = await db
    .select({
      id: showerAssets.id,
      sha256: showerAssets.sha256,
      width: showerAssets.width,
      height: showerAssets.height,
      contentType: showerAssets.contentType,
      byteSize: showerAssets.byteSize,
    })
    .from(showerAssets)
    .where(eq(showerAssets.id, event.cardAssetId))
    .limit(1);

  return row ?? null;
}

/** Origin used in every emailed link. Shared with the wedding's QR codes. */
export async function getShowerBaseUrl(): Promise<string> {
  return resolveSiteUrl(await getSettings());
}

export type RsvpState = "cancelled" | "not_open" | "closed" | "open";

export function rsvpState(
  event: Pick<ShowerEvent, "status" | "rsvpOpen" | "rsvpDeadline">,
  now: Date = new Date(),
): RsvpState {
  if (event.status === "cancelled") {
    return "cancelled";
  }

  if (!event.rsvpOpen) {
    return "not_open";
  }

  if (event.rsvpDeadline && now > event.rsvpDeadline) {
    return "closed";
  }

  return "open";
}

/**
 * What must be fixed before a blast of this kind can go out. Empty means
 * ready. These strings are shown to the host in place of the send button.
 */
export function sendBlockers(input: {
  kind: ShowerBlastKind;
  event: ShowerEvent;
  baseUrl: string;
  smtpReady: boolean;
  recipientCount: number;
  note: string;
}): string[] {
  const { kind, event } = input;
  const blockers: string[] = [];

  if (!input.smtpReady) {
    blockers.push("SMTP is not configured");
  }

  if (!/^https?:\/\//.test(input.baseUrl)) {
    blockers.push("Site URL is not set");
  }

  if (!event.title.trim()) {
    blockers.push("Event title is required");
  }

  if (kind !== "cancellation") {
    if (!event.emailSubject.trim()) {
      blockers.push("Subject is required");
    }

    if (!event.startsAt) {
      blockers.push("Event date is required");
    }

    if (event.status === "cancelled") {
      blockers.push("Event is cancelled");
    }
  }

  if (kind === "cancellation" && event.status !== "cancelled") {
    blockers.push("Event status is not Cancelled");
  }

  if (kind === "update" && !input.note.trim()) {
    blockers.push("What-changed note is required");
  }

  if (input.recipientCount === 0) {
    blockers.push("No recipients");
  }

  return blockers;
}
