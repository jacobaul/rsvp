import { describe, expect, it } from "vitest";

import {
  EVENT_TIME_ZONE,
  deadlineFromDateInput,
  deadlineToDateInput,
  formatEventDate,
} from "../time";

describe("deadlineFromDateInput", () => {
  it("stores the end of the chosen day in the event timezone", () => {
    const deadline = deadlineFromDateInput("2026-12-16")!;

    // 16 Dec is PST (UTC-8), so 23:59:59.999 local is 07:59:59.999Z next day.
    expect(deadline.toISOString()).toBe("2026-12-17T07:59:59.999Z");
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
    // PDT (UTC-7) in July, PST (UTC-8) in January.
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
    const lateOnTheDay = new Date("2026-12-17T07:00:00.000Z");
    expect(lateOnTheDay < deadline).toBe(true);

    // Just after midnight local the next day is outside it.
    const nextMorning = new Date("2026-12-17T08:30:00.000Z");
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
      "2026-12-17T07:59:59.999Z",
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
