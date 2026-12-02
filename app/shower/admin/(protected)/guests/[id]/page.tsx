import Link from "next/link";
import { notFound } from "next/navigation";

import {
  Badge,
  Card,
  EmptyState,
  PageHeading,
  dangerButtonClass,
  inputClass,
  labelClass,
  secondaryButtonClass,
} from "@/app/admin/components/ui";
import { requireShowerAdmin } from "@/lib/auth/dal";
import { SHOWER_MAX_GUESTS } from "@/lib/db/schema";
import {
  SHOWER_ACTIVITY_LABELS,
  listInviteeActivity,
} from "@/lib/shower/activity";
import {
  FUNNEL_TONES,
  responseLabel,
  responseTone,
  shareMessage,
} from "@/lib/shower/display";
import { getShowerBaseUrl, getShowerEvent } from "@/lib/shower/event";
import { formatStamp } from "@/lib/shower/format";
import { getInviteeRow } from "@/lib/shower/invitees";
import { guestPageUrl } from "@/lib/shower/links";
import { FUNNEL_LABELS } from "@/lib/shower/recipients";
import {
  BLAST_KIND_LABELS,
  SEND_STATUS_LABELS,
  listInviteeSends,
} from "@/lib/shower/sends";

import {
  clearBounceAction,
  markBouncedAction,
  resumeEmailsAction,
  setSharedManuallyAction,
} from "../../../actions/guests";
import { CopyButton } from "../../../components/CopyButton";
import { InviteeForm } from "../InviteeForm";
import { AdminResponseForm } from "./AdminResponseForm";
import { DeleteInviteeButton } from "./DeleteInviteeButton";

const sectionHeading = "mb-4 text-sm uppercase tracking-[0.25em] text-muted";

const KIND_LABELS: Record<string, string> = {
  ...BLAST_KIND_LABELS,
  test: "Test",
  host_notice: "Host notification",
};

function sendTone(status: string): string {
  if (status === "sent") {
    return "responded";
  }

  if (status === "failed") {
    return "declined";
  }

  return status === "unknown" ? "viewed" : "neutral";
}

export default async function ShowerInviteePage({
  params,
}: PageProps<"/shower/admin/guests/[id]">) {
  await requireShowerAdmin();

  const { id } = await params;
  const invitee = await getInviteeRow(Number(id));

  if (!invitee) {
    notFound();
  }

  const [event, baseUrl, sends, activity] = await Promise.all([
    getShowerEvent(),
    getShowerBaseUrl(),
    listInviteeSends(invitee.id),
    listInviteeActivity(invitee.id, 50),
  ]);

  const link = guestPageUrl(baseUrl, invitee.token);
  const zone = event.timezone;

  return (
    <div className="flex flex-col gap-6">
      <PageHeading
        title={invitee.name}
        description={
          <span className="flex flex-wrap gap-2">
            <Badge tone={FUNNEL_TONES[invitee.stage]}>
              {FUNNEL_LABELS[invitee.stage]}
            </Badge>
            <Badge tone={responseTone(invitee.status)}>
              {responseLabel(invitee)}
            </Badge>
            {!invitee.email ? <Badge>Link only</Badge> : null}
            {invitee.bouncedAt ? <Badge tone="declined">Bounced</Badge> : null}
            {invitee.emailOptOut ? <Badge tone="viewed">Opted out</Badge> : null}
            {invitee.sharedManuallyAt ? <Badge>Sent manually</Badge> : null}
          </span>
        }
        actions={
          <Link href="/shower/admin/guests" className={secondaryButtonClass}>
            All guests
          </Link>
        }
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          <section>
            <h2 className={sectionHeading}>Details</h2>
            <InviteeForm
              values={{
                id: invitee.id,
                name: invitee.name,
                email: invitee.email ?? "",
                phone: invitee.phone ?? "",
                maxGuests: invitee.maxGuests,
                adminNotes: invitee.adminNotes ?? "",
              }}
              maxAllowed={SHOWER_MAX_GUESTS}
            />
          </section>

          <Card>
            <h2 className={sectionHeading}>Response</h2>
            <AdminResponseForm
              id={invitee.id}
              maxGuests={invitee.maxGuests}
              status={invitee.status}
              attendingCount={invitee.attendingCount}
              guestNames={invitee.guestNames ?? ""}
              noteToHost={invitee.noteToHost ?? ""}
            />
            <dl className="mt-5 grid grid-cols-[9rem_1fr] gap-y-1 border-t border-accent/20 pt-4 text-sm">
              <dt className="text-muted">First response</dt>
              <dd>{formatStamp(invitee.respondedAt, zone)}</dd>
              <dt className="text-muted">Last change</dt>
              <dd>{formatStamp(invitee.lastResponseAt, zone)}</dd>
            </dl>
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card>
            <h2 className={sectionHeading}>Invitation link</h2>
            <p className="break-all font-mono text-xs text-foreground">{link}</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <CopyButton
                value={link}
                label="Copy link"
                className={secondaryButtonClass}
              />
              <CopyButton
                value={shareMessage(event, link)}
                label="Copy message"
                className={secondaryButtonClass}
              />
              <a
                href={`/shower/${invitee.token}`}
                target="_blank"
                rel="noopener noreferrer"
                className={secondaryButtonClass}
              >
                Open guest page
              </a>
            </div>

            <form action={setSharedManuallyAction} className="mt-5 border-t border-accent/20 pt-4">
              <input type="hidden" name="id" value={invitee.id} />
              <input
                type="hidden"
                name="shared"
                value={invitee.sharedManuallyAt ? "0" : "1"}
              />
              <p className="mb-3 text-sm text-muted">
                {invitee.sharedManuallyAt
                  ? `Marked as sent ${formatStamp(invitee.sharedManuallyAt, zone)}.`
                  : "Link sent outside email"}
              </p>
              <button type="submit" className={secondaryButtonClass}>
                {invitee.sharedManuallyAt ? "Clear sent mark" : "Mark as sent"}
              </button>
            </form>
          </Card>

          <Card>
            <h2 className={sectionHeading}>Tracking</h2>
            <dl className="grid grid-cols-[9rem_1fr] gap-y-1 text-sm">
              <dt className="text-muted">Invitation sent</dt>
              <dd>{formatStamp(invitee.inviteSentAt, zone)}</dd>
              <dt
                className="text-muted"
                title="Approximate. Based on image loading"
              >
                Opened (approx.)
              </dt>
              <dd>
                {formatStamp(invitee.firstOpenedAt, zone)}
                {invitee.openCount > 1 ? ` (${invitee.openCount})` : ""}
              </dd>
              <dt className="text-muted">First viewed</dt>
              <dd>{formatStamp(invitee.firstViewedAt, zone)}</dd>
              <dt className="text-muted">Last viewed</dt>
              <dd>
                {formatStamp(invitee.lastViewedAt, zone)}
                {invitee.viewCount > 1 ? ` (${invitee.viewCount} views)` : ""}
              </dd>
            </dl>
          </Card>

          <Card>
            <h2 className={sectionHeading}>Email status</h2>

            {invitee.bouncedAt ? (
              <form action={clearBounceAction}>
                <input type="hidden" name="id" value={invitee.id} />
                <p className="text-sm text-red-800">
                  {`Bounced ${formatStamp(invitee.bouncedAt, zone)}.`}
                  {invitee.bounceNote ? ` ${invitee.bounceNote}` : ""}
                </p>
                <p className="mt-2 text-xs text-muted">
                  Excluded from all emails
                </p>
                <button type="submit" className={`${secondaryButtonClass} mt-3`}>
                  Clear bounce
                </button>
              </form>
            ) : invitee.email ? (
              <form action={markBouncedAction} className="flex flex-col gap-3">
                <input type="hidden" name="id" value={invitee.id} />
                <div>
                  <label htmlFor="bounceNote" className={labelClass}>
                    Bounce note
                  </label>
                  <input
                    id="bounceNote"
                    name="note"
                    maxLength={500}
                    className={`${inputClass} mt-1`}
                  />
                  <p className="mt-1 text-xs text-muted">
                    Optional
                  </p>
                </div>
                <div>
                  <button type="submit" className={dangerButtonClass}>
                    Mark bounced
                  </button>
                </div>
              </form>
            ) : (
              <p className="text-sm text-muted">No email address.</p>
            )}

            {invitee.emailOptOut ? (
              <form
                action={resumeEmailsAction}
                className="mt-5 border-t border-accent/20 pt-4"
              >
                <input type="hidden" name="id" value={invitee.id} />
                <p className="text-sm text-muted">
                  Opted out of event emails
                </p>
                <button type="submit" className={`${secondaryButtonClass} mt-3`}>
                  Resume emails
                </button>
              </form>
            ) : null}
          </Card>
        </div>
      </div>

      <section>
        <h2 className={sectionHeading}>Messages</h2>
        {sends.length === 0 ? (
          <EmptyState>No messages.</EmptyState>
        ) : (
          <div className="overflow-x-auto border border-accent/25">
            <table className="w-full min-w-[40rem] border-collapse bg-card text-sm">
              <thead>
                <tr className="border-b border-accent/25 text-left">
                  {["Type", "To", "Status", "Time", "Detail"].map((label) => (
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
                {sends.map((send) => (
                  <tr key={send.id} className="border-b border-accent/15 last:border-0">
                    <td className="px-3 py-3">
                      {send.batchId ? (
                        <Link
                          href={`/shower/admin/send/${send.batchId}`}
                          className="text-accent-strong underline underline-offset-4"
                        >
                          {KIND_LABELS[send.kind] ?? send.kind}
                        </Link>
                      ) : (
                        (KIND_LABELS[send.kind] ?? send.kind)
                      )}
                    </td>
                    <td className="px-3 py-3 text-muted">{send.toAddress}</td>
                    <td className="px-3 py-3">
                      <Badge tone={sendTone(send.status)}>
                        {SEND_STATUS_LABELS[send.status]}
                      </Badge>
                    </td>
                    <td className="px-3 py-3 text-xs text-muted">
                      {formatStamp(send.sentAt ?? send.queuedAt, zone)}
                    </td>
                    <td className="px-3 py-3 text-xs text-muted">
                      {send.error ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h2 className={sectionHeading}>Activity</h2>
        {activity.length === 0 ? (
          <EmptyState>No activity.</EmptyState>
        ) : (
          <ul className="border border-accent/25 bg-card text-sm">
            {activity.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-b border-accent/15 px-4 py-2 last:border-0"
              >
                <span className="text-foreground">
                  {SHOWER_ACTIVITY_LABELS[entry.type] ?? entry.type}
                </span>
                <span className="text-xs text-muted">
                  {formatStamp(entry.occurredAt, zone)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="border-t border-accent/20 pt-6">
        <DeleteInviteeButton id={invitee.id} name={invitee.name} />
      </section>
    </div>
  );
}
