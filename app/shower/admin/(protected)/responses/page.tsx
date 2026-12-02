import Link from "next/link";

import {
  Badge,
  EmptyState,
  PageHeading,
  StatTile,
  secondaryButtonClass,
} from "@/app/admin/components/ui";
import { requireShowerAdmin } from "@/lib/auth/dal";
import { responseLabel, responseTone } from "@/lib/shower/display";
import { getShowerEvent } from "@/lib/shower/event";
import { formatStamp } from "@/lib/shower/format";
import { computeStats, listInviteeRows } from "@/lib/shower/invitees";

const FILTERS = [
  { value: "all", label: "All" },
  { value: "attending", label: "Attending" },
  { value: "declined", label: "Not attending" },
  { value: "pending", label: "Pending" },
] as const;

type Filter = (typeof FILTERS)[number]["value"];

export default async function ShowerResponsesPage({
  searchParams,
}: PageProps<"/shower/admin/responses">) {
  await requireShowerAdmin();

  const params = await searchParams;
  const filter: Filter =
    FILTERS.find((entry) => entry.value === params.filter)?.value ?? "all";

  const [event, all] = await Promise.all([getShowerEvent(), listInviteeRows()]);
  const stats = computeStats(all);
  const rows = all.filter((row) => filter === "all" || row.status === filter);

  return (
    <div className="flex flex-col gap-6">
      <PageHeading
        title="Responses"
        actions={
          <a
            href={
              filter === "all"
                ? "/api/shower/admin/export/responses"
                : `/api/shower/admin/export/responses?filter=${filter}`
            }
            className={secondaryButtonClass}
          >
            Export CSV
          </a>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile
          label="Attending"
          value={stats.attendingPeople}
          hint={`${stats.attendingInvites} invitation${
            stats.attendingInvites === 1 ? "" : "s"
          }`}
        />
        <StatTile label="Not attending" value={stats.declined} />
        <StatTile label="Pending" value={stats.pending} />
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((entry) => (
          <Link
            key={entry.value}
            href={
              entry.value === "all"
                ? "/shower/admin/responses"
                : `/shower/admin/responses?filter=${entry.value}`
            }
            className={
              filter === entry.value
                ? "border border-accent bg-accent px-3 py-1 text-xs uppercase tracking-[0.15em] text-white"
                : "border border-accent/30 px-3 py-1 text-xs uppercase tracking-[0.15em] text-muted transition hover:border-accent hover:text-foreground"
            }
          >
            {entry.label}
          </Link>
        ))}
      </div>

      {all.length === 0 ? (
        <EmptyState>No invitees.</EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState>No invitees match.</EmptyState>
      ) : (
        <div className="overflow-x-auto border border-accent/25">
          <table className="w-full min-w-[52rem] border-collapse bg-card text-sm">
            <thead>
              <tr className="border-b border-accent/25 text-left">
                {[
                  "Name",
                  "Response",
                  "Additional guests",
                  "Note to host",
                  "Updated",
                ].map((label) => (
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
                  key={row.id}
                  className="border-b border-accent/15 align-top last:border-0"
                >
                  <td className="px-3 py-3">
                    <Link
                      href={`/shower/admin/guests/${row.id}`}
                      className="font-medium text-accent-strong underline underline-offset-4"
                    >
                      {row.name}
                    </Link>
                    {row.email ? (
                      <div className="break-all text-xs text-muted">{row.email}</div>
                    ) : null}
                  </td>
                  <td className="px-3 py-3">
                    <Badge tone={responseTone(row.status)}>
                      {responseLabel(row)}
                    </Badge>
                  </td>
                  <td className="px-3 py-3 text-muted">{row.guestNames || "—"}</td>
                  <td className="max-w-[24rem] whitespace-pre-wrap px-3 py-3 text-muted">
                    {row.noteToHost || "—"}
                  </td>
                  <td className="px-3 py-3 text-xs text-muted">
                    {formatStamp(row.lastResponseAt, event.timezone)}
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
