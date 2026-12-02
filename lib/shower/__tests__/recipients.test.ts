import { describe, expect, it } from "vitest";

import {
  funnelStage,
  hasNoActivity,
  selectRecipients,
  type InviteeMailState,
} from "../recipients";

const NOW = new Date("2027-02-10T12:00:00Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000);

let nextId = 1;

function invitee(overrides: Partial<InviteeMailState> = {}): InviteeMailState {
  const id = nextId++;

  return {
    id,
    name: `Guest ${id}`,
    email: `guest${id}@example.com`,
    status: "pending",
    emailOptOut: false,
    bouncedAt: null,
    sharedManuallyAt: null,
    firstOpenedAt: null,
    firstViewedAt: null,
    respondedAt: null,
    inviteSentAt: null,
    invitePending: false,
    lastReminderAt: null,
    ...overrides,
  };
}

function names(list: { name: string }[]): string[] {
  return list.map((entry) => entry.name);
}

function reasons(kind: Parameters<typeof selectRecipients>[0], list: InviteeMailState[], includeDeclined = false) {
  return Object.fromEntries(
    selectRecipients(kind, list, { includeDeclined, now: NOW }).excluded.map(
      (entry) => [entry.invitee.name, entry.reason],
    ),
  );
}

describe("every kind", () => {
  const noEmail = invitee({ name: "NoEmail", email: null, inviteSentAt: daysAgo(5) });
  const bounced = invitee({ name: "Bounced", bouncedAt: daysAgo(1), inviteSentAt: daysAgo(5) });
  const optedOut = invitee({ name: "OptedOut", emailOptOut: true, inviteSentAt: daysAgo(5) });

  it.each(["invite", "reminder", "update", "cancellation"] as const)(
    "%s excludes no-email, bounced and opted-out invitees",
    (kind) => {
      const result = selectRecipients(kind, [noEmail, bounced, optedOut], {
        includeDeclined: true,
        now: NOW,
      });

      expect(result.recipients).toHaveLength(0);
      expect(reasons(kind, [noEmail, bounced, optedOut], true)).toEqual({
        NoEmail: "No email",
        Bounced: "Bounced",
        OptedOut: "Opted out",
      });
    },
  );
});

describe("invitation", () => {
  it("goes only to those never sent one, and is safe to run again", () => {
    const fresh = invitee({ name: "Fresh" });
    const sent = invitee({ name: "Sent", inviteSentAt: daysAgo(2) });
    const unresolved = invitee({ name: "Unresolved", invitePending: true });
    const texted = invitee({ name: "Texted", sharedManuallyAt: daysAgo(1) });
    const all = [fresh, sent, unresolved, texted];

    expect(names(selectRecipients("invite", all, { now: NOW }).recipients)).toEqual([
      "Fresh",
    ]);
    expect(reasons("invite", all)).toEqual({
      Sent: "Already sent",
      Unresolved: "Send unresolved",
      Texted: "Sent manually",
    });
  });
});

describe("reminder", () => {
  it("goes to invited guests still pending", () => {
    const pending = invitee({ name: "Pending", inviteSentAt: daysAgo(6) });
    const texted = invitee({ name: "Texted", sharedManuallyAt: daysAgo(6) });
    const attending = invitee({ name: "Attending", inviteSentAt: daysAgo(6), status: "attending" });
    const declined = invitee({ name: "Declined", inviteSentAt: daysAgo(6), status: "declined" });
    const uninvited = invitee({ name: "Uninvited" });
    const all = [pending, texted, attending, declined, uninvited];

    expect(names(selectRecipients("reminder", all, { now: NOW }).recipients)).toEqual([
      "Pending",
      "Texted",
    ]);
    expect(reasons("reminder", all)).toEqual({
      Attending: "Responded",
      Declined: "Responded",
      Uninvited: "Not invited",
    });
  });

  it("counts recipients reminded within the last three days", () => {
    const recent = invitee({ inviteSentAt: daysAgo(9), lastReminderAt: daysAgo(1) });
    const older = invitee({ inviteSentAt: daysAgo(9), lastReminderAt: daysAgo(4) });
    const never = invitee({ inviteSentAt: daysAgo(9) });

    const result = selectRecipients("reminder", [recent, older, never], { now: NOW });

    expect(result.recipients).toHaveLength(3);
    expect(result.recentlyReminded).toBe(1);
  });
});

describe.each(["update", "cancellation"] as const)("%s", (kind) => {
  const attending = invitee({ name: "Attending", inviteSentAt: daysAgo(6), status: "attending" });
  const pending = invitee({ name: "Pending", inviteSentAt: daysAgo(6) });
  const declined = invitee({ name: "Declined", inviteSentAt: daysAgo(6), status: "declined" });
  const uninvited = invitee({ name: "Uninvited" });
  const all = [attending, pending, declined, uninvited];

  it("goes to invited guests attending or pending", () => {
    expect(names(selectRecipients(kind, all, { now: NOW }).recipients)).toEqual([
      "Attending",
      "Pending",
    ]);
    expect(reasons(kind, all)).toEqual({
      Declined: "Declined",
      Uninvited: "Not invited",
    });
  });

  it("includes declined guests when asked", () => {
    expect(
      names(selectRecipients(kind, all, { includeDeclined: true, now: NOW }).recipients),
    ).toEqual(["Attending", "Pending", "Declined"]);
  });
});

describe("funnelStage", () => {
  it("reports the furthest stage reached", () => {
    expect(funnelStage(invitee())).toBe("not_sent");
    expect(funnelStage(invitee({ inviteSentAt: daysAgo(1) }))).toBe("sent");
    expect(funnelStage(invitee({ sharedManuallyAt: daysAgo(1) }))).toBe("sent");
    expect(
      funnelStage(invitee({ inviteSentAt: daysAgo(1), firstOpenedAt: daysAgo(1) })),
    ).toBe("opened");
    expect(
      funnelStage(
        invitee({
          inviteSentAt: daysAgo(1),
          firstOpenedAt: daysAgo(1),
          firstViewedAt: daysAgo(1),
        }),
      ),
    ).toBe("viewed");
    expect(funnelStage(invitee({ status: "declined", respondedAt: daysAgo(1) }))).toBe(
      "responded",
    );
  });
});

describe("hasNoActivity", () => {
  it("flags an invitation sent days ago with no open and no view", () => {
    expect(hasNoActivity(invitee({ inviteSentAt: daysAgo(4) }), NOW)).toBe(true);
  });

  it("does not flag recent, opened, viewed, answered, bounced or unsent", () => {
    expect(hasNoActivity(invitee({ inviteSentAt: daysAgo(2) }), NOW)).toBe(false);
    expect(
      hasNoActivity(invitee({ inviteSentAt: daysAgo(4), firstOpenedAt: daysAgo(3) }), NOW),
    ).toBe(false);
    expect(
      hasNoActivity(invitee({ inviteSentAt: daysAgo(4), firstViewedAt: daysAgo(3) }), NOW),
    ).toBe(false);
    expect(
      hasNoActivity(invitee({ inviteSentAt: daysAgo(4), status: "attending" }), NOW),
    ).toBe(false);
    expect(
      hasNoActivity(invitee({ inviteSentAt: daysAgo(4), bouncedAt: daysAgo(3) }), NOW),
    ).toBe(false);
    expect(hasNoActivity(invitee(), NOW)).toBe(false);
  });
});
