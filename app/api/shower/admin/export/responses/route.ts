import type { NextRequest } from "next/server";

import { csvResponse, toCsv } from "@/lib/rsvp/csv";
import { guardShowerAdminRoute } from "@/lib/shower/api-auth";
import { listInviteeRows } from "@/lib/shower/invitees";
import { FUNNEL_LABELS } from "@/lib/shower/recipients";

const FILTERS = ["attending", "declined", "pending"] as const;

/**
 * One row per invitee. Accepts the same `?filter=` values as the responses
 * page. Guest-written text goes through the shared CSV escaping, so a note
 * starting with "=" cannot run as a spreadsheet formula.
 */
export async function GET(request: NextRequest) {
  const denied = await guardShowerAdminRoute();

  if (denied) {
    return denied;
  }

  const requested = request.nextUrl.searchParams.get("filter");
  const filter = FILTERS.find((entry) => entry === requested) ?? "all";
  const rows = (await listInviteeRows()).filter(
    (row) => filter === "all" || row.status === filter,
  );

  const csv = toCsv(
    [
      "name",
      "email",
      "phone",
      "response",
      "attending_count",
      "additional_guests",
      "note_to_host",
      "headcount_allowed",
      "status",
      "bounced",
      "opted_out",
      "responded_at",
      "last_response_at",
    ],
    rows.map((row) => [
      row.name,
      row.email ?? "",
      row.phone ?? "",
      row.status === "attending"
        ? "attending"
        : row.status === "declined"
          ? "not attending"
          : "pending",
      row.status === "attending" ? (row.attendingCount ?? 1) : 0,
      row.guestNames ?? "",
      row.noteToHost ?? "",
      row.maxGuests,
      FUNNEL_LABELS[row.stage],
      row.bouncedAt ? "yes" : "no",
      row.emailOptOut ? "yes" : "no",
      row.respondedAt?.toISOString() ?? "",
      row.lastResponseAt?.toISOString() ?? "",
    ]),
  );

  const stamp = new Date().toISOString().slice(0, 10);
  const suffix = filter === "all" ? "" : `-${filter}`;

  return csvResponse(csv, `shower-responses${suffix}-${stamp}.csv`);
}
