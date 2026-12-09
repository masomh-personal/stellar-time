import { describe, expect, test } from "bun:test";
import {
    cronRunsBetween,
    matchesCron,
    nextCronRun,
    parseCron,
    previousCronRun,
    type CronExpression,
} from "../src/cron.js";

const zdt = (iso: string): Temporal.ZonedDateTime =>
    Temporal.ZonedDateTime.from(iso);
const inst = (iso: string): Temporal.Instant => Temporal.Instant.from(iso);

describe("cron", () => {
    test("parseCron supports 5-field, 6-field, presets, names, ranges, lists, and steps", () => {
        const weekdayMorning = parseCron("0 9 * * MON-FRI", {
            timeZone: "America/New_York",
        });
        expect(Object.isFrozen(weekdayMorning)).toBe(true);
        expect(weekdayMorning.hasSeconds).toBe(false);
        expect(weekdayMorning.seconds).toEqual([0]);
        expect(weekdayMorning.minutes).toEqual([0]);
        expect(weekdayMorning.hours).toEqual([9]);
        expect(weekdayMorning.daysOfWeek).toEqual([1, 2, 3, 4, 5]);
        expect(weekdayMorning.timeZone).toBe("America/New_York");
        expect(weekdayMorning.disambiguation).toBe("compatible");

        // 6-field with seconds & steps
        const every15Sec = parseCron("*/15 0-30/10 8,12 * JAN,JUN 5-7");
        expect(every15Sec.hasSeconds).toBe(true);
        expect(every15Sec.seconds).toEqual([0, 15, 30, 45]);
        expect(every15Sec.minutes).toEqual([0, 10, 20, 30]);
        expect(every15Sec.hours).toEqual([8, 12]);
        expect(every15Sec.months).toEqual([1, 6]);
        // 5-7 normalizes 7 (Sunday) -> 0
        expect(every15Sec.daysOfWeek).toEqual([0, 5, 6]);

        // Presets
        expect(parseCron("@yearly").months).toEqual([1]);
        expect(parseCron("@annually").daysOfMonth).toEqual([1]);
        expect(parseCron("@monthly").daysOfMonth).toEqual([1]);
        expect(parseCron("@weekly").daysOfWeek).toEqual([0]);
        expect(parseCron("@daily").hours).toEqual([0]);
        expect(parseCron("@midnight").minutes).toEqual([0]);
        expect(parseCron("@hourly").hours).toHaveLength(24);
    });

    test("matchesCron evaluates wall-clock fields, sub-seconds, and Vixie DOM/DOW OR semantics", () => {
        const weekdays = parseCron("30 9 * * MON-FRI", {
            timeZone: "America/New_York",
        });
        // 2026-06-15 is Monday
        expect(
            matchesCron(weekdays, zdt("2026-06-15T09:30:00[America/New_York]"))
        ).toBe(true);
        // Same instant expressed as Instant
        expect(matchesCron(weekdays, inst("2026-06-15T13:30:00Z"))).toBe(true);
        // Non-zero sub-seconds do not match
        expect(
            matchesCron(
                weekdays,
                zdt("2026-06-15T09:30:00.001[America/New_York]")
            )
        ).toBe(false);
        // Saturday does not match
        expect(
            matchesCron(weekdays, zdt("2026-06-13T09:30:00[America/New_York]"))
        ).toBe(false);

        // Vixie OR semantics: dayOfMonth = 15 OR dayOfWeek = Monday
        const orRule = parseCron("0 9 15 * MON", { timeZone: "UTC" });
        // 2026-06-08 is Monday (matches DOW)
        expect(matchesCron(orRule, inst("2026-06-08T09:00:00Z"))).toBe(true);
        // 2026-07-15 is Wednesday (matches DOM)
        expect(matchesCron(orRule, inst("2026-07-15T09:00:00Z"))).toBe(true);
        // 2026-07-16 is Thursday (matches neither)
        expect(matchesCron(orRule, inst("2026-07-16T09:00:00Z"))).toBe(false);
    });

    test("nextCronRun and previousCronRun handle boundaries, rollovers, 6-field seconds, and leap days", () => {
        const weekday = parseCron("30 9 * * MON-FRI", {
            timeZone: "America/New_York",
        });

        // Friday after 09:30 -> Monday 09:30
        expect(
            nextCronRun(
                weekday,
                zdt("2026-06-12T09:30:00[America/New_York]")
            )?.toString()
        ).toBe("2026-06-15T09:30:00-04:00[America/New_York]");

        // Inclusive boundary returns exact match
        expect(
            nextCronRun(weekday, zdt("2026-06-12T09:30:00[America/New_York]"), {
                inclusive: true,
            })?.toString()
        ).toBe("2026-06-12T09:30:00-04:00[America/New_York]");

        // Previous from Monday 09:30 (exclusive -> Friday, inclusive -> Monday)
        expect(
            previousCronRun(
                weekday,
                zdt("2026-06-15T09:30:00[America/New_York]")
            )?.toString()
        ).toBe("2026-06-12T09:30:00-04:00[America/New_York]");
        expect(
            previousCronRun(
                weekday,
                zdt("2026-06-15T09:30:00[America/New_York]"),
                { inclusive: true }
            )?.toString()
        ).toBe("2026-06-15T09:30:00-04:00[America/New_York]");

        // Leap day jump (Feb 29 across non-leap years)
        const leapDay = parseCron("0 12 29 2 *", { timeZone: "UTC" });
        expect(
            nextCronRun(leapDay, inst("2025-01-01T00:00:00Z"))?.toString()
        ).toBe("2028-02-29T12:00:00+00:00[UTC]");
        expect(
            previousCronRun(leapDay, inst("2028-01-01T00:00:00Z"))?.toString()
        ).toBe("2024-02-29T12:00:00+00:00[UTC]");

        // 6-field seconds
        const secCron = parseCron("15,45 * * * * *", { timeZone: "UTC" });
        expect(
            nextCronRun(secCron, inst("2026-06-15T10:00:15Z"))?.toString()
        ).toBe("2026-06-15T10:00:45+00:00[UTC]");
        expect(
            previousCronRun(secCron, inst("2026-06-15T10:00:15Z"))?.toString()
        ).toBe("2026-06-15T09:59:45+00:00[UTC]");

        // Month/year wrap-around forward and backward
        const decOnly = parseCron("5/20 14 31 12 *", { timeZone: "UTC" });
        expect(decOnly.minutes).toEqual([5, 25, 45]);
        expect(
            nextCronRun(decOnly, inst("2026-12-31T15:00:00Z"))?.toString()
        ).toBe("2027-12-31T14:05:00+00:00[UTC]");
        expect(
            previousCronRun(decOnly, inst("2026-01-01T00:00:00Z"))?.toString()
        ).toBe("2025-12-31T14:45:00+00:00[UTC]");

        // Day/hour/minute rollovers forward and backward
        const narrow = parseCron("10 8 15 3,6 *", { timeZone: "UTC" });
        expect(
            nextCronRun(narrow, inst("2026-03-15T08:10:00Z"))?.toString()
        ).toBe("2026-06-15T08:10:00+00:00[UTC]");
        expect(
            nextCronRun(narrow, inst("2026-03-15T08:05:00Z"))?.toString()
        ).toBe("2026-03-15T08:10:00+00:00[UTC]");
        expect(
            previousCronRun(narrow, inst("2026-06-15T08:10:00Z"))?.toString()
        ).toBe("2026-03-15T08:10:00+00:00[UTC]");
        expect(
            previousCronRun(narrow, inst("2026-06-15T08:05:00Z"))?.toString()
        ).toBe("2026-03-15T08:10:00+00:00[UTC]");
        expect(
            previousCronRun(narrow, inst("2026-06-15T07:00:00Z"))?.toString()
        ).toBe("2026-03-15T08:10:00+00:00[UTC]");
        expect(
            previousCronRun(narrow, inst("2026-04-01T10:00:00Z"))?.toString()
        ).toBe("2026-03-15T08:10:00+00:00[UTC]");

        // previousCronRun DST lookahead near spring-forward with disambiguation: "earlier"
        const springEarlierPrev = parseCron("30 2 * * *", {
            timeZone: "America/New_York",
            disambiguation: "earlier",
        });
        expect(
            previousCronRun(
                springEarlierPrev,
                zdt("2026-03-08T01:45:00[America/New_York]")
            )?.toString()
        ).toBe("2026-03-08T01:30:00-05:00[America/New_York]");
    });

    test("handles DST spring-forward and fall-back transitions cleanly", () => {
        // Spring-forward: 2026-03-08 02:30 does not exist in America/New_York
        const springCompat = parseCron("30 2 * * *", {
            timeZone: "America/New_York",
            disambiguation: "compatible",
        });
        expect(
            nextCronRun(
                springCompat,
                zdt("2026-03-08T00:00:00[America/New_York]")
            )?.toString()
        ).toBe("2026-03-08T03:30:00-04:00[America/New_York]");

        // Searching from inside the post-gap window (03:15) still finds 02:30 -> 03:30
        expect(
            nextCronRun(
                springCompat,
                zdt("2026-03-08T03:15:00[America/New_York]")
            )?.toString()
        ).toBe("2026-03-08T03:30:00-04:00[America/New_York]");

        // Spring-forward with disambiguation: "earlier" -> 01:30-05:00
        const springEarlier = parseCron("30 2 * * *", {
            timeZone: "America/New_York",
            disambiguation: "earlier",
        });
        expect(
            nextCronRun(
                springEarlier,
                zdt("2026-03-08T00:00:00[America/New_York]")
            )?.toString()
        ).toBe("2026-03-08T01:30:00-05:00[America/New_York]");

        // Spring-forward with disambiguation: "reject" throws RangeError
        const springReject = parseCron("30 2 * * *", {
            timeZone: "America/New_York",
            disambiguation: "reject",
        });
        expect(() =>
            nextCronRun(
                springReject,
                zdt("2026-03-08T00:00:00[America/New_York]")
            )
        ).toThrow(RangeError);

        // Fall-back: 2026-11-01 01:30 occurs twice in America/New_York
        const fallCompat = parseCron("30 1 * * *", {
            timeZone: "America/New_York",
            disambiguation: "compatible",
        });
        const fallLater = parseCron("30 1 * * *", {
            timeZone: "America/New_York",
            disambiguation: "later",
        });
        expect(
            nextCronRun(
                fallCompat,
                zdt("2026-11-01T00:00:00[America/New_York]")
            )?.toString()
        ).toBe("2026-11-01T01:30:00-04:00[America/New_York]");
        expect(
            nextCronRun(
                fallLater,
                zdt("2026-11-01T01:30:00-04:00[America/New_York]")
            )?.toString()
        ).toBe("2026-11-01T01:30:00-05:00[America/New_York]");

        // cronRunsBetween does not duplicate 03:00 when both 02:00 (shifted) and 03:00 resolve to 03:00-04:00
        const springBoth = parseCron("0 2,3 * * *", {
            timeZone: "America/New_York",
            disambiguation: "compatible",
        });
        const runs = Array.from(
            cronRunsBetween(
                springBoth,
                zdt("2026-03-08T00:00:00[America/New_York]"),
                zdt("2026-03-08T23:59:59[America/New_York]")
            )
        ).map((r) => r.toString());
        expect(runs).toEqual(["2026-03-08T03:00:00-04:00[America/New_York]"]);
    });

    test("cronRunsBetween streams lazily and validates boundaries eagerly", () => {
        const hourly = parseCron("0 * * * *", { timeZone: "UTC" });
        const runs = Array.from(
            cronRunsBetween(
                hourly,
                inst("2026-06-15T09:00:00Z"),
                inst("2026-06-15T12:00:00Z")
            )
        );
        expect(runs.map((r) => r.hour)).toEqual([9, 10, 11, 12]);

        // Eager validation before .next()
        expect(() =>
            cronRunsBetween(
                hourly,
                inst("2026-06-15T12:00:00Z"),
                inst("2026-06-15T09:00:00Z")
            )
        ).toThrow(RangeError);
    });

    test("rejects malformed expressions, impossible dates, and forged CronExpression objects", () => {
        expect(() => parseCron(123 as unknown as string)).toThrow(TypeError);
        expect(() => parseCron("")).toThrow(RangeError);
        expect(() => parseCron("0 9 * *")).toThrow(RangeError);
        expect(() => parseCron("0 9 * * * * *")).toThrow(RangeError);
        expect(() => parseCron("@nonexistent")).toThrow(RangeError);
        expect(() => parseCron("60 * * * *")).toThrow(RangeError);
        expect(() => parseCron("* 24 * * *")).toThrow(RangeError);
        expect(() => parseCron("* * 0 * *")).toThrow(RangeError);
        expect(() => parseCron("* * * 13 *")).toThrow(RangeError);
        expect(() => parseCron("* * * * 8")).toThrow(RangeError);
        expect(() => parseCron("10-5 * * * *")).toThrow(RangeError);
        expect(() => parseCron("*/0 * * * *")).toThrow(RangeError);
        expect(() => parseCron("*/abc * * * *")).toThrow(RangeError);
        expect(() => parseCron("*/5/2 * * * *")).toThrow(RangeError);
        expect(() => parseCron("1-2-3 * * * *")).toThrow(RangeError);
        expect(() => parseCron("abc * * * *")).toThrow(RangeError);
        expect(() => parseCron("1,,2 * * * *")).toThrow(RangeError);
        expect(parseCron("0 0 * * 7/1").daysOfWeek).toEqual([0]);
        expect(() => parseCron("0 0 31 2 *")).toThrow(RangeError);
        expect(() => parseCron("0 0 31 4,6,9,11 *")).toThrow(RangeError);
        expect(() =>
            parseCron("0 9 * * *", { timeZone: "Invalid/Zone" })
        ).toThrow(RangeError);
        expect(() =>
            parseCron("0 9 * * *", {
                disambiguation: "bogus" as "compatible",
            })
        ).toThrow(RangeError);

        // Forged CronExpression rejected by WeakMap brand
        const fake = {
            expression: "* * * * *",
            timeZone: "UTC",
            disambiguation: "compatible",
            hasSeconds: false,
            seconds: [0],
            minutes: [0],
            hours: [0],
            daysOfMonth: [1],
            months: [1],
            daysOfWeek: [0],
        } as unknown as CronExpression;
        expect(() => matchesCron(fake, inst("2026-01-01T00:00:00Z"))).toThrow(
            TypeError
        );
        expect(() => nextCronRun(fake, inst("2026-01-01T00:00:00Z"))).toThrow(
            TypeError
        );
    });
});
