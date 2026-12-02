import Link from "next/link";

import {
  Card,
  EmptyState,
  PageHeading,
  StatTile,
  secondaryButtonClass,
} from "@/app/admin/components/ui";
import { requireShowerAdmin } from "@/lib/auth/dal";
import {
  SHOWER_ACTIVITY_LABELS,
  listRecentShowerActivity,
} from "@/lib/shower/activity";
import { getShowerEvent, rsvpState } from "@/lib/shower/event";
import {
  formatLongDate,
  formatStamp,
  formatTimeRange,
} from "@/lib/shower/format";
import { computeStats, listInviteeRows } from "@/lib/shower/invitees";
import { smtpConfigWarning } from "@/lib/shower/mailer";
import { NO_ACTIVITY_DAYS, hasNoActivity } from "@/lib/shower/recipients";
import { listUnknownSends } from "@/lib/shower/sends";

const sectionHeading = "mb-3 text-sm uppercase tracking-[0.25em] text-muted";

const RSVP_STATE_LABELS = {
  open: "RSVP open",
  not_open: "RSVP not open",
  closed: "RSVP closed",
  cancelled: "Event cancelled",
} as const;

export default async function ShowerDashboard() {
  await requireShowerAdmin();

  const event = await getShowerEvent();
  const [rows, activity, unknown] = await Promise.all([
    listInviteeRows(),
    listRecentShowerActivity(20),
    listUnknownSends(),
  ]);

  const smtpWarning = smtpConfigWarning();
  const now = new Date();
  const stats = computeStats(rows, now);
  const bounced = rows.filter((row) => row.bouncedAt);
  const quiet = rows.filter((row) => hasNoActivity(row, now));
  const actionRequired = bounced.length + unknown.length;

  // What still has to be filled in before an invitation can go out.
  const setup: { label: string; href: string }[] = [];

  if (!event.title.trim() || !event.startsAt) {
    setup.push({ label: "Event title and date", href: "/shower/admin/event" });
  }

  if (!event.emailSubject.trim()) {
    setup.push({ label: "Email subject", href: "/shower/admin/event" });
  }

  if (rows.length === 0) {
    setup.push({ label: "Invitees", href: "/shower/admin/guests" });
  }

  const when = event.startsAt
    ? `${formatLongDate(event.startsAt, event.timezone)}, ${formatTimeRange(
        event.startsAt,
        event.endsAt,
        event.timezone,
      )}`
    : "Date not set";

  return (
    <div className="flex flex-col gap-8">
      <PageHeading
        title={event.title.trim() || "Dashboard"}
        description={`${when}. ${RSVP_STATE_LABELS[rsvpState(event, now)]}.`}
        actions={
          <Link href="/shower/admin/send" className={secondaryButtonClass}>
            Send
          </Link>
        }
      />

      {smtpWarning ? (
        <div className="border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {smtpWarning}
        </div>
      ) : null}

      {setup.length > 0 ? (
        <Card>
          <h2 className={sectionHeading}>Setup incomplete</h2>
          <ul className="flex flex-col gap-1 text-sm">
            {setup.map((item) => (
              <li key={item.label}>
                <Link
                  href={item.href}
                  className="text-accent-strong underline underline-offset-4"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <section>
        <h2 className={sectionHeading}>Responses</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <StatTile label="Invited" value={stats.invited} />
          <StatTile
            label="Attending"
            value={stats.attendingPeople}
            hint={`${stats.attendingInvites} invitation${
              stats.attendingInvites === 1 ? "" : "s"
            }`}
          />
          <StatTile label="Not attending" value={stats.declined} />
          <StatTile label="Pending" value={stats.pending} />
          <StatTile
            label="Action required"
            value={actionRequired}
            hint={stats.notSent > 0 ? `${stats.notSent} not sent` : undefined}
          />
        </div>
      </section>

      {actionRequired > 0 ? (
        <section>
          <h2 className={sectionHeading}>Action required</h2>
          <ul className="border border-accent/25 bg-card text-sm">
            {bounced.map((row) => (
              <li
                key={`bounce-${row.id}`}
                className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-b border-accent/15 px-4 py-2 last:border-0"
              >
                <Link
                  href={`/shower/admin/guests/${row.id}`}
                  className="text-accent-strong underline underline-offset-4"
                >
                  {row.name}
                </Link>
                <span className="text-red-800">
                  {`Bounced: ${row.email ?? "no address"}`}
                </span>
              </li>
            ))}
            {unknown.map(({ send, inviteeName }) => (
              <li
                key={`unknown-${send.id}`}
                className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-b border-accent/15 px-4 py-2 last:border-0"
              >
                <Link
                  href={`/shower/admin/send/${send.batchId}`}
                  className="text-accent-strong underline underline-offset-4"
                >
                  {inviteeName ?? send.toAddress}
                </Link>
                <span className="text-amber-900">
                  Send interrupted. Delivery not confirmed.
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {quiet.length > 0 ? (
        <section>
          <h2 className={sectionHeading}>{`No activity (${quiet.length})`}</h2>
          <p className="mb-3 text-sm text-muted">
            {`Sent over ${NO_ACTIVITY_DAYS} days ago. Not opened, not viewed.`}
          </p>
          <ul className="border border-accent/25 bg-card text-sm">
            {quiet.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-b border-accent/15 px-4 py-2 last:border-0"
              >
                <Link
                  href={`/shower/admin/guests/${row.id}`}
                  className="text-accent-strong underline underline-offset-4"
                >
                  {row.name}
                </Link>
                <span className="text-xs text-muted">
                  {`Sent ${formatStamp(row.inviteSentAt, event.timezone)}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <h2 className={sectionHeading}>Recent activity</h2>
        {activity.length === 0 ? (
          <EmptyState>No activity.</EmptyState>
        ) : (
          <ul className="border border-accent/25 bg-card text-sm">
            {activity.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-b border-accent/15 px-4 py-2 last:border-0"
              >
                <span>
                  <span className="text-foreground">
                    {SHOWER_ACTIVITY_LABELS[entry.type] ?? entry.type}
                  </span>
                  {entry.inviteeId && entry.inviteeName ? (
                    <>
                      {" · "}
                      <Link
                        href={`/shower/admin/guests/${entry.inviteeId}`}
                        className="text-accent-strong underline underline-offset-4"
                      >
                        {entry.inviteeName}
                      </Link>
                    </>
                  ) : null}
                </span>
                <span className="text-xs text-muted">
                  {formatStamp(entry.occurredAt, event.timezone)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
