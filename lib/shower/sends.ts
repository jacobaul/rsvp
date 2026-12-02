import "server-only";

import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  showerEmailBatches,
  showerEmailSends,
  showerInvitees,
  type ShowerBlastKind,
  type ShowerEmailBatch,
  type ShowerEmailSend,
  type ShowerSendStatus,
} from "@/lib/db/schema";

import { logShowerEvent } from "./activity";
import { composeMessage, type ComposeContext } from "./compose";
import { buildSubject } from "./email-template";
import { getCardMeta, getShowerBaseUrl, getShowerEvent } from "./event";
import { listInviteeRows } from "./invitees";
import {
  MailError,
  mailFromAddress,
  sendMail,
  type MailSender,
} from "./mailer";
import { selectRecipients } from "./recipients";
import { generateToken } from "./tokens";

/** One message every 5 seconds. */
export const SEND_INTERVAL_MS = 5000;

/** After this many mail-server failures in a row, the rest of the queue stops. */
export const MAX_CONSECUTIVE_TRANSPORT_FAILURES = 3;

const ACTIVE: ShowerSendStatus[] = ["queued", "sending"];

export const BLAST_KIND_LABELS: Record<ShowerBlastKind, string> = {
  invite: "Invitation",
  reminder: "Reminder",
  update: "Details changed",
  cancellation: "Cancellation",
};

export const SEND_STATUS_LABELS: Record<ShowerSendStatus, string> = {
  queued: "Queued",
  sending: "Sending",
  sent: "Sent",
  failed: "Failed",
  unknown: "Unknown",
};

export async function loadComposeContext(): Promise<ComposeContext> {
  const event = await getShowerEvent();
  const [card, baseUrl] = await Promise.all([
    getCardMeta(event),
    getShowerBaseUrl(),
  ]);

  return { event, card, baseUrl, fromAddress: mailFromAddress() };
}

/** The batch with messages still queued or mid-send, if any. */
export async function getActiveBatchId(): Promise<string | null> {
  const [row] = await db
    .select({ batchId: showerEmailSends.batchId })
    .from(showerEmailSends)
    .where(
      and(
        inArray(showerEmailSends.status, ACTIVE),
        sql`${showerEmailSends.batchId} is not null`,
      ),
    )
    .limit(1);

  return row?.batchId ?? null;
}

export type CreateBatchResult =
  | { ok: true; batchId: string; count: number }
  | { ok: false; message: string };

/**
 * Queues one message per recipient under a new batch, in one transaction.
 * Recipients are re-selected here, at commit time, not taken from the form.
 */
export async function createBatch(input: {
  kind: ShowerBlastKind;
  note: string;
  includeDeclined: boolean;
}): Promise<CreateBatchResult> {
  const event = await getShowerEvent();
  const invitees = await listInviteeRows();
  const { recipients } = selectRecipients(input.kind, invitees, {
    includeDeclined: input.includeDeclined,
  });

  if (recipients.length === 0) {
    return { ok: false, message: "No recipients." };
  }

  const subject = buildSubject(input.kind, event);

  return db.transaction(async (tx) => {
    // Serializes concurrent "send" clicks so only one batch is ever active.
    await tx.execute(sql`select pg_advisory_xact_lock(727274, 1)`);

    const [active] = await tx
      .select({ id: showerEmailSends.id })
      .from(showerEmailSends)
      .where(
        and(
          inArray(showerEmailSends.status, ACTIVE),
          sql`${showerEmailSends.batchId} is not null`,
        ),
      )
      .limit(1);

    if (active) {
      return { ok: false, message: "A send is already in progress." } as const;
    }

    const [batch] = await tx
      .insert(showerEmailBatches)
      .values({
        kind: input.kind,
        subject,
        note: input.note.trim() || null,
        includeDeclined: input.includeDeclined,
      })
      .returning({ id: showerEmailBatches.id });

    await tx.insert(showerEmailSends).values(
      recipients.map((recipient) => ({
        inviteeId: recipient.id,
        batchId: batch.id,
        kind: input.kind,
        toAddress: recipient.email ?? "",
        subject,
        openToken: generateToken(),
        status: "queued" as const,
      })),
    );

    return { ok: true, batchId: batch.id, count: recipients.length } as const;
  });
}

export type BatchCounts = Record<ShowerSendStatus, number> & { total: number };

function emptyCounts(): BatchCounts {
  return { queued: 0, sending: 0, sent: 0, failed: 0, unknown: 0, total: 0 };
}

export type BatchSummary = ShowerEmailBatch & {
  counts: BatchCounts;
  active: boolean;
};

export async function listBatches(): Promise<BatchSummary[]> {
  const [batches, counts] = await Promise.all([
    db
      .select()
      .from(showerEmailBatches)
      .orderBy(desc(showerEmailBatches.createdAt)),
    db
      .select({
        batchId: showerEmailSends.batchId,
        status: showerEmailSends.status,
        count: sql<number>`count(*)::int`,
      })
      .from(showerEmailSends)
      .where(sql`${showerEmailSends.batchId} is not null`)
      .groupBy(showerEmailSends.batchId, showerEmailSends.status),
  ]);

  const byBatch = new Map<string, BatchCounts>();

  for (const row of counts) {
    if (!row.batchId) {
      continue;
    }

    const entry = byBatch.get(row.batchId) ?? emptyCounts();
    entry[row.status] = Number(row.count);
    entry.total += Number(row.count);
    byBatch.set(row.batchId, entry);
  }

  return batches.map((batch) => {
    const entry = byBatch.get(batch.id) ?? emptyCounts();

    return { ...batch, counts: entry, active: entry.queued + entry.sending > 0 };
  });
}

export type BatchSendRow = ShowerEmailSend & { inviteeName: string | null };

export type BatchDetail = BatchSummary & { sends: BatchSendRow[] };

const UUID_SHAPE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getBatch(batchId: string): Promise<BatchDetail | null> {
  if (!UUID_SHAPE.test(batchId)) {
    return null;
  }

  const [batch] = await db
    .select()
    .from(showerEmailBatches)
    .where(eq(showerEmailBatches.id, batchId))
    .limit(1);

  if (!batch) {
    return null;
  }

  const rows = await db
    .select({ send: showerEmailSends, inviteeName: showerInvitees.name })
    .from(showerEmailSends)
    .leftJoin(showerInvitees, eq(showerInvitees.id, showerEmailSends.inviteeId))
    .where(eq(showerEmailSends.batchId, batchId))
    .orderBy(asc(showerEmailSends.id));

  const counts = emptyCounts();

  for (const row of rows) {
    counts[row.send.status] += 1;
    counts.total += 1;
  }

  return {
    ...batch,
    counts,
    active: counts.queued + counts.sending > 0,
    sends: rows.map((row) => ({ ...row.send, inviteeName: row.inviteeName })),
  };
}

/** Removes what has not gone out yet. Messages already sent stay sent. */
export async function cancelRemaining(batchId: string): Promise<number> {
  const removed = await db
    .delete(showerEmailSends)
    .where(
      and(
        eq(showerEmailSends.batchId, batchId),
        eq(showerEmailSends.status, "queued"),
      ),
    )
    .returning({ id: showerEmailSends.id });

  return removed.length;
}

export async function retryFailed(batchId: string): Promise<number> {
  const updated = await db
    .update(showerEmailSends)
    .set({ status: "queued", error: null, queuedAt: sql`now()` })
    .where(
      and(
        eq(showerEmailSends.batchId, batchId),
        eq(showerEmailSends.status, "failed"),
      ),
    )
    .returning({ id: showerEmailSends.id });

  return updated.length;
}

/**
 * A message left mid-send by a restart may or may not have gone out. The host
 * decides: queue it again, or record it as failed.
 */
export async function resolveUnknown(
  sendId: number,
  resolution: "resend" | "failed",
): Promise<void> {
  await db
    .update(showerEmailSends)
    .set(
      resolution === "resend"
        ? { status: "queued", error: null, queuedAt: sql`now()` }
        : { status: "failed", error: "Marked as not sent" },
    )
    .where(
      and(
        eq(showerEmailSends.id, sendId),
        eq(showerEmailSends.status, "unknown"),
      ),
    );
}

/**
 * Run once at boot, before the worker starts. Anything still `sending` was
 * interrupted, and is never retried automatically: a duplicate invitation is
 * worse than a short delay.
 */
export async function recoverInterruptedSends(): Promise<number> {
  const updated = await db
    .update(showerEmailSends)
    .set({
      status: "unknown",
      error: "Interrupted by a restart. Delivery not confirmed.",
    })
    .where(eq(showerEmailSends.status, "sending"))
    .returning({ id: showerEmailSends.id });

  return updated.length;
}

export async function hasQueuedSends(): Promise<boolean> {
  const [row] = await db
    .select({ id: showerEmailSends.id })
    .from(showerEmailSends)
    .where(eq(showerEmailSends.status, "queued"))
    .limit(1);

  return Boolean(row);
}

/** Atomically takes the oldest queued message, or null when the queue is empty. */
export async function claimNextSend(): Promise<ShowerEmailSend | null> {
  return db.transaction(async (tx) => {
    const [next] = await tx
      .select({ id: showerEmailSends.id })
      .from(showerEmailSends)
      .where(eq(showerEmailSends.status, "queued"))
      .orderBy(asc(showerEmailSends.id))
      .limit(1)
      .for("update", { skipLocked: true });

    if (!next) {
      return null;
    }

    const [claimed] = await tx
      .update(showerEmailSends)
      .set({ status: "sending" })
      .where(eq(showerEmailSends.id, next.id))
      .returning();

    return claimed ?? null;
  });
}

async function finishSend(
  send: ShowerEmailSend,
  outcome:
    | { status: "sent"; messageId: string | null; response: string | null }
    | { status: "failed"; error: string },
): Promise<void> {
  await db
    .update(showerEmailSends)
    .set(
      outcome.status === "sent"
        ? {
            status: "sent",
            sentAt: sql`now()`,
            smtpMessageId: outcome.messageId,
            smtpResponse: outcome.response,
            error: null,
          }
        : { status: "failed", error: outcome.error.slice(0, 500) },
    )
    .where(eq(showerEmailSends.id, send.id));

  await logShowerEvent({
    inviteeId: send.inviteeId,
    type: outcome.status === "sent" ? "email_sent" : "email_failed",
    metadata: {
      kind: send.kind,
      ...(outcome.status === "failed" ? { error: outcome.error } : {}),
    },
  });
}

export type DeliveryOutcome = "sent" | "skipped" | "recipient_failed" | "transport_failed";

/** Renders and sends one claimed message, and records what happened. */
export async function deliverSend(
  send: ShowerEmailSend,
  sender: MailSender = sendMail,
): Promise<DeliveryOutcome> {
  if (!send.inviteeId || !send.batchId) {
    await finishSend(send, { status: "failed", error: "Not a queued message" });
    return "skipped";
  }

  const [[invitee], [batch]] = await Promise.all([
    db
      .select()
      .from(showerInvitees)
      .where(eq(showerInvitees.id, send.inviteeId))
      .limit(1),
    db
      .select()
      .from(showerEmailBatches)
      .where(eq(showerEmailBatches.id, send.batchId))
      .limit(1),
  ]);

  // State can change between queueing and this message's turn.
  const skipReason = !invitee || !batch
    ? "Invitee removed"
    : !invitee.email
      ? "Email address removed"
      : invitee.bouncedAt
        ? "Marked bounced"
        : invitee.emailOptOut
          ? "Opted out"
          : null;

  if (skipReason || !invitee || !batch || !invitee.email) {
    await finishSend(send, { status: "failed", error: skipReason ?? "Skipped" });
    return "skipped";
  }

  const context = await loadComposeContext();
  const message = composeMessage(context, {
    kind: batch.kind,
    invitee,
    to: invitee.email,
    note: batch.note,
    openToken: send.openToken,
  });

  try {
    const result = await sender(message.mail);

    await db
      .update(showerEmailSends)
      .set({ toAddress: invitee.email, subject: message.rendered.subject })
      .where(eq(showerEmailSends.id, send.id));

    await finishSend(send, {
      status: "sent",
      messageId: result.messageId,
      response: result.response,
    });

    return "sent";
  } catch (error) {
    const mailError =
      error instanceof MailError
        ? error
        : new MailError(error instanceof Error ? error.message : "Send failed", false);

    await finishSend(send, { status: "failed", error: mailError.message });

    if (mailError.recipientRejected) {
      await db
        .update(showerInvitees)
        .set({
          bouncedAt: sql`now()`,
          bounceNote: `Rejected by mail server: ${mailError.message}`.slice(0, 500),
        })
        .where(eq(showerInvitees.id, invitee.id));

      return "recipient_failed";
    }

    return "transport_failed";
  }
}

/** Fails everything still queued, so a dead mail server ends the batch. */
export async function failQueued(reason: string): Promise<number> {
  const updated = await db
    .update(showerEmailSends)
    .set({ status: "failed", error: reason })
    .where(eq(showerEmailSends.status, "queued"))
    .returning({ id: showerEmailSends.id });

  return updated.length;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Sends queued messages one at a time until none remain. The caller is
 * responsible for making sure only one drain runs at once.
 */
export async function drainQueue(
  options: { sender?: MailSender; intervalMs?: number } = {},
): Promise<{ sent: number; failed: number }> {
  const sender = options.sender ?? sendMail;
  const intervalMs = options.intervalMs ?? SEND_INTERVAL_MS;
  let sent = 0;
  let failed = 0;
  let consecutiveTransportFailures = 0;

  for (;;) {
    const send = await claimNextSend();

    if (!send) {
      break;
    }

    const outcome = await deliverSend(send, sender);

    if (outcome === "sent") {
      sent += 1;
      consecutiveTransportFailures = 0;
    } else {
      failed += 1;
      consecutiveTransportFailures =
        outcome === "transport_failed" ? consecutiveTransportFailures + 1 : 0;
    }

    if (consecutiveTransportFailures >= MAX_CONSECUTIVE_TRANSPORT_FAILURES) {
      failed += await failQueued(
        "Stopped after repeated mail server errors",
      );
      break;
    }

    // Skipped rows never reached the server, so they cost no delay.
    if (outcome !== "skipped" && intervalMs > 0 && (await hasQueuedSends())) {
      await sleep(intervalMs);
    }
  }

  return { sent, failed };
}

export type SendHistoryRow = ShowerEmailSend;

export async function listInviteeSends(inviteeId: number) {
  return db
    .select()
    .from(showerEmailSends)
    .where(eq(showerEmailSends.inviteeId, inviteeId))
    .orderBy(desc(showerEmailSends.queuedAt));
}

/** Sends left unresolved by a restart, across all batches. */
export async function listUnknownSends() {
  return db
    .select({ send: showerEmailSends, inviteeName: showerInvitees.name })
    .from(showerEmailSends)
    .leftJoin(showerInvitees, eq(showerInvitees.id, showerEmailSends.inviteeId))
    .where(eq(showerEmailSends.status, "unknown"))
    .orderBy(asc(showerEmailSends.id));
}

/** A single message outside any batch: a test, or a host notification. */
export async function recordDirectSend(input: {
  kind: "test" | "host_notice";
  to: string;
  subject: string;
  outcome:
    | { ok: true; messageId: string | null; response: string | null }
    | { ok: false; error: string };
}): Promise<void> {
  try {
    await db.insert(showerEmailSends).values({
      kind: input.kind,
      toAddress: input.to,
      subject: input.subject,
      openToken: generateToken(),
      status: input.outcome.ok ? "sent" : "failed",
      sentAt: input.outcome.ok ? sql`now()` : null,
      smtpMessageId: input.outcome.ok ? input.outcome.messageId : null,
      smtpResponse: input.outcome.ok ? input.outcome.response : null,
      error: input.outcome.ok ? null : input.outcome.error.slice(0, 500),
    });
  } catch (error) {
    console.error("[shower] failed to record direct send", error);
  }
}
