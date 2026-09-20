/**
 * Everything guest-facing is expressed in the wedding's local time, not the
 * server's and not UTC.
 */
export const EVENT_TIME_ZONE = "America/Vancouver";

/**
 * How far the given instant's wall clock in `timeZone` sits from UTC, in
 * milliseconds. Positive east of Greenwich.
 */
function zoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);

  const field = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");

  // Hour comes back as 24 at midnight under hour12:false in some runtimes.
  const wallAsUtc = Date.UTC(
    field("year"),
    field("month") - 1,
    field("day"),
    field("hour") % 24,
    field("minute"),
    field("second"),
  );

  // formatToParts has no milliseconds, so compare against the whole second or
  // the offset comes out short and shifts the answer by up to a second.
  const wholeSeconds = Math.floor(instant.getTime() / 1000) * 1000;

  return wallAsUtc - wholeSeconds;
}

/**
 * The instant at which the given wall-clock time occurs in `timeZone`.
 *
 * The offset depends on the instant we are solving for, so this guesses using
 * UTC, corrects by the offset at that guess, then checks the answer once more.
 * The second pass matters only near a daylight-saving change.
 */
function zonedWallTimeToInstant(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  millisecond: number,
  timeZone: string,
): Date {
  const wallAsUtc = Date.UTC(
    year,
    month - 1,
    day,
    hour,
    minute,
    second,
    millisecond,
  );

  let instant = new Date(wallAsUtc - zoneOffsetMs(new Date(wallAsUtc), timeZone));
  const corrected = new Date(wallAsUtc - zoneOffsetMs(instant, timeZone));

  if (corrected.getTime() !== instant.getTime()) {
    instant = corrected;
  }

  return instant;
}

const DATE_INPUT = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Turns the `YYYY-MM-DD` value of a date input into the deadline instant:
 * the very end of that day in the event's timezone.
 *
 * "Reply by December 16" means guests have all of December 16, so the cutoff
 * is that day's last millisecond locally, not its first moment in UTC.
 */
export function deadlineFromDateInput(
  value: string,
  timeZone: string = EVENT_TIME_ZONE,
): Date | null {
  const match = DATE_INPUT.exec(value.trim());

  if (!match) {
    return null;
  }

  const [, year, month, day] = match;
  const instant = zonedWallTimeToInstant(
    Number(year),
    Number(month),
    Number(day),
    23,
    59,
    59,
    999,
    timeZone,
  );

  return Number.isNaN(instant.getTime()) ? null : instant;
}

/**
 * The `YYYY-MM-DD` value a date input should show for a stored deadline, read
 * in the event's timezone so it round-trips to the day the admin picked.
 */
export function deadlineToDateInput(
  deadline: Date | null | undefined,
  timeZone: string = EVENT_TIME_ZONE,
): string {
  if (!deadline || Number.isNaN(deadline.getTime())) {
    return "";
  }

  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(deadline);
}

/** Long-form deadline for guests, e.g. "December 16, 2026". */
export function formatEventDate(
  value: Date,
  timeZone: string = EVENT_TIME_ZONE,
): string {
  return new Intl.DateTimeFormat("en-CA", {
    dateStyle: "long",
    timeZone,
  }).format(value);
}
