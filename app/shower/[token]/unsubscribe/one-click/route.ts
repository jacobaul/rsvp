import { NextResponse, type NextRequest } from "next/server";

import { readIp } from "@/lib/rsvp/request-context";
import { logShowerEvent } from "@/lib/shower/activity";
import { getInviteeByToken, setOptOut } from "@/lib/shower/invitees";

/**
 * Target of the List-Unsubscribe header (RFC 8058). A mail client's
 * "unsubscribe" button POSTs here with no page shown to the guest.
 */
export async function POST(
  request: NextRequest,
  context: RouteContext<"/shower/[token]/unsubscribe/one-click">,
) {
  const { token } = await context.params;
  const invitee = await getInviteeByToken(token);

  // Same response whether or not the token exists.
  if (invitee && !invitee.emailOptOut) {
    await setOptOut(invitee.id, true);
    await logShowerEvent({
      inviteeId: invitee.id,
      type: "opt_out",
      ip: readIp(request.headers),
      userAgent: request.headers.get("user-agent"),
      metadata: { optOut: true, via: "one-click" },
    });
  }

  return new Response(null, { status: 204 });
}

/** A person following the header URL by hand gets the confirmation page. */
export async function GET(
  request: NextRequest,
  context: RouteContext<"/shower/[token]/unsubscribe/one-click">,
) {
  const { token } = await context.params;

  return NextResponse.redirect(
    new URL(`/shower/${encodeURIComponent(token)}/unsubscribe`, request.nextUrl),
  );
}
