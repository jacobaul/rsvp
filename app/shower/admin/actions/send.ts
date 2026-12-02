"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";

import { requireShowerAdmin } from "@/lib/auth/dal";
import { SHOWER_BLAST_KINDS, type ShowerBlastKind } from "@/lib/db/schema";
import { composeMessage, type ComposeTarget } from "@/lib/shower/compose";
import { sendBlockers } from "@/lib/shower/event";
import { getInviteeById, listInviteeRows } from "@/lib/shower/invitees";
import { MailError, sendMail, smtpConfigured } from "@/lib/shower/mailer";
import { selectRecipients } from "@/lib/shower/recipients";
import { kickSendWorker } from "@/lib/shower/send-worker";
import {
  cancelRemaining,
  createBatch,
  loadComposeContext,
  recordDirectSend,
  resolveUnknown,
  retryFailed,
} from "@/lib/shower/sends";

import type { PreviewResult, SendFormState } from "./send-state";

function parseKind(value: unknown): ShowerBlastKind | null {
  return SHOWER_BLAST_KINDS.includes(value as ShowerBlastKind)
    ? (value as ShowerBlastKind)
    : null;
}

/** Stands in when there is nobody to preview as. Its links lead nowhere. */
const PLACEHOLDER_TARGET: ComposeTarget = {
  name: "Guest name",
  token: "preview-placeholder-token",
  status: "pending",
};

async function resolveTarget(inviteeId: number | null): Promise<ComposeTarget> {
  if (inviteeId === null) {
    return PLACEHOLDER_TARGET;
  }

  return (await getInviteeById(inviteeId)) ?? PLACEHOLDER_TARGET;
}

/**
 * Renders the message exactly as the worker will, minus the tracking pixel,
 * so looking at a preview never records an open.
 */
export async function previewMessage(input: {
  kind: string;
  inviteeId: number | null;
  note: string;
}): Promise<PreviewResult> {
  await requireShowerAdmin();

  const kind = parseKind(input.kind);

  if (!kind) {
    return { ok: false, message: "Unknown message type." };
  }

  const inviteeId =
    typeof input.inviteeId === "number" && Number.isInteger(input.inviteeId)
      ? input.inviteeId
      : null;
  const note = String(input.note ?? "").slice(0, 2000);

  const [context, target] = await Promise.all([
    loadComposeContext(),
    resolveTarget(inviteeId),
  ]);

  const message = composeMessage(context, {
    kind,
    invitee: target,
    to: "",
    note,
    openToken: null,
  });

  return {
    ok: true,
    subject: message.rendered.subject,
    preheader: message.rendered.preheader,
    from: message.from,
    replyTo: message.replyTo.join(", "),
    // Links in the framed preview open in a new tab, not inside the frame.
    html: message.rendered.html.replace(
      "<head>",
      '<head>\n<base target="_blank">',
    ),
    text: message.rendered.text,
    sizeBytes: Buffer.byteLength(message.rendered.html, "utf8"),
  };
}

export async function sendTestMessage(
  _previous: SendFormState,
  formData: FormData,
): Promise<SendFormState> {
  await requireShowerAdmin();

  const kind = parseKind(formData.get("kind"));
  const to = String(formData.get("to") ?? "").trim();
  const note = String(formData.get("note") ?? "").slice(0, 2000);
  const rawInvitee = Number(formData.get("inviteeId"));
  const inviteeId =
    Number.isInteger(rawInvitee) && rawInvitee > 0 ? rawInvitee : null;

  if (!kind) {
    return { status: "error", message: "Unknown message type." };
  }

  if (!z.email().safeParse(to).success) {
    return { status: "error", message: "Enter a valid email address." };
  }

  if (!smtpConfigured()) {
    return { status: "error", message: "SMTP is not configured." };
  }

  const [context, target] = await Promise.all([
    loadComposeContext(),
    resolveTarget(inviteeId),
  ]);

  const message = composeMessage(context, {
    kind,
    invitee: target,
    to,
    note,
    openToken: null,
    test: true,
  });

  try {
    const result = await sendMail(message.mail);

    await recordDirectSend({
      kind: "test",
      to,
      subject: message.rendered.subject,
      outcome: { ok: true, ...result },
    });

    return { status: "success", message: `Test sent to ${to}.` };
  } catch (error) {
    const reason = error instanceof MailError ? error.message : "Send failed";

    await recordDirectSend({
      kind: "test",
      to,
      subject: message.rendered.subject,
      outcome: { ok: false, error: reason },
    });

    return { status: "error", message: `Message failed: ${reason}` };
  }
}

export async function startSend(
  _previous: SendFormState,
  formData: FormData,
): Promise<SendFormState> {
  await requireShowerAdmin();

  const kind = parseKind(formData.get("kind"));

  if (!kind) {
    return { status: "error", message: "Unknown message type." };
  }

  const note = String(formData.get("note") ?? "").trim().slice(0, 2000);
  const includeDeclined = formData.get("includeDeclined") === "1";

  if (kind === "cancellation" && formData.get("confirm") !== "CANCEL") {
    return { status: "error", message: "Type CANCEL to confirm." };
  }

  // Everything is re-checked here; the form's own checks are a convenience.
  const [context, invitees] = await Promise.all([
    loadComposeContext(),
    listInviteeRows(),
  ]);
  const { recipients } = selectRecipients(kind, invitees, { includeDeclined });
  const blockers = sendBlockers({
    kind,
    event: context.event,
    baseUrl: context.baseUrl,
    smtpReady: smtpConfigured(),
    recipientCount: recipients.length,
    note,
  });

  if (blockers.length > 0) {
    return { status: "error", message: `${blockers.join(". ")}.` };
  }

  const result = await createBatch({ kind, note, includeDeclined });

  if (!result.ok) {
    return { status: "error", message: result.message };
  }

  // The worker outlives this request; the response does not wait for it.
  after(() => kickSendWorker());

  revalidatePath("/shower/admin", "layout");
  redirect(`/shower/admin/send/${result.batchId}`);
}

export async function cancelRemainingAction(formData: FormData): Promise<void> {
  await requireShowerAdmin();

  const batchId = String(formData.get("batchId") ?? "");

  await cancelRemaining(batchId);
  revalidatePath("/shower/admin", "layout");
}

export async function retryFailedAction(formData: FormData): Promise<void> {
  await requireShowerAdmin();

  const batchId = String(formData.get("batchId") ?? "");
  const count = await retryFailed(batchId);

  if (count > 0) {
    after(() => kickSendWorker());
  }

  revalidatePath("/shower/admin", "layout");
}

export async function resolveUnknownAction(formData: FormData): Promise<void> {
  await requireShowerAdmin();

  const sendId = Number(formData.get("sendId"));
  const resolution = formData.get("resolution") === "resend" ? "resend" : "failed";

  if (!Number.isInteger(sendId) || sendId < 1) {
    return;
  }

  await resolveUnknown(sendId, resolution);

  if (resolution === "resend") {
    after(() => kickSendWorker());
  }

  revalidatePath("/shower/admin", "layout");
}
