import { describe, expect, it } from "vitest";

import { SHOWER_BLAST_KINDS } from "@/lib/db/schema";

import {
  MAX_EMAIL_HTML_BYTES,
  buildSubject,
  escapeHtml,
  normalizeAccent,
  readableTextOn,
  renderHostNotice,
  renderShowerEmail,
  type TemplateInput,
} from "../email-template";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";

function input(overrides: Partial<TemplateInput> = {}): TemplateInput {
  return {
    kind: "invite",
    event: {
      title: "Bridal Shower for Anna",
      hostNames: "Maria & Sophie",
      startsAt: new Date("2027-03-14T21:00:00Z"),
      endsAt: new Date("2027-03-15T00:00:00Z"),
      timezone: "America/Vancouver",
      venueName: "The Garden Room",
      address: "12 Elm St\nVictoria, BC",
      mapUrl: null,
      detailsNote: "Parking at the rear.",
      // End of 1 March in BC, which is UTC-7 all year.
      rsvpDeadline: new Date("2027-03-02T06:59:59Z"),
      registryLinks: [{ label: "Registry A", url: "https://example.com/reg" }],
      registryInEmail: true,
      emailSubject: "Anna's bridal shower",
      emailMessage: "Line one.\nLine two.",
      accentColor: "#8a4f6d",
    },
    invitee: { name: "Jo Guest", token: TOKEN, status: "pending" },
    baseUrl: "https://site.example",
    card: { sha256: "a".repeat(64), width: 1200, height: 1680 },
    note: null,
    openToken: "open-token-0000000000a",
    ...overrides,
  };
}

describe("subject", () => {
  const event = { emailSubject: "Anna's bridal shower", title: "Bridal Shower for Anna" };

  it("prefixes by kind", () => {
    expect(buildSubject("invite", event)).toBe("Anna's bridal shower");
    expect(buildSubject("reminder", event)).toBe("Reminder: Anna's bridal shower");
    expect(buildSubject("update", event)).toBe("Updated: Anna's bridal shower");
    expect(buildSubject("cancellation", event)).toBe("Cancelled: Bridal Shower for Anna");
  });

  it("marks tests and falls back to the title", () => {
    expect(buildSubject("invite", event, true)).toBe("[Test] Anna's bridal shower");
    expect(buildSubject("invite", { emailSubject: " ", title: "Shower" })).toBe("Shower");
  });
});

describe("renderShowerEmail", () => {
  it.each(SHOWER_BLAST_KINDS)("%s renders both parts under the clip limit", (kind) => {
    const email = renderShowerEmail(input({ kind, note: "Start time moved." }));

    expect(email.html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(email.text.length).toBeGreaterThan(50);
    expect(Buffer.byteLength(email.html, "utf8")).toBeLessThan(MAX_EMAIL_HTML_BYTES);
    expect(email.html).not.toContain("undefined");
    expect(email.text).not.toContain("undefined");
    expect(email.html).not.toContain("null");
  });

  it("invitation shows the card, details in the event timezone, and links", () => {
    const email = renderShowerEmail(input());

    expect(email.html).toContain(`https://site.example/shower-assets/card/${"a".repeat(64)}`);
    expect(email.html).toContain('width="600" height="840"');
    expect(email.html).toContain("Sunday, March 14, 2027");
    expect(email.html).toContain("2:00 PM to 5:00 PM");
    expect(email.html).toContain("March 1, 2027");
    expect(email.html).toContain(`https://site.example/shower/${TOKEN}`);
    expect(email.html).toContain("Hosted by Maria &amp; Sophie");
    expect(email.html).toContain("Line one.<br>Line two.");
    expect(email.html).toContain("https://www.google.com/maps/search/");
    expect(email.html).toContain("Registry A");
    expect(email.html).toContain("#8a4f6d");
    expect(email.text).toContain("Date: Sunday, March 14, 2027");
    expect(email.text).toContain(`https://site.example/shower/${TOKEN}`);
    expect(email.preheader).toContain("Sunday, March 14, 2027");
  });

  it.each(SHOWER_BLAST_KINDS)("%s has no footer or unsubscribe link", (kind) => {
    const email = renderShowerEmail(input({ kind, note: "Note." }));

    for (const part of [email.html, email.text]) {
      expect(part).not.toContain("unsubscribe");
      expect(part).not.toContain("Stop emails");
      expect(part).not.toContain("Sent on behalf of");
      expect(part).not.toContain("Reply to this email");
    }
  });

  it("includes the pixel only when given an open token", () => {
    expect(renderShowerEmail(input()).html).toContain(
      "https://site.example/shower-assets/o/open-token-0000000000a.gif",
    );
    expect(renderShowerEmail(input({ openToken: null })).html).not.toContain(
      "/shower-assets/o/",
    );
  });

  it("escapes host-written and guest-facing text", () => {
    const base = input();
    const email = renderShowerEmail(
      input({
        event: {
          ...base.event,
          title: 'Shower <script>alert("x")</script>',
          emailMessage: "<img src=x onerror=alert(1)>",
          venueName: "A & B <b>",
        },
        note: "<i>note</i>",
        kind: "update",
      }),
    );

    expect(email.html).not.toContain("<script>");
    expect(email.html).not.toContain("<img src=x");
    expect(email.html).not.toContain("<i>note</i>");
    expect(email.html).toContain("&lt;script&gt;");
    expect(email.html).toContain("A &amp; B &lt;b&gt;");
  });

  it("drops registry links that are not https, or when switched off", () => {
    const base = input();
    const mixed = renderShowerEmail(
      input({
        event: {
          ...base.event,
          registryLinks: [
            { label: "Good", url: "https://ok.example" },
            { label: "Bad", url: "javascript:alert(1)" },
          ],
        },
      }),
    );

    expect(mixed.html).toContain("https://ok.example");
    expect(mixed.html).not.toContain("javascript:");

    const off = renderShowerEmail(
      input({ event: { ...base.event, registryInEmail: false } }),
    );

    expect(off.html).not.toContain("Registry A");
  });

  it("reminder carries the deadline banner and prefix", () => {
    const email = renderShowerEmail(input({ kind: "reminder" }));

    expect(email.subject).toBe("Reminder: Anna's bridal shower");
    expect(email.html).toContain("Please RSVP by March 1, 2027");
  });

  it("update shows the what-changed note above the details", () => {
    const email = renderShowerEmail(input({ kind: "update", note: "Start time moved." }));

    expect(email.html).toContain("Updated details");
    expect(email.html.indexOf("Start time moved.")).toBeLessThan(
      email.html.indexOf(">Date<"),
    );
  });

  it("cancellation has no card, no RSVP button and no details table", () => {
    const email = renderShowerEmail(
      input({ kind: "cancellation", note: "Sorry for the change." }),
    );

    expect(email.subject).toBe("Cancelled: Bridal Shower for Anna");
    expect(email.html).toContain("Event cancelled");
    expect(email.html).toContain("Sorry for the change.");
    expect(email.html).not.toContain("/shower-assets/card/");
    expect(email.html).not.toContain(">RSVP<");
    expect(email.html).not.toContain(">Location<");
  });

  it("labels the button by whether the guest has answered", () => {
    expect(renderShowerEmail(input()).html).toContain(">RSVP</a>");
    expect(
      renderShowerEmail(
        input({ invitee: { name: "Jo", token: TOKEN, status: "attending" } }),
      ).html,
    ).toContain(">View invitation</a>");
  });
});

describe("colour helpers", () => {
  it("falls back when the accent is not a hex colour", () => {
    expect(normalizeAccent("red")).toBe("#3f4a44");
    expect(normalizeAccent('#fff"><script>')).toBe("#3f4a44");
    expect(normalizeAccent("#AABBCC")).toBe("#aabbcc");
  });

  it("picks readable button text", () => {
    expect(readableTextOn("#000000")).toBe("#ffffff");
    expect(readableTextOn("#f7d9e3")).toBe("#1f1f1f");
  });

  it("escapes the five HTML-significant characters", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;",
    );
  });
});

describe("renderHostNotice", () => {
  it("states who answered, what, and the running totals", () => {
    const notice = renderHostNotice({
      eventTitle: "Bridal Shower for Anna",
      inviteeName: "Jo Guest",
      inviteeEmail: "jo@example.com",
      status: "attending",
      attendingCount: 2,
      guestNames: "Sam",
      noteToHost: "=HYPERLINK(1)",
      isFirstResponse: true,
      totals: { attendingPeople: 7, declined: 1, pending: 4 },
      adminUrl: "https://site.example/shower/admin/guests/3",
    });

    expect(notice.subject).toContain("Jo Guest");
    expect(notice.text).toContain("Answer: Attending (2)");
    expect(notice.text).toContain("Additional guests: Sam");
    // Plain text only: guest input is never interpreted as markup.
    expect(notice.text).toContain("Note: =HYPERLINK(1)");
    expect(notice.text).toContain("Attending: 7");
    expect(notice.text).toContain("Pending: 4");
  });
});
