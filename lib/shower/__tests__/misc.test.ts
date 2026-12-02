import { describe, expect, it } from "vitest";

import {
  instantFromDateTimeInput,
  instantToDateTimeInput,
} from "@/lib/rsvp/time";
import { parseEmailList, showerRsvpSchema } from "@/lib/validation/shower";

import { parseShowerCsv } from "../csv-import";
import { readImageInfo } from "../image-info";
import {
  googleCalendarUrl,
  isHttpsUrl,
  mapSearchUrl,
  resolveMapUrl,
} from "../links";
import { generateToken, isTokenShape } from "../tokens";

describe("tokens", () => {
  it("generates 22 url-safe characters, never the same twice", () => {
    const tokens = new Set(Array.from({ length: 500 }, () => generateToken()));

    expect(tokens.size).toBe(500);

    for (const token of tokens) {
      expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
      expect(isTokenShape(token)).toBe(true);
    }
  });

  it("rejects anything else before it reaches the database", () => {
    expect(isTokenShape("admin")).toBe(false);
    expect(isTokenShape("a".repeat(21))).toBe(false);
    expect(isTokenShape(`${"a".repeat(21)}/`)).toBe(false);
    expect(isTokenShape(`${"a".repeat(21)}'`)).toBe(false);
  });
});

describe("links", () => {
  it("accepts only https", () => {
    expect(isHttpsUrl("https://example.com/x")).toBe(true);
    expect(isHttpsUrl("http://example.com")).toBe(false);
    expect(isHttpsUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpsUrl("not a url")).toBe(false);
  });

  it("builds a map search from venue and address", () => {
    expect(mapSearchUrl("The Garden Room", "12 Elm St\nVictoria, BC")).toBe(
      "https://www.google.com/maps/search/?api=1&query=The%20Garden%20Room%2C%2012%20Elm%20St%2C%20Victoria%2C%20BC",
    );
  });

  it("prefers a valid override and ignores an unsafe one", () => {
    const event = { venueName: "Hall", address: "1 Road" };

    expect(resolveMapUrl({ ...event, mapUrl: "https://maps.example/x" })).toBe(
      "https://maps.example/x",
    );
    expect(resolveMapUrl({ ...event, mapUrl: "javascript:alert(1)" })).toContain(
      "google.com/maps/search",
    );
    expect(resolveMapUrl({ venueName: "", address: "", mapUrl: null })).toBeNull();
  });

  it("builds a Google Calendar link in UTC with a default end", () => {
    const url = new URL(
      googleCalendarUrl({
        title: "Shower & Tea",
        startsAt: new Date("2027-03-14T21:00:00Z"),
        endsAt: null,
        location: "Hall, 1 Road",
        details: "Notes",
      }),
    );

    expect(url.searchParams.get("action")).toBe("TEMPLATE");
    expect(url.searchParams.get("text")).toBe("Shower & Tea");
    expect(url.searchParams.get("dates")).toBe("20270314T210000Z/20270315T000000Z");
  });
});

describe("datetime-local conversion", () => {
  it("round-trips a wall-clock time in the event timezone", () => {
    const instant = instantFromDateTimeInput("2027-03-14T14:00", "America/Vancouver");

    expect(instant?.toISOString()).toBe("2027-03-14T21:00:00.000Z");
    expect(instantToDateTimeInput(instant, "America/Vancouver")).toBe("2027-03-14T14:00");
  });

  it("uses UTC-7 for a BC winter date, and handles midnight", () => {
    expect(
      instantFromDateTimeInput("2027-01-09T00:00", "America/Vancouver")?.toISOString(),
    ).toBe("2027-01-09T07:00:00.000Z");
    expect(
      instantToDateTimeInput(new Date("2027-01-09T07:00:00Z"), "America/Vancouver"),
    ).toBe("2027-01-09T00:00");
  });

  it("returns null for junk", () => {
    expect(instantFromDateTimeInput("tomorrow", "America/Vancouver")).toBeNull();
    expect(instantToDateTimeInput(null, "America/Vancouver")).toBe("");
  });
});

describe("readImageInfo", () => {
  it("reads a PNG header", () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );

    expect(readImageInfo(png)).toEqual({
      contentType: "image/png",
      width: 1,
      height: 1,
    });
  });

  it("reads a JPEG frame header past other segments", () => {
    const jpeg = Buffer.from([
      0xff, 0xd8,
      // APP0, length 4
      0xff, 0xe0, 0x00, 0x04, 0x00, 0x00,
      // SOF0, length 11, precision 8, height 0x0690 (1680), width 0x04b0 (1200)
      0xff, 0xc0, 0x00, 0x0b, 0x08, 0x06, 0x90, 0x04, 0xb0, 0x03, 0x00,
    ]);

    expect(readImageInfo(jpeg)).toEqual({
      contentType: "image/jpeg",
      width: 1200,
      height: 1680,
    });
  });

  it("rejects everything else, whatever it claims to be", () => {
    expect(readImageInfo(Buffer.from("GIF89a..........................."))).toBeNull();
    expect(readImageInfo(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(readImageInfo(Buffer.from("<?php echo 1; ?>"))).toBeNull();
    expect(readImageInfo(Buffer.alloc(0))).toBeNull();
    // A truncated JPEG with no frame header.
    expect(readImageInfo(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]))).toBeNull();
  });
});

describe("parseEmailList", () => {
  it("splits, trims, de-duplicates and reports invalid entries", () => {
    expect(parseEmailList(" a@x.com, b@x.com;A@x.com\nnope ")).toEqual({
      addresses: ["a@x.com", "b@x.com"],
      invalid: ["nope"],
    });
    expect(parseEmailList("")).toEqual({ addresses: [], invalid: [] });
  });
});

describe("showerRsvpSchema", () => {
  it("requires an answer", () => {
    const result = showerRsvpSchema.safeParse({ attending: undefined });

    expect(result.success).toBe(false);
  });

  it("defaults the count and trims text", () => {
    const result = showerRsvpSchema.parse({
      attending: "yes",
      guestNames: "  Sam ",
      noteToHost: "",
    });

    expect(result).toEqual({
      attending: "yes",
      attendingCount: 1,
      guestNames: "Sam",
      noteToHost: "",
    });
  });

  it("rejects a note over 500 characters", () => {
    expect(
      showerRsvpSchema.safeParse({ attending: "no", noteToHost: "x".repeat(501) }).success,
    ).toBe(false);
  });
});

describe("parseShowerCsv", () => {
  it("reads rows, defaults max_guests and tolerates header case", () => {
    const result = parseShowerCsv(
      "Name,Email,Phone,Max Guests\nAnn Smith,ann@example.com,,2\nBob,,555-0100,\n",
    );

    expect(result.errors).toEqual([]);
    expect(result.invitees).toEqual([
      { line: 2, name: "Ann Smith", email: "ann@example.com", phone: "", maxGuests: 2 },
      { line: 3, name: "Bob", email: "", phone: "555-0100", maxGuests: 1 },
    ]);
  });

  it("reports bad rows and in-file duplicate emails without merging", () => {
    const result = parseShowerCsv(
      [
        "name,email,max_guests",
        "Ann,ann@example.com,1",
        ",missing@example.com,1",
        "Cat,not-an-email,1",
        "Dan,dan@example.com,99",
        "Ann Again,ANN@example.com,1",
      ].join("\n"),
    );

    expect(result.invitees.map((row) => row.name)).toEqual(["Ann"]);
    expect(result.errors.map((error) => error.line)).toEqual([3, 4, 5, 6]);
    expect(result.errors[3].message).toContain("first seen on line 2");
  });

  it("requires the name column", () => {
    const result = parseShowerCsv("email\nann@example.com\n");

    expect(result.invitees).toEqual([]);
    expect(result.errors[0].message).toContain('"name" column');
  });
});

describe("toMailError", () => {
  it("treats an unknown mailbox as a bad address", async () => {
    const { toMailError } = await import("../mailer");
    const error = toMailError({
      responseCode: 550,
      command: "RCPT TO",
      response: "550 5.1.1 No such user here",
    });

    expect(error.recipientRejected).toBe(true);
  });

  it("does not blame the address for relay, login or policy refusals", async () => {
    const { toMailError } = await import("../mailer");

    for (const response of [
      "550 Relay not permitted",
      "550 5.7.1 Sender address rejected: not owned by user",
      "530 5.7.0 Authentication required",
      "554 5.7.1 Message blocked by policy",
      "550 Too many messages, rate limit exceeded",
    ]) {
      const error = toMailError({ responseCode: 550, command: "RCPT TO", response });

      expect(error.recipientRejected, response).toBe(false);
    }
  });

  it("names the missing login when a relay refusal follows no credentials", async () => {
    const { toMailError } = await import("../mailer");

    expect(
      toMailError(
        { responseCode: 550, command: "RCPT TO", response: "550 Relay not permitted" },
        { hasCredentials: false },
      ).message,
    ).toBe("550 Relay not permitted. SMTP_USER and SMTP_PASS are not both set.");

    expect(
      toMailError(
        { responseCode: 550, command: "RCPT TO", response: "550 Relay not permitted" },
        { hasCredentials: true },
      ).message,
    ).toBe("550 Relay not permitted");
  });

  it("treats temporary and connection failures as neither", async () => {
    const { toMailError } = await import("../mailer");

    expect(
      toMailError({ responseCode: 451, command: "RCPT TO", response: "451 Try later" })
        .recipientRejected,
    ).toBe(false);
    expect(toMailError({ code: "ETIMEDOUT", message: "Timeout" }).recipientRejected).toBe(
      false,
    );
  });
});
