import type { NextRequest } from "next/server";

import { getShowerBaseUrl, getShowerEvent } from "@/lib/shower/event";
import { buildIcs } from "@/lib/shower/ics";
import { getInviteeByToken } from "@/lib/shower/invitees";
import { guestPageUrl, locationLine } from "@/lib/shower/links";

/**
 * The calendar file sits behind the guest's token because it contains the
 * address. A cancelled event still returns a file, marked cancelled, so
 * re-importing it removes the entry.
 */
export async function GET(
  _request: NextRequest,
  context: RouteContext<"/shower/[token]/calendar.ics">,
) {
  const { token } = await context.params;
  const invitee = await getInviteeByToken(token);

  if (!invitee) {
    return new Response("Not found", { status: 404 });
  }

  const event = await getShowerEvent();

  if (!event.startsAt) {
    return new Response("Not found", { status: 404 });
  }

  const baseUrl = await getShowerBaseUrl();
  const pageUrl = guestPageUrl(baseUrl, invitee.token);
  let host = "shower.invalid";

  try {
    host = new URL(baseUrl).hostname;
  } catch {
    // No site URL configured; the UID only has to be stable.
  }

  const body = buildIcs({
    uid: `shower-event-1@${host}`,
    title: event.title.trim() || "Event",
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    location: locationLine(event.venueName, event.address),
    description: [event.detailsNote?.trim(), `Details and RSVP: ${pageUrl}`]
      .filter(Boolean)
      .join("\n\n"),
    url: pageUrl,
    sequence: event.icsSequence,
    cancelled: event.status === "cancelled",
  });

  return new Response(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="event.ics"',
      "Cache-Control": "private, no-store",
    },
  });
}
