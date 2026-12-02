"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";

import { isShowerAdmin } from "@/lib/auth/dal";
import { RATE_LIMITS, rateLimit } from "@/lib/auth/rate-limit";
import { getRequestContext, rateLimitKey } from "@/lib/rsvp/request-context";
import { logShowerEvent, recordShowerView } from "@/lib/shower/activity";
import { getShowerEvent, rsvpState } from "@/lib/shower/event";
import { getInviteeByToken, setOptOut } from "@/lib/shower/invitees";
import { sendHostNotice } from "@/lib/shower/notify";
import { saveShowerResponse } from "@/lib/shower/responses";
import { showerRsvpSchema } from "@/lib/validation/shower";

import type { ShowerRsvpState } from "./form-state";

export async function submitShowerRsvp(
  _previous: ShowerRsvpState,
  formData: FormData,
): Promise<ShowerRsvpState> {
  const { ip, userAgent } = await getRequestContext();
  const limit = rateLimit(
    rateLimitKey("shower-rsvp", ip),
    RATE_LIMITS.rsvpSubmit.limit,
    RATE_LIMITS.rsvpSubmit.windowMs,
  );

  if (!limit.allowed) {
    return {
      status: "error",
      message: "Too many submissions. Try again in a few minutes.",
    };
  }

  // The hidden field is not trusted; the token is looked up again here.
  const invitee = await getInviteeByToken(String(formData.get("token") ?? ""));

  if (!invitee) {
    return { status: "error", message: "Invitation not found." };
  }

  const parsed = showerRsvpSchema.safeParse({
    attending: formData.get("attending") ?? undefined,
    attendingCount: formData.get("attendingCount") ?? undefined,
    guestNames: String(formData.get("guestNames") ?? ""),
    noteToHost: String(formData.get("noteToHost") ?? ""),
  });

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};

    for (const issue of parsed.error.issues) {
      const key = issue.path.map(String).join(".");

      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }

    return {
      status: "error",
      message: fieldErrors.attending ?? "Check the highlighted fields.",
      fieldErrors,
    };
  }

  const event = await getShowerEvent();
  const state = rsvpState(event);

  if (state !== "open") {
    return {
      status: "error",
      message:
        state === "cancelled"
          ? "Event cancelled."
          : state === "closed"
            ? "RSVP closed."
            : "RSVP not open.",
    };
  }

  const result = await saveShowerResponse(invitee.id, parsed.data, {
    actor: "guest",
    ip,
    userAgent,
  });

  if (!result) {
    return { status: "error", message: "Invitation not found." };
  }

  if (result.changed) {
    after(() => sendHostNotice(result.invitee, result.isFirstResponse));
  }

  revalidatePath(`/shower/${invitee.token}`);

  return { status: "success", message: "Response saved." };
}

/**
 * Called by a script on the guest page, not by the page render, so link
 * scanners that fetch the URL without running JavaScript are not counted.
 */
export async function reportShowerView(token: string): Promise<void> {
  if (typeof token !== "string") {
    return;
  }

  // The host's own previews do not count.
  if (await isShowerAdmin()) {
    return;
  }

  const invitee = await getInviteeByToken(token);

  if (!invitee) {
    return;
  }

  const { ip, userAgent } = await getRequestContext();

  await recordShowerView({ inviteeId: invitee.id, ip, userAgent });
}

export async function setEmailPreference(formData: FormData): Promise<void> {
  const invitee = await getInviteeByToken(String(formData.get("token") ?? ""));

  if (!invitee) {
    return;
  }

  const optOut = formData.get("optOut") === "1";

  if (invitee.emailOptOut !== optOut) {
    const { ip, userAgent } = await getRequestContext();

    await setOptOut(invitee.id, optOut);
    await logShowerEvent({
      inviteeId: invitee.id,
      type: "opt_out",
      ip,
      userAgent,
      metadata: { optOut, via: "page" },
    });
  }

  revalidatePath(`/shower/${invitee.token}/unsubscribe`);
}
