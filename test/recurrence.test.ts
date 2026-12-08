import { describe, expect, test } from "bun:test";
import {
    createRecurrenceRule,
    nextOccurrence,
    occurrences,
    occurrencesBetween,
    parseRRule,
    previousOccurrence,
    toRRule,
    type RecurrenceRule,
} from "../src/recurrence.js";

const zdt = (iso: string): Temporal.ZonedDateTime =>
    Temporal.ZonedDateTime.from(iso);

describe("recurrence", () => {
    test("daily and weekly rules with interval, byWeekday, count, until, and exdates", () => {
        const daily = createRecurrenceRule({
            dtstart: zdt("2026-06-01T09:00[America/New_York]"),
            frequency: "daily",
            interval: 2,
            count: 4,
            exdates: [Temporal.PlainDate.from("2026-06-03")],
        });
        expect(
            [...occurrences(daily)].map((x) => x.toPlainDate().toString())
        ).toEqual(["2026-06-01", "2026-06-05", "2026-06-07", "2026-06-09"]);

        // Weekly Mon/Wed/Fri with exact ZonedDateTime exdate & until
        const weekly = createRecurrenceRule({
            dtstart: zdt("2026-06-01T10:00[UTC]"), // Monday
            frequency: "weekly",
            byWeekday: [1, 3, 5],
            until: zdt("2026-06-08T10:00[UTC]"),
            exdates: [zdt("2026-06-03T10:00[UTC]")],
        });
        expect(
            [...occurrences(weekly)].map((x) => x.toPlainDate().toString())
        ).toEqual(["2026-06-01", "2026-06-05", "2026-06-08"]);
    });

    test("monthly and yearly rules with byMonthDay (positive & negative) and nthWeekday", () => {
        // 3rd Tuesday of each month at 09:00 America/New_York (crosses spring-forward DST!)
        const thirdTue = createRecurrenceRule({
            dtstart: zdt("2026-01-01T09:00[America/New_York]"),
            frequency: "monthly",
            nthWeekday: { weekday: 2, nth: 3 },
            count: 4,
        });
        expect([...occurrences(thirdTue)].map((x) => x.toString())).toEqual([
            "2026-01-20T09:00:00-05:00[America/New_York]",
            "2026-02-17T09:00:00-05:00[America/New_York]",
            "2026-03-17T09:00:00-04:00[America/New_York]",
            "2026-04-21T09:00:00-04:00[America/New_York]",
        ]);

        // Last day of month (-1) handles Feb 28 / leap year Feb 29 cleanly
        const lastDay = createRecurrenceRule({
            dtstart: zdt("2024-01-31T17:00[UTC]"),
            frequency: "monthly",
            byMonthDay: [-1],
            count: 3,
        });
        expect(
            [...occurrences(lastDay)].map((x) => x.toPlainDate().toString())
        ).toEqual(["2024-01-31", "2024-02-29", "2024-03-31"]);

        // Last Friday of November (yearly with byMonth + nthWeekday -1)
        const yearly = createRecurrenceRule({
            dtstart: zdt("2026-01-01T08:00[UTC]"),
            frequency: "yearly",
            byMonth: [11],
            nthWeekday: { weekday: 5, nth: -1 },
            count: 2,
        });
        expect(
            [...occurrences(yearly)].map((x) => x.toPlainDate().toString())
        ).toEqual(["2026-11-27", "2027-11-26"]);

        // Yearly with byMonth + byMonthDay
        const semiAnnual = createRecurrenceRule({
            dtstart: zdt("2026-01-01T08:00[UTC]"),
            frequency: "yearly",
            byMonth: [1, 7],
            byMonthDay: [15],
            count: 3,
        });
        expect(
            [...occurrences(semiAnnual)].map((x) => x.toPlainDate().toString())
        ).toEqual(["2026-01-15", "2026-07-15", "2027-01-15"]);
    });

    test("DST disambiguation policies on spring-forward gap and fall-back fold", () => {
        // Spring-forward gap: 2026-03-08 02:30 does not exist in America/New_York
        const gapCompat = createRecurrenceRule({
            dtstart: zdt("2026-03-07T02:30[America/New_York]"),
            frequency: "daily",
            count: 3,
            disambiguation: "compatible",
        });
        expect([...occurrences(gapCompat)].map((x) => x.toString())).toEqual([
            "2026-03-07T02:30:00-05:00[America/New_York]",
            "2026-03-08T03:30:00-04:00[America/New_York]",
            "2026-03-09T02:30:00-04:00[America/New_York]",
        ]);

        const gapReject = createRecurrenceRule({
            dtstart: zdt("2026-03-07T02:30[America/New_York]"),
            frequency: "daily",
            count: 2,
            disambiguation: "reject",
        });
        expect(() => [...occurrences(gapReject)]).toThrow(RangeError);

        // Fall-back fold: 2026-11-01 01:30 occurs twice in America/New_York
        const foldEarlier = createRecurrenceRule({
            dtstart: zdt("2026-10-31T01:30[America/New_York]"),
            frequency: "daily",
            count: 2,
            disambiguation: "earlier",
        });
        const foldLater = createRecurrenceRule({
            dtstart: zdt("2026-10-31T01:30[America/New_York]"),
            frequency: "daily",
            count: 2,
            disambiguation: "later",
        });
        expect([...occurrences(foldEarlier)][1]!.offset).toBe("-04:00");
        expect([...occurrences(foldLater)][1]!.offset).toBe("-05:00");
    });

    test("occurrencesBetween, nextOccurrence, and previousOccurrence query lazily", () => {
        const rule = createRecurrenceRule({
            dtstart: zdt("2026-06-01T09:00[UTC]"),
            frequency: "daily",
            count: 10,
        });

        const between = [
            ...occurrencesBetween(
                rule,
                zdt("2026-06-03T09:00[UTC]"),
                zdt("2026-06-05T09:00[UTC]")
            ),
        ];
        expect(between.map((x) => x.day)).toEqual([3, 4, 5]);

        const halfOpen = [
            ...occurrencesBetween(
                rule,
                zdt("2026-06-03T09:00[UTC]"),
                zdt("2026-06-05T09:00[UTC]"),
                { inclusive: false }
            ),
        ];
        expect(halfOpen.map((x) => x.day)).toEqual([3, 4]);

        expect(nextOccurrence(rule, zdt("2026-06-03T09:00[UTC]"))?.day).toBe(4);
        expect(
            nextOccurrence(rule, zdt("2026-06-03T09:00[UTC]"), {
                inclusive: true,
            })?.day
        ).toBe(3);
        expect(nextOccurrence(rule, zdt("2026-06-20T09:00[UTC]"))).toBeNull();

        expect(
            previousOccurrence(rule, zdt("2026-06-03T09:00[UTC]"))?.day
        ).toBe(2);
        expect(
            previousOccurrence(rule, zdt("2026-06-03T09:00[UTC]"), {
                inclusive: true,
            })?.day
        ).toBe(3);
        expect(
            previousOccurrence(rule, zdt("2026-06-01T08:00[UTC]"))
        ).toBeNull();
        expect(
            previousOccurrence(rule, zdt("2026-06-20T09:00[UTC]"))?.day
        ).toBe(10);
    });

    test("parseRRule and toRRule round-trip RFC 5545 strings", () => {
        const dtstart = zdt("2026-01-01T09:00[America/New_York]");

        const r1 = parseRRule(
            "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR;COUNT=10;WKST=SU",
            dtstart
        );
        expect(toRRule(r1)).toBe(
            "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR;COUNT=10;WKST=SU"
        );

        const r2 = parseRRule(
            "FREQ=MONTHLY;BYDAY=3TU;UNTIL=20261231T235959Z",
            dtstart
        );
        expect(toRRule(r2)).toBe(
            "FREQ=MONTHLY;BYDAY=3TU;UNTIL=20261231T235959Z"
        );

        const r3 = parseRRule(
            "FREQ=YEARLY;BYMONTH=1,7;BYMONTHDAY=1,-1;UNTIL=20281231",
            dtstart,
            {
                disambiguation: "earlier",
                exdates: [Temporal.PlainDate.from("2026-01-01")],
            }
        );
        expect(r3.disambiguation).toBe("earlier");
        expect(toRRule(r3)).toBe(
            "FREQ=YEARLY;BYMONTH=1,7;BYMONTHDAY=1,-1;UNTIL=20281231T235959Z"
        );
    });

    test("error boundaries reject invalid options, rules, bounds, and malformed RRULEs", () => {
        const dtstart = zdt("2026-06-01T09:00[UTC]");

        expect(() =>
            createRecurrenceRule(
                null as unknown as {
                    dtstart: Temporal.ZonedDateTime;
                    frequency: "daily";
                }
            )
        ).toThrow(TypeError);
        expect(() =>
            createRecurrenceRule({
                dtstart,
                frequency: "hourly" as unknown as "daily",
            })
        ).toThrow(RangeError);
        expect(() =>
            createRecurrenceRule({ dtstart, frequency: "daily", interval: 0 })
        ).toThrow(RangeError);
        expect(() =>
            createRecurrenceRule({
                dtstart,
                frequency: "daily",
                interval: "2" as unknown as number,
            })
        ).toThrow(TypeError);
        expect(() =>
            createRecurrenceRule({
                dtstart,
                frequency: "daily",
                count: 5,
                until: dtstart,
            })
        ).toThrow(RangeError);
        expect(() =>
            createRecurrenceRule({
                dtstart,
                frequency: "weekly",
                byWeekday: [],
            })
        ).toThrow(RangeError);
        expect(() =>
            createRecurrenceRule({
                dtstart,
                frequency: "monthly",
                byMonthDay: [0],
            })
        ).toThrow(RangeError);
        expect(() =>
            createRecurrenceRule({
                dtstart,
                frequency: "yearly",
                byMonth: [13],
            })
        ).toThrow(RangeError);
        expect(() =>
            createRecurrenceRule({
                dtstart,
                frequency: "monthly",
                nthWeekday: { weekday: 1, nth: 0 as unknown as 1 },
            })
        ).toThrow(RangeError);
        expect(() =>
            createRecurrenceRule({
                dtstart,
                frequency: "daily",
                disambiguation: "invalid" as unknown as "compatible",
            })
        ).toThrow(RangeError);
        expect(() =>
            createRecurrenceRule({
                dtstart,
                frequency: "daily",
                exdates: ["2026-06-01" as unknown as Temporal.PlainDate],
            })
        ).toThrow(TypeError);

        expect(() => [...occurrences({} as unknown as RecurrenceRule)]).toThrow(
            TypeError
        );
        const valid = createRecurrenceRule({
            dtstart,
            frequency: "daily",
            count: 3,
        });
        expect(() => [
            ...occurrencesBetween(
                valid,
                zdt("2026-06-05T09:00[UTC]"),
                zdt("2026-06-01T09:00[UTC]")
            ),
        ]).toThrow(RangeError);

        // Malformed RRULE strings
        expect(() => parseRRule("", dtstart)).toThrow(RangeError);
        expect(() => parseRRule("BADSEGMENT", dtstart)).toThrow(RangeError);
        expect(() => parseRRule("INTERVAL=2", dtstart)).toThrow(RangeError);
        expect(() => parseRRule("FREQ=HOURLY", dtstart)).toThrow(RangeError);
        expect(() => parseRRule("FREQ=DAILY;INTERVAL=abc", dtstart)).toThrow(
            RangeError
        );
        expect(() => parseRRule("FREQ=DAILY;COUNT=abc", dtstart)).toThrow(
            RangeError
        );
        expect(() => parseRRule("FREQ=DAILY;UNTIL=bad", dtstart)).toThrow(
            RangeError
        );
        expect(() => parseRRule("FREQ=WEEKLY;BYDAY=XX", dtstart)).toThrow(
            RangeError
        );
        expect(() =>
            parseRRule("FREQ=MONTHLY;BYMONTHDAY=abc", dtstart)
        ).toThrow(RangeError);
        expect(() => parseRRule("FREQ=YEARLY;BYMONTH=abc", dtstart)).toThrow(
            RangeError
        );
        expect(() => parseRRule("FREQ=WEEKLY;WKST=XX", dtstart)).toThrow(
            RangeError
        );
        expect(() => parseRRule("FREQ=DAILY;FOO=BAR", dtstart)).toThrow(
            RangeError
        );
    });
});
