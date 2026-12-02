/**
 * Everything guest-facing is expressed in the wedding's local time, not the
 * server's and not UTC.
 */
export const EVENT_TIME_ZONE = "America/Vancouver";

/**
 * British Columbia stopped changing its clocks in 2026: most of the province,
 * `America/Vancouver`, stays on UTC-7 all year. The first moment that differs
 * from the old rules is when clocks would have gone back, 1 November 2026.
 *
 * Node takes its timezone rules from the ICU data it was built with, so a
 * Node older than the change (tz data before 2026b) still puts BC winters on
 * UTC-8, an hour out. `effectiveTimeZone` detects that and substitutes a
 * fixed UTC-7 zone, so the app is right whatever Node it runs on. On a
 * current Node the probe passes and nothing is substituted.
 */
const BC_PERMANENT_ZONE = "America/Vancouver";
const BC_OLD_RULES_DIVERGE_AT = Date.UTC(2026, 10, 1, 9, 0, 0);
// IANA "Etc" names have the sign reversed: this is UTC-7.
const FIXED_UTC_MINUS_7 = "Etc/GMT+7";

let runtimeHasStaleBcRules: boolean | undefined;

function bcRulesAreStale(): boolean {
  if (runtimeHasStaleBcRules === undefined) {
    // Noon UTC on 15 January 2027 is 5 AM in BC under the new rules, 4 AM
    // under the old ones.
    const hour = new Intl.DateTimeFormat("en-US", {
      timeZone: BC_PERMANENT_ZONE,
      hour: "numeric",
      hour12: false,
    }).format(new Date(Date.UTC(2027, 0, 15, 12, 0, 0)));

    runtimeHasStaleBcRules = Number(hour) % 24 === 4;
  }

  return runtimeHasStaleBcRules;
}

/** True when this Node's timezone data predates BC's permanent UTC-7. */
export function timeZoneDataIsStale(): boolean {
  return bcRulesAreStale();
}

/**
 * The zone to hand to `Intl` for `instant`. Every conversion and every
 * formatted date in the app goes through this.
 */
export function effectiveTimeZone(timeZone: string, instant: Date): string {
  if (
    timeZone === BC_PERMANENT_ZONE &&
    instant.getTime() >= BC_OLD_RULES_DIVERGE_AT &&
    bcRulesAreStale()
  ) {
    return FIXED_UTC_MINUS_7;
  }

  return timeZone;
}

/**
 * How far the given instant's wall clock in `timeZone` sits from UTC, in
 * milliseconds. Positive east of Greenwich.
 */
function zoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: effectiveTimeZone(timeZone, instant),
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
    timeZone: effectiveTimeZone(timeZone, deadline),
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
    timeZone: effectiveTimeZone(timeZone, value),
  }).format(value);
}

const DATETIME_INPUT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/;

/**
 * Turns the `YYYY-MM-DDTHH:mm` value of a datetime-local input into the
 * instant that wall-clock time occurs in `timeZone`.
 */
export function instantFromDateTimeInput(
  value: string,
  timeZone: string = EVENT_TIME_ZONE,
): Date | null {
  const match = DATETIME_INPUT.exec(value.trim());

  if (!match) {
    return null;
  }

  const [, year, month, day, hour, minute] = match;
  const instant = zonedWallTimeToInstant(
    Number(year),
    Number(month),
    Number(day),
    Number(hour),
    Number(minute),
    0,
    0,
    timeZone,
  );

  return Number.isNaN(instant.getTime()) ? null : instant;
}

/** The `YYYY-MM-DDTHH:mm` value a datetime-local input shows for an instant. */
export function instantToDateTimeInput(
  instant: Date | null | undefined,
  timeZone: string = EVENT_TIME_ZONE,
): string {
  if (!instant || Number.isNaN(instant.getTime())) {
    return "";
  }

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: effectiveTimeZone(timeZone, instant),
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(instant);

  const field = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "00";

  const hour = String(Number(field("hour")) % 24).padStart(2, "0");

  return `${field("year")}-${field("month")}-${field("day")}T${hour}:${field("minute")}`;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}
