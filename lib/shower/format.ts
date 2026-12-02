import { effectiveTimeZone } from "@/lib/rsvp/time";

/**
 * Date and time text for the shower. Everything is shown in the event's own
 * timezone; there is no per-guest conversion.
 */

/** "Saturday, March 14, 2026" */
export function formatLongDate(value: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: effectiveTimeZone(timeZone, value),
  }).format(value);
}

/** "March 1, 2026" */
export function formatDateOnly(value: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: effectiveTimeZone(timeZone, value),
  }).format(value);
}

/** "Sat Mar 14" */
export function formatShortDate(value: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: effectiveTimeZone(timeZone, value),
  }).formatToParts(value);

  const field = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${field("weekday")} ${field("month")} ${field("day")}`;
}

/** "2:00 PM" */
export function formatTime(value: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: effectiveTimeZone(timeZone, value),
  })
    .format(value)
    .replace(/ /g, " ");
}

/** "2:00 PM" or "2:00 PM to 5:00 PM" */
export function formatTimeRange(
  startsAt: Date,
  endsAt: Date | null | undefined,
  timeZone: string,
): string {
  const start = formatTime(startsAt, timeZone);

  if (!endsAt) {
    return start;
  }

  return `${start} to ${formatTime(endsAt, timeZone)}`;
}

/** Admin timestamps: "Mar 14, 2026, 2:05 PM", or a dash when absent. */
export function formatStamp(
  value: Date | null | undefined,
  timeZone: string,
): string {
  if (!value) {
    return "—";
  }

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: effectiveTimeZone(timeZone, value),
  })
    .format(value)
    .replace(/ /g, " ");
}

/** "about 4 min" style estimate for the send queue. */
export function formatDuration(seconds: number): string {
  if (seconds <= 0) {
    return "0 s";
  }

  if (seconds < 60) {
    return `${Math.ceil(seconds)} s`;
  }

  return `${Math.ceil(seconds / 60)} min`;
}
