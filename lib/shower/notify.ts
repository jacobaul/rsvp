import "server-only";

import type { ShowerInvitee } from "@/lib/db/schema";

import { renderHostNotice } from "./email-template";
import { getShowerBaseUrl, getShowerEvent } from "./event";
import { computeStats, listInviteeRows } from "./invitees";
import { MailError, sendMail, smtpConfigured } from "./mailer";
import { recordDirectSend } from "./sends";

/**
 * Emails the host that a guest responded. Called after the response is saved
 * and after the guest has their confirmation, so a failure here is only ever
 * logged.
 */
export async function sendHostNotice(
  invitee: ShowerInvitee,
  isFirstResponse: boolean,
): Promise<void> {
  try {
    const event = await getShowerEvent();

    if (event.notifyEmails.length === 0 || !smtpConfigured()) {
      return;
    }

    const [rows, baseUrl] = await Promise.all([
      listInviteeRows(),
      getShowerBaseUrl(),
    ]);
    const stats = computeStats(rows);

    const notice = renderHostNotice({
      eventTitle: event.title.trim() || "Event",
      inviteeName: invitee.name,
      inviteeEmail: invitee.email,
      status: invitee.status,
      attendingCount: invitee.attendingCount,
      guestNames: invitee.guestNames,
      noteToHost: invitee.noteToHost,
      isFirstResponse,
      totals: {
        attendingPeople: stats.attendingPeople,
        declined: stats.declined,
        pending: stats.pending,
      },
      adminUrl: `${baseUrl}/shower/admin/guests/${invitee.id}`,
    });

    for (const to of event.notifyEmails) {
      try {
        const result = await sendMail({
          to,
          subject: notice.subject,
          text: notice.text,
          fromName: event.fromName.trim() || undefined,
          // Replying to the notification writes to the guest.
          replyTo: invitee.email ? [invitee.email] : undefined,
        });

        await recordDirectSend({
          kind: "host_notice",
          to,
          subject: notice.subject,
          outcome: { ok: true, ...result },
        });
      } catch (error) {
        const message =
          error instanceof MailError ? error.message : "Send failed";

        console.error("[shower] host notification failed:", message);
        await recordDirectSend({
          kind: "host_notice",
          to,
          subject: notice.subject,
          outcome: { ok: false, error: message },
        });
      }
    }
  } catch (error) {
    console.error("[shower] host notification failed", error);
  }
}
