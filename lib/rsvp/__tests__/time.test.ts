import { describe, expect, it } from "vitest";

import {
  EVENT_TIME_ZONE,
  deadlineFromDateInput,
  deadlineToDateInput,
  effectiveTimeZone,
  formatEventDate,
  instantFromDateTimeInput,
  instantToDateTimeInput,
} from "../time";

describe("deadlineFromDateInput", () => {
  it("stores the end of the chosen day in the event timezone", () => {
    const deadline = deadlineFromDateInput("2026-12-16")!;

    // BC stays on UTC-7 all year from 2026, so 23:59:59.999 local on 16 Dec
    // is 06:59:59.999Z the next day.
    expect(deadline.toISOString()).toBe("2026-12-17T06:59:59.999Z");
  });

  it("round-trips back to the same calendar day", () => {
    for (const day of ["2026-01-01", "2026-06-15", "2026-12-16", "2027-01-09"]) {
      const stored = deadlineFromDateInput(day)!;
      expect(deadlineToDateInput(stored)).toBe(day);
    }
  });

  it("displays as the day the admin picked, not the day before", () => {
    // The original bug: midnight UTC rendered as the previous evening locally.
    const deadline = deadlineFromDateInput("2026-12-16")!;
    expect(formatEventDate(deadline)).toBe("December 16, 2026");
  });

  it("handles daylight saving on both sides of the year", () => {
    // Before the change: PDT (UTC-7) in July 2026, PST (UTC-8) in January 2026.
    expect(deadlineFromDateInput("2026-07-15")!.toISOString()).toBe(
      "2026-07-16T06:59:59.999Z",
    );
    expect(deadlineFromDateInput("2026-01-15")!.toISOString()).toBe(
      "2026-01-16T07:59:59.999Z",
    );
  });

  it("handles the spring-forward and fall-back days themselves", () => {
    // 2026: DST starts 8 March, ends 1 November in Vancouver.
    for (const day of ["2026-03-08", "2026-11-01"]) {
      const stored = deadlineFromDateInput(day)!;
      expect(deadlineToDateInput(stored)).toBe(day);
    }
  });

  it("leaves a guest the whole of the deadline day", () => {
    const deadline = deadlineFromDateInput("2026-12-16")!;

    // 11pm local on the deadline day is still inside the window.
    const lateOnTheDay = new Date("2026-12-17T06:00:00.000Z");
    expect(lateOnTheDay < deadline).toBe(true);

    // Just after midnight local the next day is outside it.
    const nextMorning = new Date("2026-12-17T07:30:00.000Z");
    expect(nextMorning > deadline).toBe(true);
  });

  it("rejects anything that is not a date input value", () => {
    expect(deadlineFromDateInput("")).toBeNull();
    expect(deadlineFromDateInput("not a date")).toBeNull();
    expect(deadlineFromDateInput("2026-12")).toBeNull();
    expect(deadlineFromDateInput("16/12/2026")).toBeNull();
  });

  it("trims surrounding whitespace", () => {
    expect(deadlineFromDateInput("  2026-12-16  ")?.toISOString()).toBe(
      "2026-12-17T06:59:59.999Z",
    );
  });
});

describe("deadlineToDateInput", () => {
  it("returns an empty string for no deadline", () => {
    expect(deadlineToDateInput(null)).toBe("");
    expect(deadlineToDateInput(undefined)).toBe("");
    expect(deadlineToDateInput(new Date("nonsense"))).toBe("");
  });

  it("reads an instant in the event timezone, not UTC", () => {
    // Midnight UTC on the 16th is still the 15th in Vancouver.
    expect(deadlineToDateInput(new Date("2026-12-16T00:00:00.000Z"))).toBe(
      "2026-12-15",
    );
  });
});

describe("EVENT_TIME_ZONE", () => {
  it("is the venue's zone", () => {
    expect(EVENT_TIME_ZONE).toBe("America/Vancouver");
  });
});

describe("British Columbia's permanent UTC-7", () => {
  // These hold on any Node: a current one has the rule in its timezone data,
  // and an older one is corrected by effectiveTimeZone.
  it("keeps winter dates on UTC-7 from November 2026 onward", () => {
    expect(deadlineFromDateInput("2026-11-01")!.toISOString()).toBe(
      "2026-11-02T06:59:59.999Z",
    );
    expect(deadlineFromDateInput("2027-01-09")!.toISOString()).toBe(
      "2027-01-10T06:59:59.999Z",
    );
    expect(deadlineFromDateInput("2027-12-25")!.toISOString()).toBe(
      "2027-12-26T06:59:59.999Z",
    );
  });

  it("leaves dates before the change on the old rules", () => {
    expect(deadlineFromDateInput("2025-12-16")!.toISOString()).toBe(
      "2025-12-17T07:59:59.999Z",
    );
    expect(deadlineFromDateInput("2026-10-31")!.toISOString()).toBe(
      "2026-11-01T06:59:59.999Z",
    );
  });

  it("converts and formats a winter wall-clock time consistently", () => {
    const instant = instantFromDateTimeInput("2027-01-09T14:00", EVENT_TIME_ZONE)!;

    expect(instant.toISOString()).toBe("2027-01-09T21:00:00.000Z");
    expect(instantToDateTimeInput(instant, EVENT_TIME_ZONE)).toBe("2027-01-09T14:00");
  });

  it("does not touch other zones", () => {
    expect(effectiveTimeZone("America/Toronto", new Date("2027-01-09T12:00:00Z"))).toBe(
      "America/Toronto",
    );
    expect(
      instantFromDateTimeInput("2027-01-09T14:00", "America/Toronto")!.toISOString(),
    ).toBe("2027-01-09T19:00:00.000Z");
  });
});
