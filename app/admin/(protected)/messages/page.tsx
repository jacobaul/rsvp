import Link from "next/link";

import { requireAdmin } from "@/lib/auth/dal";
import { formatCode } from "@/lib/rsvp/codes";
import { guestDisplayName, listParties } from "@/lib/rsvp/queries";

import { EmptyState, PageHeading, formatDateTime } from "../../components/ui";

/**
 * Every guest message in one table, newest response first. Messages belong
 * to the party, not a guest, so this is one row per party that left one.
 */
export default async function MessagesPage() {
  await requireAdmin();

  const parties = await listParties({
    sort: "last_response",
    direction: "desc",
  });

  const rows = parties
    .map((party) => ({
      partyId: party.id,
      partyName: party.name,
      code: formatCode(party.code),
      guests: party.guests.map(guestDisplayName).join(", "),
      message: party.guestMessage?.trim() ?? "",
      lastResponseAt: party.lastResponseAt,
    }))
    .filter((row) => row.message !== "");

  return (
    <div className="flex flex-col gap-6">
      <PageHeading
        title="Messages"
        description={`${rows.length} message${rows.length === 1 ? "" : "s"} from guests.`}
      />

      {rows.length === 0 ? (
        <EmptyState>No guests have left a message yet.</EmptyState>
      ) : (
        <div className="overflow-x-auto border border-accent/25">
          <table className="w-full min-w-[48rem] border-collapse bg-card text-sm">
            <thead>
              <tr className="border-b border-accent/25 text-left">
                {["Party", "Guests", "Message", "Updated"].map((label) => (
                  <th
                    key={label}
                    scope="col"
                    className="px-3 py-3 text-xs uppercase tracking-[0.15em] text-muted"
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.partyId}
                  className="border-b border-accent/15 align-top last:border-0"
                >
                  <td className="px-3 py-3">
                    <Link
                      href={`/admin/parties/${row.partyId}`}
                      className="text-accent-strong underline underline-offset-4"
                    >
                      {row.partyName}
                    </Link>
                    <div className="font-mono text-xs text-muted">
                      {row.code}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-muted">{row.guests || "—"}</td>
                  <td className="w-1/2 px-3 py-3 whitespace-pre-wrap break-words text-foreground">
                    {row.message}
                  </td>
                  <td className="px-3 py-3 text-xs whitespace-nowrap text-muted">
                    {formatDateTime(row.lastResponseAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
