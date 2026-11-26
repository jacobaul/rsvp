import type { NextRequest } from "next/server";

import { guardAdminRoute } from "@/lib/rsvp/api-auth";
import { formatCode } from "@/lib/rsvp/codes";
import { csvResponse, toCsv } from "@/lib/rsvp/csv";
import { listParties } from "@/lib/rsvp/queries";
import {
  matchesResponseFilter,
  parseResponseFilter,
} from "@/lib/rsvp/response-filters";
import { RSVP_STATUS_LABELS } from "@/lib/validation/rsvp";

/**
 * One row per guest: the shape the caterer and seating chart want.
 * Accepts the same `?filter=` values as the admin responses page.
 */
export async function GET(request: NextRequest) {
  const denied = await guardAdminRoute();

  if (denied) {
    return denied;
  }

  const filter = parseResponseFilter(
    request.nextUrl.searchParams.get("filter"),
  );
  const parties = await listParties({ sort: "name" });

  const rows = parties.flatMap((party) =>
    party.guests
      .filter((guest) => matchesResponseFilter(guest, filter))
      .map((guest) => [
        party.name,
        formatCode(party.code),
        guest.firstName,
        guest.lastName,
        guest.kind === "plus_one" ? "additional" : "named",
        RSVP_STATUS_LABELS[guest.rsvpStatus],
        guest.rsvpStatus === "both" || guest.rsvpStatus === "ceremony"
          ? "yes"
          : "no",
        guest.rsvpStatus === "both" || guest.rsvpStatus === "reception"
          ? "yes"
          : "no",
        guest.dietaryNotes ?? "",
        party.email ?? "",
        party.phone ?? "",
        party.lastResponseAt?.toISOString() ?? "",
      ]),
  );

  const csv = toCsv(
    [
      "party",
      "code",
      "first_name",
      "last_name",
      "guest_type",
      "response",
      "attending_ceremony",
      "attending_reception",
      "allergies_restrictions",
      "email",
      "phone",
      "last_response_at",
    ],
    rows,
  );

  const stamp = new Date().toISOString().slice(0, 10);

  const suffix = filter === "all" ? "" : `-${filter}`;

  return csvResponse(csv, `rsvp-responses${suffix}-${stamp}.csv`);
}
