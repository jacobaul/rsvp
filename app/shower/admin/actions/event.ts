"use server";

import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";

import { requireShowerAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import {
  showerEmailSends,
  showerEvent,
  showerInvitees,
} from "@/lib/db/schema";
import {
  deadlineFromDateInput,
  instantFromDateTimeInput,
  isValidTimeZone,
} from "@/lib/rsvp/time";
import { logShowerEvent } from "@/lib/shower/activity";
import { getShowerEvent } from "@/lib/shower/event";
import { MAX_REGISTRY_LINKS, showerEventSchema } from "@/lib/validation/shower";

import type { EventFormState } from "./event-state";

function text(formData: FormData, name: string): string {
  return String(formData.get(name) ?? "");
}

/** True once any guest has been invited, by email or by a link sent manually. */
async function anyoneInvited(): Promise<boolean> {
  const [sent] = await db
    .select({ id: showerEmailSends.id })
    .from(showerEmailSends)
    .where(
      and(
        eq(showerEmailSends.kind, "invite"),
        eq(showerEmailSends.status, "sent"),
      ),
    )
    .limit(1);

  if (sent) {
    return true;
  }

  const [shared] = await db
    .select({ id: showerInvitees.id })
    .from(showerInvitees)
    .where(sql`${showerInvitees.sharedManuallyAt} is not null`)
    .limit(1);

  return Boolean(shared);
}

export async function saveShowerEvent(
  _previous: EventFormState,
  formData: FormData,
): Promise<EventFormState> {
  await requireShowerAdmin();

  const labels = formData.getAll("registryLabel").map(String);
  const urls = formData.getAll("registryUrl").map(String);
  const registryLinks = labels
    .map((label, index) => ({ label: label.trim(), url: (urls[index] ?? "").trim() }))
    .filter((link) => link.label || link.url)
    .slice(0, MAX_REGISTRY_LINKS + 1);

  const parsed = showerEventSchema.safeParse({
    title: text(formData, "title"),
    hostNames: text(formData, "hostNames"),
    startsAt: text(formData, "startsAt"),
    endsAt: text(formData, "endsAt"),
    timezone: text(formData, "timezone"),
    venueName: text(formData, "venueName"),
    address: text(formData, "address"),
    mapUrl: text(formData, "mapUrl"),
    detailsNote: text(formData, "detailsNote"),
    rsvpOpen: formData.get("rsvpOpen") === "on",
    rsvpDeadline: text(formData, "rsvpDeadline"),
    registryLinks,
    registryInEmail: formData.get("registryInEmail") === "on",
    emailSubject: text(formData, "emailSubject"),
    emailMessage: text(formData, "emailMessage"),
    fromName: text(formData, "fromName"),
    replyTo: text(formData, "replyTo"),
    notifyEmails: text(formData, "notifyEmails"),
    accentColor: text(formData, "accentColor"),
    status: text(formData, "status") || "active",
  });

  const fieldErrors: Record<string, string> = {};

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      // Registry errors are reported once, against the group.
      const key = issue.path[0] === "registryLinks"
        ? "registryLinks"
        : issue.path.map(String).join(".");

      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }

    return {
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors,
    };
  }

  const data = parsed.data;

  if (!isValidTimeZone(data.timezone)) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors: { timezone: "Select a valid timezone." },
    };
  }

  const startsAt = data.startsAt
    ? instantFromDateTimeInput(data.startsAt, data.timezone)
    : null;
  const endsAt = data.endsAt
    ? instantFromDateTimeInput(data.endsAt, data.timezone)
    : null;

  if (data.startsAt && !startsAt) {
    fieldErrors.startsAt = "Enter a valid date and time.";
  }

  if (data.endsAt && !endsAt) {
    fieldErrors.endsAt = "Enter a valid date and time.";
  }

  if (endsAt && !startsAt) {
    fieldErrors.endsAt = "Enter a start time first.";
  }

  if (startsAt && endsAt && endsAt.getTime() <= startsAt.getTime()) {
    fieldErrors.endsAt = "End must be after start.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors,
    };
  }

  const existing = await getShowerEvent();

  const scheduleChanged =
    (existing.startsAt?.getTime() ?? null) !== (startsAt?.getTime() ?? null) ||
    (existing.endsAt?.getTime() ?? null) !== (endsAt?.getTime() ?? null) ||
    existing.venueName !== data.venueName ||
    existing.address !== data.address;
  const newlyCancelled =
    existing.status !== "cancelled" && data.status === "cancelled";
  const statusChanged = existing.status !== data.status;

  await db
    .update(showerEvent)
    .set({
      title: data.title,
      hostNames: data.hostNames,
      startsAt,
      endsAt,
      timezone: data.timezone,
      venueName: data.venueName,
      address: data.address,
      mapUrl: data.mapUrl || null,
      detailsNote: data.detailsNote || null,
      rsvpOpen: data.rsvpOpen,
      rsvpDeadline: data.rsvpDeadline
        ? deadlineFromDateInput(data.rsvpDeadline, data.timezone)
        : null,
      registryLinks: data.registryLinks,
      registryInEmail: data.registryInEmail,
      emailSubject: data.emailSubject,
      emailMessage: data.emailMessage,
      fromName: data.fromName,
      replyTo: data.replyTo.length > 0 ? data.replyTo.join(", ") : null,
      notifyEmails: data.notifyEmails,
      accentColor: data.accentColor.toLowerCase(),
      status: data.status,
      // Calendar clients only replace an entry when the sequence increases.
      ...(scheduleChanged || statusChanged
        ? { icsSequence: sql`${showerEvent.icsSequence} + 1` }
        : {}),
      updatedAt: sql`now()`,
    })
    .where(eq(showerEvent.id, 1));

  await logShowerEvent({
    type: "admin_edit",
    metadata: { target: "event", scheduleChanged, statusChanged },
  });

  revalidatePath("/shower/admin", "layout");

  let prompt: EventFormState["prompt"];

  if ((scheduleChanged || newlyCancelled) && (await anyoneInvited())) {
    prompt = newlyCancelled ? "cancellation" : "update";
  }

  return { status: "saved", message: "Event saved.", prompt };
}
