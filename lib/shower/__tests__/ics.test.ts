import { describe, expect, it } from "vitest";

import { buildIcs, escapeIcsText, foldIcsLine } from "../ics";

const base = {
  uid: "shower-event-1@example.com",
  title: "Bridal Shower for Anna",
  startsAt: new Date("2027-03-14T21:00:00Z"),
  endsAt: new Date("2027-03-15T00:00:00Z"),
  location: "The Garden Room, 12 Elm St, Victoria",
  description: "Parking at the rear.\nDetails and RSVP: https://example.com/shower/abc",
  sequence: 2,
  cancelled: false,
  now: new Date("2027-01-01T00:00:00Z"),
};

describe("escapeIcsText", () => {
  it("escapes backslash, semicolon, comma and newlines", () => {
    expect(escapeIcsText("a\\b; c, d\ne\r\nf")).toBe("a\\\\b\; c\\, d\\ne\\nf");
  });
});

describe("foldIcsLine", () => {
  it("leaves a short line alone", () => {
    expect(foldIcsLine("SUMMARY:Short")).toBe("SUMMARY:Short");
  });

  it("folds at 75 octets with a leading space on continuations", () => {
    const folded = foldIcsLine(`DESCRIPTION:${"x".repeat(200)}`);
    const lines = folded.split("\r\n");
    const encoder = new TextEncoder();

    expect(lines.length).toBeGreaterThan(1);

    for (const [index, line] of lines.entries()) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);

      if (index > 0) {
        expect(line.startsWith(" ")).toBe(true);
      }
    }

    // Unfolding restores the original.
    expect(folded.replace(/\r\n /g, "")).toBe(`DESCRIPTION:${"x".repeat(200)}`);
  });

  it("never splits a multi-byte character", () => {
    const original = `SUMMARY:${"é".repeat(80)}`;
    const folded = foldIcsLine(original);
    const encoder = new TextEncoder();

    for (const line of folded.split("\r\n")) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }

    expect(folded.replace(/\r\n /g, "")).toBe(original);
  });
});

describe("buildIcs", () => {
  it("emits one confirmed event in UTC with CRLF line endings", () => {
    const ics = buildIcs(base);

    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("METHOD:PUBLISH");
    expect(ics).toContain("UID:shower-event-1@example.com");
    expect(ics).toContain("DTSTAMP:20270101T000000Z");
    expect(ics).toContain("DTSTART:20270314T210000Z");
    expect(ics).toContain("DTEND:20270315T000000Z");
    expect(ics).toContain("SEQUENCE:2");
    expect(ics).toContain("STATUS:CONFIRMED");
    expect(ics).toContain("SUMMARY:Bridal Shower for Anna");
    expect(ics).toContain("LOCATION:The Garden Room\\, 12 Elm St\\, Victoria");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    // No bare LF anywhere.
    expect(ics.replace(/\r\n/g, "")).not.toContain("\n");
  });

  it("escapes newlines inside the description", () => {
    const unfolded = buildIcs(base).replace(/\r\n /g, "");

    expect(unfolded).toContain(
      "DESCRIPTION:Parking at the rear.\\nDetails and RSVP: https://example.com/shower/abc",
    );
  });

  it("defaults to a three hour event when there is no end", () => {
    expect(buildIcs({ ...base, endsAt: null })).toContain("DTEND:20270315T000000Z");
    expect(
      buildIcs({ ...base, startsAt: new Date("2027-03-14T18:00:00Z"), endsAt: null }),
    ).toContain("DTEND:20270314T210000Z");
  });

  it("marks a cancelled event so clients remove it", () => {
    const ics = buildIcs({ ...base, cancelled: true, sequence: 3 });

    expect(ics).toContain("METHOD:CANCEL");
    expect(ics).toContain("STATUS:CANCELLED");
    expect(ics).toContain("SEQUENCE:3");
  });
});
