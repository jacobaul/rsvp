import Link from "next/link";
import { notFound } from "next/navigation";

import {
  Badge,
  Card,
  PageHeading,
  buttonClass,
  dangerButtonClass,
  secondaryButtonClass,
} from "@/app/admin/components/ui";
import { requireShowerAdmin } from "@/lib/auth/dal";
import { getShowerEvent } from "@/lib/shower/event";
import { formatDuration, formatStamp } from "@/lib/shower/format";
import {
  BLAST_KIND_LABELS,
  SEND_INTERVAL_MS,
  SEND_STATUS_LABELS,
  getBatch,
} from "@/lib/shower/sends";

import {
  cancelRemainingAction,
  resolveUnknownAction,
  retryFailedAction,
} from "../../../actions/send";
import { AutoRefresh } from "./AutoRefresh";

function tone(status: string): string {
  if (status === "sent") {
    return "responded";
  }

  if (status === "failed") {
    return "declined";
  }

  return status === "queued" ? "neutral" : "viewed";
}

const smallButton =
  "border border-accent/40 px-2 py-1 text-xs font-semibold uppercase tracking-[0.1em] text-foreground transition hover:border-accent";

export default async function ShowerBatchPage({
  params,
}: PageProps<"/shower/admin/send/[batchId]">) {
  await requireShowerAdmin();

  const { batchId } = await params;
  const [batch, event] = await Promise.all([getBatch(batchId), getShowerEvent()]);

  if (!batch) {
    notFound();
  }

  const { counts } = batch;
  const zone = event.timezone;
  const done = counts.sent + counts.failed + counts.unknown;
  const percent = counts.total === 0 ? 100 : Math.round((done / counts.total) * 100);
  const remainingSeconds =
    (counts.queued * SEND_INTERVAL_MS) / 1000 + (counts.sending > 0 ? 2 : 0);

  const summary = batch.active
    ? `${counts.sent} of ${counts.total} sent`
    : counts.total === 0
      ? "No messages"
      : `Finished. ${counts.sent} of ${counts.total} sent`;

  return (
    <div className="flex flex-col gap-6">
      <AutoRefresh active={batch.active} />

      <PageHeading
        title={BLAST_KIND_LABELS[batch.kind]}
        description={`Started ${formatStamp(batch.createdAt, zone)}`}
        actions={
          <Link href="/shower/admin/send" className={secondaryButtonClass}>
            All sends
          </Link>
        }
      />

      <Card>
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <p
            role="status"
            aria-live="polite"
            className="font-[family-name:var(--font-display)] text-3xl text-foreground"
          >
            {summary}
          </p>
          <p className="text-sm text-muted">
            {batch.active
              ? `Estimated remaining: ${formatDuration(remainingSeconds)}`
              : null}
          </p>
        </div>

        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={counts.total}
          aria-valuenow={done}
          aria-label="Messages processed"
          className="mt-4 h-3 w-full overflow-hidden border border-accent/30 bg-background"
        >
          <div
            className="h-full bg-accent transition-[width] duration-500"
            style={{ width: `${percent}%` }}
          />
        </div>

        <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 text-sm">
          {(
            [
              ["Queued", counts.queued],
              ["Sending", counts.sending],
              ["Sent", counts.sent],
              ["Failed", counts.failed],
              ["Unknown", counts.unknown],
            ] as const
          )
            .filter(([label, value]) => value > 0 || label === "Sent" || label === "Failed")
            .map(([label, value]) => (
              <div key={label} className="flex items-baseline gap-2">
                <dt className="text-xs uppercase tracking-[0.15em] text-muted">
                  {label}
                </dt>
                <dd
                  className={
                    label === "Failed" && value > 0
                      ? "font-semibold text-red-800"
                      : "font-semibold text-foreground"
                  }
                >
                  {value}
                </dd>
              </div>
            ))}
        </dl>

        {batch.active ? (
          <p className="mt-4 text-xs text-muted">
            Sending continues if this page is closed
          </p>
        ) : null}

        <div className="mt-5 flex flex-wrap gap-3">
          {counts.queued > 0 ? (
            <form action={cancelRemainingAction}>
              <input type="hidden" name="batchId" value={batch.id} />
              <button type="submit" className={dangerButtonClass}>
                {`Cancel remaining (${counts.queued})`}
              </button>
            </form>
          ) : null}

          {!batch.active && counts.failed > 0 ? (
            <form action={retryFailedAction}>
              <input type="hidden" name="batchId" value={batch.id} />
              <button type="submit" className={buttonClass}>
                {`Retry failed (${counts.failed})`}
              </button>
            </form>
          ) : null}
        </div>
      </Card>

      {counts.unknown > 0 ? (
        <div className="border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {`${counts.unknown} message${counts.unknown === 1 ? "" : "s"} interrupted by restart. Delivery not confirmed.`}
        </div>
      ) : null}

      <Card>
        <h2 className="mb-3 text-sm uppercase tracking-[0.25em] text-muted">
          Message
        </h2>
        <dl className="grid grid-cols-[6rem_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-xs uppercase tracking-[0.15em] text-muted">Subject</dt>
          <dd className="break-words text-foreground">{batch.subject}</dd>
          {batch.note ? (
            <>
              <dt className="text-xs uppercase tracking-[0.15em] text-muted">Note</dt>
              <dd className="whitespace-pre-wrap break-words text-foreground">
                {batch.note}
              </dd>
            </>
          ) : null}
        </dl>
      </Card>

      <div className="overflow-x-auto border border-accent/25">
        <table className="w-full min-w-[44rem] border-collapse bg-card text-sm">
          <thead>
            <tr className="border-b border-accent/25 text-left">
              {["Recipient", "Email", "Status", "Time", "Detail"].map((label) => (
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
            {batch.sends.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-muted">
                  No messages.
                </td>
              </tr>
            ) : null}
            {batch.sends.map((send) => (
              <tr
                key={send.id}
                className="border-b border-accent/15 align-top last:border-0"
              >
                <td className="px-3 py-3">
                  {send.inviteeId ? (
                    <Link
                      href={`/shower/admin/guests/${send.inviteeId}`}
                      className="text-accent-strong underline underline-offset-4"
                    >
                      {send.inviteeName ?? "Invitee"}
                    </Link>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="px-3 py-3 break-all text-muted">{send.toAddress}</td>
                <td className="px-3 py-3">
                  <Badge tone={tone(send.status)}>
                    {SEND_STATUS_LABELS[send.status]}
                  </Badge>
                </td>
                <td className="px-3 py-3 text-xs text-muted">
                  {send.sentAt ? formatStamp(send.sentAt, zone) : "—"}
                </td>
                <td className="px-3 py-3 text-xs text-muted">
                  {send.error ? (
                    <span className={send.status === "failed" ? "text-red-800" : ""}>
                      {send.error}
                    </span>
                  ) : (
                    "—"
                  )}
                  {send.status === "unknown" ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <form action={resolveUnknownAction}>
                        <input type="hidden" name="sendId" value={send.id} />
                        <input type="hidden" name="resolution" value="resend" />
                        <button type="submit" className={smallButton}>
                          Resend
                        </button>
                      </form>
                      <form action={resolveUnknownAction}>
                        <input type="hidden" name="sendId" value={send.id} />
                        <input type="hidden" name="resolution" value="failed" />
                        <button type="submit" className={smallButton}>
                          Mark failed
                        </button>
                      </form>
                    </div>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
