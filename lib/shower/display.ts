import type { ShowerEvent, ShowerInviteeStatus } from "@/lib/db/schema";

import { formatShortDate, formatTime } from "./format";
import type { FunnelStage } from "./recipients";

/** Small display helpers shared by the shower admin screens. */

export function responseLabel(invitee: {
  status: ShowerInviteeStatus;
  attendingCount: number | null;
}): string {
  if (invitee.status === "attending") {
    const count = invitee.attendingCount ?? 1;

    return count > 1 ? `Attending (${count})` : "Attending";
  }

  if (invitee.status === "declined") {
    return "Not attending";
  }

  return "Pending";
}

export function responseTone(status: ShowerInviteeStatus): string {
  if (status === "attending") {
    return "responded";
  }

  return status === "declined" ? "declined" : "neutral";
}

export const FUNNEL_TONES: Record<FunnelStage, string> = {
  not_sent: "not_viewed",
  sent: "neutral",
  opened: "viewed",
  viewed: "viewed",
  responded: "responded",
};

/** Plain text for pasting into a text message. */
export function shareMessage(
  event: Pick<ShowerEvent, "title" | "startsAt" | "timezone">,
  link: string,
): string {
  const parts = [event.title.trim()];

  if (event.startsAt) {
    parts.push(
      formatShortDate(event.startsAt, event.timezone),
      formatTime(event.startsAt, event.timezone),
    );
  }

  const lead = parts.filter(Boolean).join(", ");

  return lead ? `${lead}. Details and RSVP: ${link}` : `Details and RSVP: ${link}`;
}
