import Link from "next/link";

import {
  Badge,
  Card,
  EmptyState,
  PageHeading,
} from "@/app/admin/components/ui";
import { requireShowerAdmin } from "@/lib/auth/dal";
import { SHOWER_BLAST_KINDS, type ShowerBlastKind } from "@/lib/db/schema";
import { sendBlockers } from "@/lib/shower/event";
import { formatStamp } from "@/lib/shower/format";
import { listInviteeRows } from "@/lib/shower/invitees";
import { smtpConfigWarning, smtpConfigured } from "@/lib/shower/mailer";
import {
  REMINDER_WARNING_DAYS,
  selectRecipients,
} from "@/lib/shower/recipients";
import {
  BLAST_KIND_LABELS,
  getActiveBatchId,
  listBatches,
  loadComposeContext,
} from "@/lib/shower/sends";

import { SendComposer } from "./SendComposer";

const sectionHeading = "mb-4 text-sm uppercase tracking-[0.25em] text-muted";

const KIND_HELP: Record<ShowerBlastKind, string> = {
  invite: "Has email, invitation not sent",
  reminder: "Invited, no response",
  update: "Invited, attending or no response",
  cancellation: "Invited, attending or no response",
};

export default async function ShowerSendPage({
  searchParams,
}: PageProps<"/shower/admin/send">) {
  await requireShowerAdmin();

  const params = await searchParams;
  const kind: ShowerBlastKind =
    SHOWER_BLAST_KINDS.find((entry) => entry === params.kind) ?? "invite";
  const allowsDeclined = kind === "update" || kind === "cancellation";
  const includeDeclined = allowsDeclined && params.declined === "1";

  const [context, invitees, batches, activeBatchId] = await Promise.all([
    loadComposeContext(),
    listInviteeRows(),
    listBatches(),
    getActiveBatchId(),
  ]);

  const selection = selectRecipients(kind, invitees, { includeDeclined });
  const zone = context.event.timezone;

  // The note requirement is checked live in the composer as it is typed.
  const blockers = sendBlockers({
    kind,
    event: context.event,
    baseUrl: context.baseUrl,
    smtpReady: smtpConfigured(),
    recipientCount: selection.recipients.length,
    note: "-",
  });

  const kindHref = (value: ShowerBlastKind) =>
    value === "invite" ? "/shower/admin/send" : `/shower/admin/send?kind=${value}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeading title="Send" />

      {smtpConfigured() && smtpConfigWarning() ? (
        <div className="border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {smtpConfigWarning()}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Message type">
        {SHOWER_BLAST_KINDS.map((entry) => (
          <Link
            key={entry}
            href={kindHref(entry)}
            role="tab"
            aria-selected={kind === entry}
            className={
              kind === entry
                ? "border border-accent bg-accent px-4 py-2 text-xs font-semibold uppercase tracking-[0.15em] text-white"
                : "border border-accent/30 px-4 py-2 text-xs uppercase tracking-[0.15em] text-muted transition hover:border-accent hover:text-foreground"
            }
          >
            {BLAST_KIND_LABELS[entry]}
          </Link>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          <SendComposer
            // A different kind or recipient set starts from a clean form.
            key={`${kind}-${includeDeclined}`}
            kind={kind}
            kindLabel={BLAST_KIND_LABELS[kind]}
            recipients={selection.recipients.map((recipient) => ({
              id: recipient.id,
              name: recipient.name,
              email: recipient.email ?? "",
            }))}
            blockers={blockers}
            notices={
              !context.card && kind !== "cancellation" ? ["No card image"] : []
            }
            includeDeclined={includeDeclined}
            sendingInProgress={activeBatchId !== null}
          />
        </div>

        <div className="flex flex-col gap-6">
          <Card>
            <h2 className={sectionHeading}>
              {`Recipients (${selection.recipients.length})`}
            </h2>
            <p className="mb-3 text-xs text-muted">{KIND_HELP[kind]}</p>

            {allowsDeclined ? (
              <p className="mb-3 text-sm">
                <Link
                  href={
                    includeDeclined
                      ? `/shower/admin/send?kind=${kind}`
                      : `/shower/admin/send?kind=${kind}&declined=1`
                  }
                  className="text-accent-strong underline underline-offset-4"
                >
                  {includeDeclined
                    ? "Exclude guests not attending"
                    : "Include guests not attending"}
                </Link>
              </p>
            ) : null}

            {kind === "reminder" && selection.recentlyReminded > 0 ? (
              <p className="mb-3 border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {`${selection.recentlyReminded} recipient${
                  selection.recentlyReminded === 1 ? " was" : "s were"
                } reminded in the last ${REMINDER_WARNING_DAYS} days.`}
              </p>
            ) : null}

            {selection.recipients.length === 0 ? (
              <p className="text-sm text-muted">No recipients.</p>
            ) : (
              <ul className="max-h-72 overflow-y-auto text-sm">
                {selection.recipients.map((recipient) => (
                  <li
                    key={recipient.id}
                    className="border-b border-accent/15 py-1.5 last:border-0"
                  >
                    <span className="block text-foreground">{recipient.name}</span>
                    <span className="block break-all text-xs text-muted">
                      {recipient.email}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {selection.excluded.length > 0 ? (
            <Card>
              <h2 className={sectionHeading}>
                {`Excluded (${selection.excluded.length})`}
              </h2>
              <ul className="max-h-72 overflow-y-auto text-sm">
                {selection.excluded.map(({ invitee, reason }) => (
                  <li
                    key={invitee.id}
                    className="flex items-start justify-between gap-3 border-b border-accent/15 py-1.5 last:border-0"
                  >
                    <Link
                      href={`/shower/admin/guests/${invitee.id}`}
                      className="text-foreground underline underline-offset-4"
                    >
                      {invitee.name}
                    </Link>
                    <span className="shrink-0 text-xs text-muted">{reason}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>

      <section>
        <h2 className={sectionHeading}>Past sends</h2>
        {batches.length === 0 ? (
          <EmptyState>No sends.</EmptyState>
        ) : (
          <div className="overflow-x-auto border border-accent/25">
            <table className="w-full min-w-[40rem] border-collapse bg-card text-sm">
              <thead>
                <tr className="border-b border-accent/25 text-left">
                  {["Type", "Started", "Sent", "Failed", "Status"].map((label) => (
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
                {batches.map((batch) => (
                  <tr key={batch.id} className="border-b border-accent/15 last:border-0">
                    <td className="px-3 py-3">
                      <Link
                        href={`/shower/admin/send/${batch.id}`}
                        className="text-accent-strong underline underline-offset-4"
                      >
                        {BLAST_KIND_LABELS[batch.kind]}
                      </Link>
                    </td>
                    <td className="px-3 py-3 text-xs text-muted">
                      {formatStamp(batch.createdAt, zone)}
                    </td>
                    <td className="px-3 py-3">
                      {`${batch.counts.sent} of ${batch.counts.total}`}
                    </td>
                    <td className="px-3 py-3">
                      {batch.counts.failed + batch.counts.unknown}
                    </td>
                    <td className="px-3 py-3">
                      <Badge
                        tone={
                          batch.active
                            ? "viewed"
                            : batch.counts.failed + batch.counts.unknown > 0
                              ? "declined"
                              : "responded"
                        }
                      >
                        {batch.active
                          ? "Sending"
                          : batch.counts.unknown > 0
                            ? "Review required"
                            : batch.counts.failed > 0
                              ? "Finished with failures"
                              : "Finished"}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
