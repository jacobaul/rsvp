import type { ShowerBlastKind, ShowerInviteeStatus } from "@/lib/db/schema";

/**
 * Who a blast goes to. Pure, so the rules can be tested without a database
 * and so the send screen and the queueing code cannot disagree.
 */

export type InviteeMailState = {
  id: number;
  name: string;
  email: string | null;
  status: ShowerInviteeStatus;
  emailOptOut: boolean;
  bouncedAt: Date | null;
  sharedManuallyAt: Date | null;
  firstOpenedAt: Date | null;
  firstViewedAt: Date | null;
  respondedAt: Date | null;
  /** Most recent invitation email that was accepted by the mail server. */
  inviteSentAt: Date | null;
  /** An invitation is queued, mid-send, or left unresolved by a restart. */
  invitePending: boolean;
  lastReminderAt: Date | null;
};

export type Exclusion = {
  invitee: InviteeMailState;
  reason: string;
};

export type RecipientSelection = {
  recipients: InviteeMailState[];
  excluded: Exclusion[];
  /** Reminder only: recipients already reminded within the warning window. */
  recentlyReminded: number;
};

export const REMINDER_WARNING_DAYS = 3;
export const NO_ACTIVITY_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

export function isInvited(invitee: InviteeMailState): boolean {
  return invitee.inviteSentAt !== null || invitee.sharedManuallyAt !== null;
}

/** Null when the invitee should receive this kind of message. */
export function exclusionReason(
  kind: ShowerBlastKind,
  invitee: InviteeMailState,
  includeDeclined: boolean,
): string | null {
  if (!invitee.email) {
    return "No email";
  }

  if (invitee.bouncedAt) {
    return "Bounced";
  }

  if (invitee.emailOptOut) {
    return "Opted out";
  }

  if (kind === "invite") {
    if (invitee.inviteSentAt) {
      return "Already sent";
    }

    if (invitee.invitePending) {
      return "Send unresolved";
    }

    if (invitee.sharedManuallyAt) {
      return "Sent manually";
    }

    return null;
  }

  if (!isInvited(invitee)) {
    return "Not invited";
  }

  if (kind === "reminder") {
    return invitee.status === "pending" ? null : "Responded";
  }

  if (invitee.status === "declined" && !includeDeclined) {
    return "Declined";
  }

  return null;
}

export function selectRecipients(
  kind: ShowerBlastKind,
  invitees: InviteeMailState[],
  options: { includeDeclined?: boolean; now?: Date } = {},
): RecipientSelection {
  const includeDeclined = options.includeDeclined ?? false;
  const now = options.now ?? new Date();
  const recipients: InviteeMailState[] = [];
  const excluded: Exclusion[] = [];
  let recentlyReminded = 0;

  for (const invitee of invitees) {
    const reason = exclusionReason(kind, invitee, includeDeclined);

    if (reason) {
      excluded.push({ invitee, reason });
      continue;
    }

    recipients.push(invitee);

    if (
      kind === "reminder" &&
      invitee.lastReminderAt &&
      now.getTime() - invitee.lastReminderAt.getTime() <
        REMINDER_WARNING_DAYS * DAY_MS
    ) {
      recentlyReminded += 1;
    }
  }

  return { recipients, excluded, recentlyReminded };
}

export const FUNNEL_STAGES = [
  "not_sent",
  "sent",
  "opened",
  "viewed",
  "responded",
] as const;

export type FunnelStage = (typeof FUNNEL_STAGES)[number];

export const FUNNEL_LABELS: Record<FunnelStage, string> = {
  not_sent: "Not sent",
  sent: "Sent",
  opened: "Opened (approx.)",
  viewed: "Viewed",
  responded: "Responded",
};

/** The furthest stage reached. */
export function funnelStage(invitee: InviteeMailState): FunnelStage {
  if (invitee.status !== "pending" || invitee.respondedAt) {
    return "responded";
  }

  if (invitee.firstViewedAt) {
    return "viewed";
  }

  if (invitee.firstOpenedAt) {
    return "opened";
  }

  if (isInvited(invitee)) {
    return "sent";
  }

  return "not_sent";
}

/** Emailed some days ago with no open and no view: likely in a spam folder. */
export function hasNoActivity(
  invitee: InviteeMailState,
  now: Date = new Date(),
): boolean {
  if (!invitee.inviteSentAt || invitee.bouncedAt) {
    return false;
  }

  if (
    invitee.firstOpenedAt ||
    invitee.firstViewedAt ||
    invitee.status !== "pending"
  ) {
    return false;
  }

  return (
    now.getTime() - invitee.inviteSentAt.getTime() > NO_ACTIVITY_DAYS * DAY_MS
  );
}
