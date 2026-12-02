import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

import { createTestDatabase, databaseReachable, type TestDatabase } from "@/test/db-harness";

import type { MailSender, OutgoingMail } from "../mailer";

const reachable = await databaseReachable();

/**
 * Real Postgres, real migrations. Skipped when no database is reachable so
 * `pnpm test` still passes without the dev container.
 */
describe.skipIf(!reachable)("shower e-vite", () => {
  let harness: TestDatabase;
  let tables: typeof import("@/lib/db/schema");
  let invitees: typeof import("../invitees");
  let responses: typeof import("../responses");
  let sends: typeof import("../sends");
  let activity: typeof import("../activity");
  let assets: typeof import("../assets");
  let MailError: typeof import("../mailer").MailError;

  beforeAll(async () => {
    harness = await createTestDatabase("shower");
    // lib/db reads DATABASE_URL lazily, so point it at the throwaway database
    // before anything imports it.
    process.env.DATABASE_URL = harness.url;
    process.env.DATABASE_SSL = "disable";
    process.env.NEXT_PUBLIC_SITE_URL = "https://site.example";
    process.env.SHOWER_MAIL_FROM = "shower@site.example";
    process.env.SMTP_HOST = "smtp.invalid";

    tables = await import("@/lib/db/schema");
    invitees = await import("../invitees");
    responses = await import("../responses");
    sends = await import("../sends");
    activity = await import("../activity");
    assets = await import("../assets");
    ({ MailError } = await import("../mailer"));
  });

  afterAll(async () => {
    const { closeDb } = await import("@/lib/db");
    await closeDb();
    await harness?.teardown();
  });

  beforeEach(async () => {
    await harness.db.delete(tables.showerActivity);
    await harness.db.delete(tables.showerEmailSends);
    await harness.db.delete(tables.showerEmailBatches);
    await harness.db.delete(tables.showerInvitees);
    await harness.db.delete(tables.showerEvent);
    await harness.db.delete(tables.showerAssets);
    await harness.db.insert(tables.showerEvent).values({
      id: 1,
      title: "Bridal Shower for Anna",
      startsAt: new Date("2027-03-14T21:00:00Z"),
      emailSubject: "Anna's bridal shower",
      fromName: "Maria",
      replyTo: "maria@example.com, sophie@example.com",
    });
  });

  async function add(name: string, email: string | null, maxGuests = 1) {
    const result = await invitees.createInvitee({
      name,
      email: email ?? "",
      phone: "",
      maxGuests,
      adminNotes: "",
    });

    if (!result.ok) {
      throw new Error(result.message);
    }

    return result.invitee;
  }

  /** A sender that records what it was given and can be told to fail. */
  function recorder(fail?: (mail: OutgoingMail) => Error | null) {
    const sent: OutgoingMail[] = [];
    const sender: MailSender = async (mail) => {
      const error = fail?.(mail) ?? null;

      if (error) {
        throw error;
      }

      sent.push(mail);

      return { messageId: `<${sent.length}@test>`, response: "250 OK" };
    };

    return { sent, sender };
  }

  describe("invitees", () => {
    it("gives each invitee a distinct 22-character token", async () => {
      const a = await add("Ann", "ann@example.com");
      const b = await add("Bob", null);

      expect(a.token).toMatch(/^[A-Za-z0-9_-]{22}$/);
      expect(a.token).not.toBe(b.token);
      expect(await invitees.getInviteeByToken(a.token)).toMatchObject({ id: a.id });
      expect(await invitees.getInviteeByToken("nope")).toBeNull();
    });

    it("refuses a duplicate email, ignoring case", async () => {
      await add("Ann", "ann@example.com");

      const result = await invitees.createInvitee({
        name: "Ann Two",
        email: "ANN@example.com",
        phone: "",
        maxGuests: 1,
        adminNotes: "",
      });

      expect(result).toMatchObject({ ok: false, field: "email" });
    });

    it("allows any number of invitees with no email", async () => {
      await add("One", null);
      await add("Two", null);

      expect(await invitees.listInviteeRows()).toHaveLength(2);
    });

    it("clears a bounce flag when the email is corrected, and allows a new invitation", async () => {
      const ann = await add("Ann", "an@example.com");
      const first = await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      expect(first.ok).toBe(true);
      await sends.drainQueue({ sender: recorder().sender, intervalMs: 0 });
      await invitees.markBounced(ann.id, "No such user");

      let [row] = await invitees.listInviteeRows();
      expect(row.bouncedAt).not.toBeNull();
      expect(row.inviteSentAt).not.toBeNull();

      await invitees.updateInvitee(ann.id, {
        name: "Ann",
        email: "ann@example.com",
        phone: "",
        maxGuests: 1,
        adminNotes: "",
      });

      [row] = await invitees.listInviteeRows();
      expect(row.bouncedAt).toBeNull();
      expect(row.inviteSentAt).toBeNull();
      expect(row.stage).toBe("not_sent");

      const second = await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      expect(second).toMatchObject({ ok: true, count: 1 });
    });
  });

  describe("responses", () => {
    it("records a first response and its activity", async () => {
      const ann = await add("Ann", "ann@example.com", 3);

      const result = await responses.saveShowerResponse(
        ann.id,
        { attending: "yes", attendingCount: 2, guestNames: "Sam", noteToHost: "Thanks" },
        { actor: "guest", ip: "203.0.113.5", userAgent: "test" },
      );

      expect(result).toMatchObject({ changed: true, isFirstResponse: true });
      expect(result?.invitee).toMatchObject({
        status: "attending",
        attendingCount: 2,
        guestNames: "Sam",
        noteToHost: "Thanks",
      });
      expect(result?.invitee.respondedAt).not.toBeNull();

      const log = await activity.listInviteeActivity(ann.id);
      expect(log.map((entry) => entry.type)).toContain("submit");
    });

    it("clamps the headcount to what the invitation allows", async () => {
      const ann = await add("Ann", "ann@example.com", 2);

      const result = await responses.saveShowerResponse(
        ann.id,
        { attending: "yes", attendingCount: 9, guestNames: "A, B, C", noteToHost: "" },
        { actor: "guest" },
      );

      expect(result?.invitee.attendingCount).toBe(2);
    });

    it("drops extra names when only one person is coming, and all of it on a decline", async () => {
      const ann = await add("Ann", "ann@example.com", 3);

      const solo = await responses.saveShowerResponse(
        ann.id,
        { attending: "yes", attendingCount: 1, guestNames: "Sam", noteToHost: "" },
        { actor: "guest" },
      );
      expect(solo?.invitee.guestNames).toBeNull();

      const declined = await responses.saveShowerResponse(
        ann.id,
        { attending: "no", attendingCount: 3, guestNames: "Sam", noteToHost: "Sorry" },
        { actor: "guest" },
      );
      expect(declined?.invitee).toMatchObject({
        status: "declined",
        attendingCount: null,
        guestNames: null,
        noteToHost: "Sorry",
      });
    });

    it("replaces the previous answer and reports whether anything changed", async () => {
      const ann = await add("Ann", "ann@example.com");
      const answer = { attending: "yes" as const, attendingCount: 1, guestNames: "", noteToHost: "" };

      await responses.saveShowerResponse(ann.id, answer, { actor: "guest" });

      const same = await responses.saveShowerResponse(ann.id, answer, { actor: "guest" });
      expect(same).toMatchObject({ changed: false, isFirstResponse: false });

      const changed = await responses.saveShowerResponse(
        ann.id,
        { ...answer, attending: "no" },
        { actor: "guest" },
      );
      expect(changed).toMatchObject({ changed: true, isFirstResponse: false });

      const log = await activity.listInviteeActivity(ann.id);
      expect(log.map((entry) => entry.type).sort()).toEqual([
        "admin_create",
        "submit",
        "update",
      ]);
    });

    it("lets the host clear a response back to pending", async () => {
      const ann = await add("Ann", "ann@example.com");

      await responses.saveShowerResponse(
        ann.id,
        { attending: "yes", attendingCount: 1, guestNames: "", noteToHost: "" },
        { actor: "admin" },
      );
      await responses.clearShowerResponse(ann.id);

      const [row] = await invitees.listInviteeRows();
      expect(row).toMatchObject({ status: "pending", respondedAt: null, stage: "not_sent" });
    });

    it("counts attending people, not invitations", async () => {
      const ann = await add("Ann", "ann@example.com", 3);
      const bob = await add("Bob", "bob@example.com");
      await add("Cat", "cat@example.com");

      await responses.saveShowerResponse(
        ann.id,
        { attending: "yes", attendingCount: 3, guestNames: "", noteToHost: "" },
        { actor: "guest" },
      );
      await responses.saveShowerResponse(
        bob.id,
        { attending: "no", attendingCount: 1, guestNames: "", noteToHost: "" },
        { actor: "guest" },
      );

      const stats = invitees.computeStats(await invitees.listInviteeRows());
      expect(stats).toMatchObject({
        invited: 3,
        attendingInvites: 1,
        attendingPeople: 3,
        declined: 1,
        pending: 1,
      });
    });
  });

  describe("tracking", () => {
    it("records views, once per burst, and ignores link-preview bots", async () => {
      const ann = await add("Ann", "ann@example.com");
      const browser = "Mozilla/5.0 (iPhone) Safari";

      await activity.recordShowerView({ inviteeId: ann.id, ip: "203.0.113.5", userAgent: browser });
      await activity.recordShowerView({ inviteeId: ann.id, ip: "203.0.113.5", userAgent: browser });
      await activity.recordShowerView({ inviteeId: ann.id, ip: "203.0.113.5", userAgent: "Slackbot-LinkExpanding" });
      await activity.recordShowerView({ inviteeId: ann.id, ip: "203.0.113.5", userAgent: null });

      const [row] = await invitees.listInviteeRows();
      expect(row.viewCount).toBe(1);
      expect(row.firstViewedAt).not.toBeNull();
      expect(row.stage).toBe("viewed");
    });

    it("records opens by the message's token and ignores unknown tokens", async () => {
      const ann = await add("Ann", "ann@example.com");
      await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      await sends.drainQueue({ sender: recorder().sender, intervalMs: 0 });

      const [send] = await sends.listInviteeSends(ann.id);

      await activity.recordShowerOpen({ openToken: send.openToken, ip: null, userAgent: "x" });
      await activity.recordShowerOpen({ openToken: send.openToken, ip: null, userAgent: "x" });
      await activity.recordShowerOpen({ openToken: "no-such-token-00000000", ip: null, userAgent: "x" });

      const [row] = await invitees.listInviteeRows();
      expect(row.openCount).toBe(2);
      expect(row.stage).toBe("opened");

      const opens = (await activity.listInviteeActivity(ann.id)).filter(
        (entry) => entry.type === "open",
      );
      expect(opens).toHaveLength(1);
    });
  });

  describe("send queue", () => {
    it("queues one message per eligible invitee and skips the rest", async () => {
      await add("Ann", "ann@example.com");
      await add("Bob", "bob@example.com");
      await add("Link Only", null);
      const opted = await add("Opted", "opted@example.com");
      await invitees.setOptOut(opted.id, true);

      const result = await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      expect(result).toMatchObject({ ok: true, count: 2 });

      const batch = await sends.getBatch(result.ok ? result.batchId : "");
      expect(batch?.counts).toMatchObject({ queued: 2, total: 2 });
      expect(batch?.active).toBe(true);
      expect(batch?.subject).toBe("Anna's bridal shower");
      expect(await sends.getActiveBatchId()).toBe(batch?.id);
    });

    it("refuses a second blast while one is in progress", async () => {
      await add("Ann", "ann@example.com");
      await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      await add("Bob", "bob@example.com");

      const second = await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      expect(second).toEqual({ ok: false, message: "A send is already in progress." });
    });

    it("reports no recipients instead of creating an empty batch", async () => {
      await add("Link Only", null);

      expect(
        await sends.createBatch({ kind: "invite", note: "", includeDeclined: false }),
      ).toEqual({ ok: false, message: "No recipients." });
      expect(await sends.listBatches()).toHaveLength(0);
    });

    it("the database refuses two messages for one invitee in one batch", async () => {
      const ann = await add("Ann", "ann@example.com");
      const result = await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      const batchId = result.ok ? result.batchId : "";

      await expect(
        harness.db.insert(tables.showerEmailSends).values({
          inviteeId: ann.id,
          batchId,
          kind: "invite",
          toAddress: "ann@example.com",
          subject: "x",
          openToken: "duplicate-open-token-0",
        }),
      ).rejects.toThrow();
    });

    it("claims each queued message exactly once under concurrency", async () => {
      for (let index = 0; index < 6; index += 1) {
        await add(`Guest ${index}`, `guest${index}@example.com`);
      }

      await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });

      const claims = await Promise.all(
        Array.from({ length: 12 }, () => sends.claimNextSend()),
      );
      const ids = claims.filter(Boolean).map((claim) => claim!.id);

      expect(ids).toHaveLength(6);
      expect(new Set(ids).size).toBe(6);
      expect(await sends.claimNextSend()).toBeNull();
    });

    it("drains the queue in order and records each message as sent", async () => {
      const ann = await add("Ann", "ann@example.com");
      await add("Bob", "bob@example.com");
      const { sent, sender } = recorder();

      const result = await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      const outcome = await sends.drainQueue({ sender, intervalMs: 0 });

      expect(outcome).toEqual({ sent: 2, failed: 0 });
      expect(sent.map((mail) => mail.to)).toEqual(["ann@example.com", "bob@example.com"]);

      const [first] = sent;
      expect(first.subject).toBe("Anna's bridal shower");
      expect(first.fromName).toBe("Maria");
      expect(first.replyTo).toEqual(["maria@example.com", "sophie@example.com"]);
      expect(first.html).toContain(`https://site.example/shower/${ann.token}`);
      // No unsubscribe header: this goes to a small list of people the host knows.
      expect(first.headers).toBeUndefined();

      // Each message carries its own pixel.
      const [annSend] = await sends.listInviteeSends(ann.id);
      expect(first.html).toContain(`/shower-assets/o/${annSend.openToken}.gif`);
      expect(annSend).toMatchObject({ status: "sent", smtpResponse: "250 OK" });
      expect(annSend.sentAt).not.toBeNull();

      const batch = await sends.getBatch(result.ok ? result.batchId : "");
      expect(batch?.counts).toMatchObject({ sent: 2, queued: 0 });
      expect(batch?.active).toBe(false);
      expect(await sends.getActiveBatchId()).toBeNull();

      const rows = await invitees.listInviteeRows();
      expect(rows.every((row) => row.stage === "sent")).toBe(true);
    });

    it("running the invitation again reaches only guests added since", async () => {
      await add("Ann", "ann@example.com");
      await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      await sends.drainQueue({ sender: recorder().sender, intervalMs: 0 });

      await add("Bob", "bob@example.com");
      const { sent, sender } = recorder();
      const again = await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });

      expect(again).toMatchObject({ ok: true, count: 1 });
      await sends.drainQueue({ sender, intervalMs: 0 });
      expect(sent.map((mail) => mail.to)).toEqual(["bob@example.com"]);
    });

    it("flags the invitee when the server rejects the recipient, and carries on", async () => {
      const ann = await add("Ann", "bad@example.com");
      await add("Bob", "bob@example.com");
      const { sent, sender } = recorder((mail) =>
        mail.to === "bad@example.com"
          ? new MailError("550 5.1.1 No such user", true)
          : null,
      );

      await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      const outcome = await sends.drainQueue({ sender, intervalMs: 0 });

      expect(outcome).toEqual({ sent: 1, failed: 1 });
      expect(sent.map((mail) => mail.to)).toEqual(["bob@example.com"]);

      const rows = await invitees.listInviteeRows();
      const flagged = rows.find((row) => row.id === ann.id)!;
      expect(flagged.bouncedAt).not.toBeNull();
      expect(flagged.bounceNote).toContain("550 5.1.1");

      const [failed] = await sends.listInviteeSends(ann.id);
      expect(failed).toMatchObject({ status: "failed", error: "550 5.1.1 No such user" });

      // A flagged invitee is excluded from every later blast.
      const next = await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      expect(next).toEqual({ ok: false, message: "No recipients." });
    });

    it("stops the batch after repeated mail-server errors, without flagging anyone", async () => {
      for (let index = 0; index < 6; index += 1) {
        await add(`Guest ${index}`, `guest${index}@example.com`);
      }

      let attempts = 0;
      const sender: MailSender = async () => {
        attempts += 1;
        throw new MailError("Connection timeout", false);
      };

      const result = await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      const outcome = await sends.drainQueue({ sender, intervalMs: 0 });

      expect(attempts).toBe(3);
      expect(outcome).toEqual({ sent: 0, failed: 6 });

      const batch = await sends.getBatch(result.ok ? result.batchId : "");
      expect(batch?.counts).toMatchObject({ failed: 6, queued: 0 });
      expect(batch?.active).toBe(false);

      const rows = await invitees.listInviteeRows();
      expect(rows.some((row) => row.bouncedAt)).toBe(false);

      // Retry puts them back; this time the server is up.
      expect(await sends.retryFailed(batch!.id)).toBe(6);
      const retry = await sends.drainQueue({ sender: recorder().sender, intervalMs: 0 });
      expect(retry).toEqual({ sent: 6, failed: 0 });
    });

    it("does not send to someone who opted out after the batch was queued", async () => {
      const ann = await add("Ann", "ann@example.com");
      await add("Bob", "bob@example.com");
      const { sent, sender } = recorder();

      await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      await invitees.setOptOut(ann.id, true);
      await sends.drainQueue({ sender, intervalMs: 0 });

      expect(sent.map((mail) => mail.to)).toEqual(["bob@example.com"]);
      const [skipped] = await sends.listInviteeSends(ann.id);
      expect(skipped).toMatchObject({ status: "failed", error: "Opted out" });
    });

    it("cancel remaining removes only what has not gone out", async () => {
      await add("Ann", "ann@example.com");
      await add("Bob", "bob@example.com");
      await add("Cat", "cat@example.com");

      const result = await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      const batchId = result.ok ? result.batchId : "";

      const first = await sends.claimNextSend();
      await sends.deliverSend(first!, recorder().sender);

      expect(await sends.cancelRemaining(batchId)).toBe(2);

      const batch = await sends.getBatch(batchId);
      expect(batch?.counts).toMatchObject({ sent: 1, total: 1 });
      expect(batch?.active).toBe(false);
    });

    it("a message mid-send at restart becomes unknown and is not retried automatically", async () => {
      const ann = await add("Ann", "ann@example.com");
      await add("Bob", "bob@example.com");
      const { sent, sender } = recorder();

      await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      const claimed = await sends.claimNextSend();
      expect(claimed?.status).toBe("sending");

      // The process dies here. On boot:
      expect(await sends.recoverInterruptedSends()).toBe(1);
      await sends.drainQueue({ sender, intervalMs: 0 });

      expect(sent.map((mail) => mail.to)).toEqual(["bob@example.com"]);

      const [unknown] = await sends.listInviteeSends(ann.id);
      expect(unknown.status).toBe("unknown");
      expect(await sends.listUnknownSends()).toHaveLength(1);

      // Until the host decides, a fresh invitation blast leaves this guest alone.
      expect(
        await sends.createBatch({ kind: "invite", note: "", includeDeclined: false }),
      ).toEqual({ ok: false, message: "No recipients." });

      await sends.resolveUnknown(unknown.id, "resend");
      await sends.drainQueue({ sender, intervalMs: 0 });
      expect(sent.map((mail) => mail.to)).toEqual(["bob@example.com", "ann@example.com"]);
    });

    it("an unknown message marked failed frees the guest for a new invitation", async () => {
      const ann = await add("Ann", "ann@example.com");

      await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      await sends.claimNextSend();
      await sends.recoverInterruptedSends();

      const [unknown] = await sends.listInviteeSends(ann.id);
      await sends.resolveUnknown(unknown.id, "failed");

      expect(
        await sends.createBatch({ kind: "invite", note: "", includeDeclined: false }),
      ).toMatchObject({ ok: true, count: 1 });
    });

    it("reminder goes to pending guests and carries the reminder subject", async () => {
      const ann = await add("Ann", "ann@example.com");
      const bob = await add("Bob", "bob@example.com");
      await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      await sends.drainQueue({ sender: recorder().sender, intervalMs: 0 });

      await responses.saveShowerResponse(
        bob.id,
        { attending: "yes", attendingCount: 1, guestNames: "", noteToHost: "" },
        { actor: "guest" },
      );

      const { sent, sender } = recorder();
      const result = await sends.createBatch({ kind: "reminder", note: "", includeDeclined: false });
      expect(result).toMatchObject({ ok: true, count: 1 });
      await sends.drainQueue({ sender, intervalMs: 0 });

      expect(sent).toHaveLength(1);
      expect(sent[0].to).toBe("ann@example.com");
      expect(sent[0].subject).toBe("Reminder: Anna's bridal shower");

      const rows = await invitees.listInviteeRows();
      expect(rows.find((row) => row.id === ann.id)?.lastReminderAt).not.toBeNull();
    });

    it("details-changed stores and sends the host's note", async () => {
      await add("Ann", "ann@example.com");
      await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      await sends.drainQueue({ sender: recorder().sender, intervalMs: 0 });

      const { sent, sender } = recorder();
      const result = await sends.createBatch({
        kind: "update",
        note: "Start time moved to 3 PM.",
        includeDeclined: false,
      });
      await sends.drainQueue({ sender, intervalMs: 0 });

      expect(sent[0].subject).toBe("Updated: Anna's bridal shower");
      expect(sent[0].html).toContain("Start time moved to 3 PM.");

      const batch = await sends.getBatch(result.ok ? result.batchId : "");
      expect(batch).toMatchObject({ kind: "update", note: "Start time moved to 3 PM." });
    });

    it("deleting an invitee removes their queued message", async () => {
      const ann = await add("Ann", "ann@example.com");
      await add("Bob", "bob@example.com");
      const { sent, sender } = recorder();

      await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      await invitees.deleteInvitee(ann.id);
      await sends.drainQueue({ sender, intervalMs: 0 });

      expect(sent.map((mail) => mail.to)).toEqual(["bob@example.com"]);
    });
  });

  describe("card", () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );

    it("stores an image, points the event at it, and serves it by hash", async () => {
      const result = await assets.storeCard(png);

      expect(result).toMatchObject({ ok: true, width: 1, height: 1 });

      const sha = result.ok ? result.sha256 : "";
      const stored = await assets.getAssetBySha(sha);

      expect(stored?.contentType).toBe("image/png");
      expect(Buffer.compare(Buffer.from(stored!.bytes), png)).toBe(0);

      const [event] = await harness.db
        .select()
        .from(tables.showerEvent)
        .where(eq(tables.showerEvent.id, 1));
      expect(event.cardAssetId).toBe(stored?.id);

      // The same file again reuses the row.
      await assets.storeCard(png);
      expect(await harness.db.select().from(tables.showerAssets)).toHaveLength(1);
    });

    it("removing the card detaches it but keeps the image for emails already sent", async () => {
      const result = await assets.storeCard(png);
      const sha = result.ok ? result.sha256 : "";

      await assets.removeCard();

      const [event] = await harness.db
        .select()
        .from(tables.showerEvent)
        .where(eq(tables.showerEvent.id, 1));
      expect(event.cardAssetId).toBeNull();
      expect(await assets.getAssetBySha(sha)).not.toBeNull();

      // An invitation can still be composed and sent, with no image in it.
      await add("Ann", "ann@example.com");
      const { sent, sender } = recorder();
      await sends.createBatch({ kind: "invite", note: "", includeDeclined: false });
      await sends.drainQueue({ sender, intervalMs: 0 });
      expect(sent).toHaveLength(1);
      expect(sent[0].html).not.toContain("/shower-assets/card/");

      // Uploading the same file again re-attaches it.
      await assets.storeCard(png);
      const [after] = await harness.db
        .select()
        .from(tables.showerEvent)
        .where(eq(tables.showerEvent.id, 1));
      expect(after.cardAssetId).not.toBeNull();
    });

    it("refuses files that are not PNG or JPEG, or are too large", async () => {
      expect(await assets.storeCard(Buffer.from("<svg/>"))).toEqual({
        ok: false,
        message: "File must be a PNG or JPEG image.",
      });
      expect(await assets.storeCard(Buffer.alloc(0))).toMatchObject({ ok: false });
      expect(
        await assets.storeCard(Buffer.alloc(assets.MAX_CARD_BYTES + 1)),
      ).toEqual({ ok: false, message: "File exceeds 5 MB." });
      expect(await assets.getAssetBySha("../../etc/passwd")).toBeNull();
    });
  });
});
