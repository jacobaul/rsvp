import { effectiveEnd } from "./links";

/**
 * A single-event iCalendar file (RFC 5545). Times are emitted in UTC, which
 * every client converts to the viewer's zone, so no VTIMEZONE block is needed.
 */

export type IcsInput = {
  /** Stable across edits so a re-import replaces the entry. */
  uid: string;
  title: string;
  startsAt: Date;
  endsAt: Date | null;
  location: string;
  description: string;
  url?: string;
  /** Must increase whenever date, time or place changes. */
  sequence: number;
  cancelled: boolean;
  /** DTSTAMP; injectable so tests are deterministic. */
  now?: Date;
};

export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/**
 * Lines longer than 75 octets are split, with each continuation starting with
 * one space. Splitting is by byte length and never inside a UTF-8 sequence.
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();

  if (encoder.encode(line).length <= 75) {
    return line;
  }

  const pieces: string[] = [];
  let current = "";
  let currentBytes = 0;
  // The leading space on continuation lines counts toward their 75 octets.
  let limit = 75;

  for (const character of line) {
    const size = encoder.encode(character).length;

    if (currentBytes + size > limit) {
      pieces.push(current);
      current = "";
      currentBytes = 0;
      limit = 74;
    }

    current += character;
    currentBytes += size;
  }

  if (current) {
    pieces.push(current);
  }

  return pieces.join("\r\n ");
}

function utcStamp(value: Date): string {
  return value.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function buildIcs(input: IcsInput): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//rsvp//shower//EN",
    "CALSCALE:GREGORIAN",
    `METHOD:${input.cancelled ? "CANCEL" : "PUBLISH"}`,
    "BEGIN:VEVENT",
    `UID:${escapeIcsText(input.uid)}`,
    `DTSTAMP:${utcStamp(input.now ?? new Date())}`,
    `DTSTART:${utcStamp(input.startsAt)}`,
    `DTEND:${utcStamp(effectiveEnd(input.startsAt, input.endsAt))}`,
    `SEQUENCE:${input.sequence}`,
    `STATUS:${input.cancelled ? "CANCELLED" : "CONFIRMED"}`,
    `SUMMARY:${escapeIcsText(input.title)}`,
  ];

  if (input.location) {
    lines.push(`LOCATION:${escapeIcsText(input.location)}`);
  }

  if (input.description) {
    lines.push(`DESCRIPTION:${escapeIcsText(input.description)}`);
  }

  if (input.url) {
    lines.push(`URL:${input.url}`);
  }

  lines.push("END:VEVENT", "END:VCALENDAR");

  return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}
