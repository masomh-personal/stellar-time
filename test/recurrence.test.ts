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
        // RFC 5545 §3.8.5.1: COUNT=4 generates 4 candidates (Jun 1, 3, 5, 7); EXDATE removes Jun 3 -> 3 occurrences
        const daily = createRecurrenceRule({
            dtstart: zdt("2026-06-01T09:00[America/New_York]"),
            frequency: "daily",
            interval: 2,
            count: 4,
            exdates: [Temporal.PlainDate.from("2026-06-03")],
        });
        expect(
            [...occurrences(daily)].map((x) => x.toPlainDate().toString())
        ).toEqual(["2026-06-01", "2026-06-05", "2026-06-07"]);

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
        // Preserve local end-of-day, including its fractional second.
        expect(toRRule(r3)).toBe(
            "FREQ=YEARLY;BYMONTH=1,7;BYMONTHDAY=1,-1;UNTIL=20281231"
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
        // Duplicate RRULE property
        expect(() =>
            parseRRule("FREQ=DAILY;INTERVAL=1;INTERVAL=2", dtstart)
        ).toThrow(RangeError);

        // Eager generator validation (throws before calling .next())
        expect(() => occurrences({} as unknown as RecurrenceRule)).toThrow(
            TypeError
        );
        expect(() =>
            occurrencesBetween(
                valid,
                zdt("2026-06-05T09:00[UTC]"),
                zdt("2026-06-01T09:00[UTC]")
            )
        ).toThrow(RangeError);

        // Forged RecurrenceRule rejected by private WeakSet brand
        const forged = {
            dtstart,
            frequency: "daily",
            interval: 1,
            exdates: [],
            disambiguation: "compatible",
            weekStartsOn: 1,
        } as unknown as RecurrenceRule;
        expect(() => occurrences(forged)).toThrow(TypeError);
    });

    test("supports cross-frequency selectors and rejects conflicting/unsupported combinations", () => {
        // Daily + BYDAY (weekdays only: skips Saturday Jun 6 & Sunday Jun 7)
        const weekdays = parseRRule(
            "FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR;COUNT=7",
            zdt("2026-06-01T09:00[UTC]")
        );
        expect(
            [...occurrences(weekdays)].map((x) => x.toPlainDate().toString())
        ).toEqual([
            "2026-06-01",
            "2026-06-02",
            "2026-06-03",
            "2026-06-04",
            "2026-06-05",
            "2026-06-08",
            "2026-06-09",
        ]);

        // Monthly + BYDAY (every Mon/Wed/Fri in June 2026)
        const monthlyByDay = parseRRule(
            "FREQ=MONTHLY;BYDAY=MO,WE,FR;COUNT=5",
            zdt("2026-06-01T09:00[UTC]")
        );
        expect(
            [...occurrences(monthlyByDay)].map((x) =>
                x.toPlainDate().toString()
            )
        ).toEqual([
            "2026-06-01",
            "2026-06-03",
            "2026-06-05",
            "2026-06-08",
            "2026-06-10",
        ]);

        // Yearly + BYMONTH=11 + BYDAY=TH (all Thursdays in Nov 2026)
        const novThursdays = parseRRule(
            "FREQ=YEARLY;BYMONTH=11;BYDAY=TH;COUNT=4",
            zdt("2026-11-01T09:00[UTC]")
        );
        expect(
            [...occurrences(novThursdays)].map((x) =>
                x.toPlainDate().toString()
            )
        ).toEqual(["2026-11-05", "2026-11-12", "2026-11-19", "2026-11-26"]);

        // Monthly + byMonthDay + byWeekday (Friday the 13th!)
        const friday13 = createRecurrenceRule({
            dtstart: zdt("2026-01-01T09:00[UTC]"),
            frequency: "monthly",
            byMonthDay: [13],
            byWeekday: [5],
            count: 3,
        });
        expect(
            [...occurrences(friday13)].map((x) => x.toPlainDate().toString())
        ).toEqual(["2026-02-13", "2026-03-13", "2026-11-13"]);

        // Optional '+' prefix on BYDAY nth
        const plusNth = parseRRule(
            "FREQ=MONTHLY;BYDAY=+3TU;COUNT=2",
            zdt("2026-01-01T09:00[UTC]")
        );
        expect(
            [...occurrences(plusNth)].map((x) => x.toPlainDate().toString())
        ).toEqual(["2026-01-20", "2026-02-17"]);

        // Conflicting / unsupported selector combinations throw RangeError
        const dtstart = zdt("2026-01-01T09:00[UTC]");
        expect(() =>
            createRecurrenceRule({
                dtstart,
                frequency: "daily",
                nthWeekday: { weekday: 1, nth: 1 },
            })
        ).toThrow(RangeError);
        expect(() =>
            createRecurrenceRule({
                dtstart,
                frequency: "weekly",
                nthWeekday: { weekday: 1, nth: 1 },
            })
        ).toThrow(RangeError);
        expect(() =>
            createRecurrenceRule({
                dtstart,
                frequency: "monthly",
                byMonthDay: [15],
                nthWeekday: { weekday: 1, nth: 1 },
            })
        ).toThrow(RangeError);
        expect(() =>
            createRecurrenceRule({
                dtstart,
                frequency: "monthly",
                byWeekday: [1],
                nthWeekday: { weekday: 1, nth: 1 },
            })
        ).toThrow(RangeError);
    });

    test("terminates cleanly on impossible or never-matching rules without crashing", () => {
        // Statically impossible Feb 31 rejected upfront
        expect(() =>
            parseRRule(
                "FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=31;COUNT=1",
                zdt("2026-01-01T09:00[UTC]")
            )
        ).toThrow(RangeError);

        // Dynamically never-matching: odd-year INTERVAL=2 on Feb 29
        const oddLeap = parseRRule(
            "FREQ=YEARLY;INTERVAL=2;BYMONTH=2;BYMONTHDAY=29;COUNT=1",
            zdt("2025-01-01T09:00[UTC]")
        );
        expect([...occurrences(oddLeap)]).toEqual([]);

        // Dynamically never-matching: odd-year INTERVAL=2 on 5th Monday of Feb (only exists in leap years)
        const oddFeb5Mo = parseRRule(
            "FREQ=YEARLY;INTERVAL=2;BYMONTH=2;BYDAY=5MO;COUNT=1",
            zdt("2025-01-01T09:00[UTC]")
        );
        expect([...occurrences(oddFeb5Mo)]).toEqual([]);

        // UNTIL before dtstart on sparse rule returns [] immediately
        const untilBefore = createRecurrenceRule({
            dtstart: zdt("2026-06-01T09:00[UTC]"),
            frequency: "yearly",
            byMonth: [2],
            byMonthDay: [29],
            until: zdt("2026-01-01T00:00[UTC]"),
        });
        expect([...occurrences(untilBefore)]).toEqual([]);
    });

    test("preserves dtstart on DST fall-back fold and resolves date-only UNTIL in local timezone", () => {
        // 2026-11-01 01:30 occurs twice in America/New_York (-04:00 and -05:00)
        const foldLater = zdt("2026-11-01T01:30:00-05:00[America/New_York]");
        const compat = createRecurrenceRule({
            dtstart: foldLater,
            frequency: "daily",
            count: 2,
            disambiguation: "compatible",
        });
        const compatOccs = [...occurrences(compat)];
        expect(compatOccs[0]?.toString()).toBe(foldLater.toString());
        expect(compatOccs).toHaveLength(2);

        const reject = createRecurrenceRule({
            dtstart: foldLater,
            frequency: "daily",
            count: 2,
            disambiguation: "reject",
        });
        const rejectOccs = [...occurrences(reject)];
        expect(rejectOccs[0]?.toString()).toBe(foldLater.toString());
        expect(rejectOccs).toHaveLength(2);

        // Date-only UNTIL=20261231 includes 18:00 in America/Los_Angeles (UTC-8)
        const la = parseRRule(
            "FREQ=DAILY;UNTIL=20261231",
            zdt("2026-12-30T18:00[America/Los_Angeles]")
        );
        expect(
            [...occurrences(la)].map((x) => x.toPlainDate().toString())
        ).toEqual(["2026-12-30", "2026-12-31"]);

        // Date-only UNTIL=20261231 excludes 08:00 on 2027-01-01 in Asia/Tokyo (UTC+9)
        const tokyo = parseRRule(
            "FREQ=DAILY;UNTIL=20261231",
            zdt("2026-12-30T08:00[Asia/Tokyo]")
        );
        expect(
            [...occurrences(tokyo)].map((x) => x.toPlainDate().toString())
        ).toEqual(["2026-12-30", "2026-12-31"]);

        // Date-only UNTIL=20261231 includes 23:59:59.500Z in UTC
        const utcSubsec = parseRRule(
            "FREQ=DAILY;UNTIL=20261231",
            zdt("2026-12-31T23:59:59.500[UTC]")
        );
        expect([...occurrences(utcSubsec)]).toHaveLength(1);
    });

    test("reject only affects projections inside the query", () => {
        const dtstart = zdt("2026-03-07T02:30[America/New_York]");
        const after = zdt("2026-03-09T02:30[America/New_York]");
        for (const text of ["FREQ=DAILY", "FREQ=DAILY;COUNT=4"]) {
            const rule = parseRRule(text, dtstart, {
                disambiguation: "reject",
            });
            expect([...occurrencesBetween(rule, dtstart, dtstart)]).toEqual([
                dtstart,
            ]);
            expect(
                [...occurrencesBetween(rule, after, after)].map((d) => d.day)
            ).toEqual([9]);
            expect(nextOccurrence(rule, after)?.day).toBe(10);
            expect(
                previousOccurrence(rule, dtstart, { inclusive: true })?.day
            ).toBe(7);
            expect(
                previousOccurrence(rule, after, { inclusive: true })?.day
            ).toBe(9);
            expect(() => previousOccurrence(rule, after)).toThrow(RangeError);
            expect(() => [...occurrencesBetween(rule, dtstart, after)]).toThrow(
                RangeError
            );
            const shifted = zdt("2026-03-08T03:30[America/New_York]");
            expect([
                ...occurrencesBetween(rule, dtstart, shifted, {
                    inclusive: false,
                }),
            ]).toHaveLength(1);
        }
        const fold = parseRRule(
            "FREQ=DAILY",
            zdt("2026-10-31T01:30[America/New_York]"),
            { disambiguation: "reject" }
        );
        for (const offset of ["-04:00", "-05:00"]) {
            const point = zdt(`2026-11-01T01:30${offset}[America/New_York]`);
            expect(() => [...occurrencesBetween(fold, point, point)]).toThrow(
                RangeError
            );
        }
    });

    test("Apia projects distinct instants before COUNT and EXDATE", () => {
        const dtstart = zdt("2011-12-29T09:00[Pacific/Apia]");
        for (const disambiguation of [
            "earlier",
            "compatible",
            "later",
        ] as const) {
            const rule = parseRRule("FREQ=DAILY;COUNT=3", dtstart, {
                disambiguation,
                exdates: [Temporal.PlainDate.from("2011-12-31")],
            });
            expect([...occurrences(rule)].map((d) => d.day)).toEqual([29, 1]);
            const skipped = parseRRule("FREQ=DAILY", dtstart, {
                disambiguation,
                exdates: [Temporal.PlainDate.from("2011-12-30")],
            });
            const last = zdt("2011-12-31T09:00[Pacific/Apia]");
            expect(
                [...occurrencesBetween(skipped, dtstart, last)].map(
                    (d) => d.day
                )
            ).toEqual([29, 31]);
            expect(
                previousOccurrence(skipped, last, { inclusive: true })?.day
            ).toBe(31);
        }
    });

    test("strides terminate within Gregorian and Temporal bounds", () => {
        const dtstart = zdt("2025-01-01T09:00[UTC]");
        for (const freq of ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]) {
            const rule = parseRRule(
                `FREQ=${freq};INTERVAL=${Number.MAX_SAFE_INTEGER};BYMONTH=2;BYMONTHDAY=29`,
                dtstart
            );
            expect(nextOccurrence(rule, dtstart)).toBeNull();
            const max = zdt("+275760-09-13T00:00[UTC]");
            const terminal = parseRRule(`FREQ=${freq}`, max);
            expect([...occurrencesBetween(terminal, max, max)]).toEqual([max]);
            expect(nextOccurrence(terminal, max)).toBeNull();
            const min = new Temporal.Instant(
                -8_640_000_000_000_000_000_000n
            ).toZonedDateTimeISO("-01:00");
            const first = parseRRule(`FREQ=${freq}`, min);
            expect(
                previousOccurrence(first, min, { inclusive: true })?.equals(min)
            ).toBe(true);
            expect(
                nextOccurrence(first, min)?.epochNanoseconds
            ).toBeGreaterThan(min.epochNanoseconds);
        }
        const last = zdt("+275760-09-12T18:00[UTC]");
        expect(nextOccurrence(parseRRule("FREQ=DAILY", last), last)).toBeNull();
        for (const [freq, interval] of [
            ["DAILY", 146097],
            ["WEEKLY", 20871],
            ["MONTHLY", 4800],
            ["YEARLY", 400],
        ]) {
            const impossible = parseRRule(
                `FREQ=${freq};INTERVAL=${interval};BYMONTH=2;BYMONTHDAY=29`,
                dtstart
            );
            expect(nextOccurrence(impossible, dtstart)).toBeNull();
        }
        const partial = parseRRule(
            "FREQ=YEARLY;INTERVAL=400;BYMONTH=1;BYMONTHDAY=1",
            dtstart.add({ days: 1 })
        );
        expect(nextOccurrence(partial, dtstart)?.year).toBe(2425);
    });

    test("strict grammar, safe counts, snapshots and serialization", () => {
        const dtstart = zdt("2025-01-01T09:00[UTC]");
        for (const tail of [
            ";",
            ";;COUNT=1",
            ";INTERVAL=9007199254740992",
            ";COUNT=9007199254740992",
            ";BYMONTH=001",
            ";BYMONTHDAY=001",
        ]) {
            expect(() => parseRRule(`FREQ=DAILY${tail}`, dtstart)).toThrow(
                RangeError
            );
        }
        for (const raw of [
            "2026-01-01T00:00:00.001Z",
            "+010000-01-01T00:00Z",
        ]) {
            const rule = createRecurrenceRule({
                frequency: "daily",
                dtstart,
                until: Temporal.Instant.from(raw),
            });
            expect(() => toRRule(rule)).toThrow(RangeError);
        }
        let reads = 0;
        const rule = createRecurrenceRule({
            frequency: "daily",
            dtstart,
            get count() {
                return ++reads;
            },
        });
        expect(rule.count).toBe(1);
        const base = { dtstart, frequency: "yearly" } as const;
        expect(() => createRecurrenceRule({ ...base, byMonthDay: [] })).toThrow(
            RangeError
        );
        expect(() => createRecurrenceRule({ ...base, byMonth: [] })).toThrow(
            RangeError
        );
        expect(() =>
            createRecurrenceRule({ ...base, nthWeekday: [] as never })
        ).toThrow(TypeError);
        expect(() =>
            createRecurrenceRule({ ...base, byWeekday: new Array(2) })
        ).toThrow();
        expect(() =>
            createRecurrenceRule({ ...base, exdates: new Array(2) })
        ).toThrow();
        expect(toRRule(parseRRule("FREQ=YEARLY;BYMONTHDAY=+1", dtstart))).toBe(
            "FREQ=YEARLY;BYMONTHDAY=1"
        );
        for (const key of [
            "interval",
            "exdates",
            "weekStartsOn",
            "disambiguation",
        ]) {
            expect(() =>
                createRecurrenceRule({
                    dtstart,
                    frequency: "daily",
                    [key]: null,
                })
            ).toThrow();
        }
        expect(() =>
            occurrencesBetween(rule, dtstart, dtstart, {
                inclusive: null as never,
            })
        ).toThrow(TypeError);
    });

    test("historical sparse reverse traversal preserves calendar and skips exclusions", () => {
        const dtstart = zdt("1900-01-01T09:00[UTC]").withCalendar("hebrew");
        const before = Temporal.Instant.from("2026-01-01T00:00Z");
        const leap = parseRRule("FREQ=DAILY;BYMONTH=2;BYMONTHDAY=29", dtstart, {
            exdates: [Temporal.PlainDate.from("2024-02-29")],
        });
        const prev = previousOccurrence(leap, before);
        expect(prev?.calendarId).toBe("hebrew");
        expect(prev?.toInstant().toString()).toBe("2020-02-29T09:00:00Z");
    });

    test("fast-forwards unbounded queries across decades", () => {
        const daily = createRecurrenceRule({
            dtstart: zdt("1970-01-01T09:00[UTC]"),
            frequency: "daily",
        });
        const next = nextOccurrence(daily, zdt("2026-06-15T00:00[UTC]"));
        const prev = previousOccurrence(daily, zdt("2026-06-15T00:00[UTC]"));
        const between = [
            ...occurrencesBetween(
                daily,
                zdt("2026-06-15T00:00[UTC]"),
                zdt("2026-06-17T23:59[UTC]")
            ),
        ];

        expect(next?.toPlainDate().toString()).toBe("2026-06-15");
        expect(prev?.toPlainDate().toString()).toBe("2026-06-14");
        expect(between.map((x) => x.toPlainDate().toString())).toEqual([
            "2026-06-15",
            "2026-06-16",
            "2026-06-17",
        ]);

        // Early null in previousOccurrence when before <= dtstart
        expect(
            previousOccurrence(daily, zdt("1969-12-31T23:59[UTC]"))
        ).toBeNull();
        expect(
            previousOccurrence(daily, zdt("1970-01-01T09:00[UTC]"))
        ).toBeNull();

        // Weekly, monthly, and yearly fast-forward + cross-frequency filters
        const weekly = createRecurrenceRule({
            dtstart: zdt("2000-01-03T09:00[UTC]"),
            frequency: "weekly",
            byWeekday: [1, 3],
            byMonth: [6],
            byMonthDay: [1, 3, 5, 8, 10, 15],
        });
        expect(
            nextOccurrence(weekly, zdt("2026-06-01T00:00[UTC]"))
                ?.toPlainDate()
                .toString()
        ).toBe("2026-06-01");

        const monthly = createRecurrenceRule({
            dtstart: zdt("2000-01-15T09:00[UTC]"),
            frequency: "monthly",
            byMonth: [6, 12],
        });
        expect(
            nextOccurrence(monthly, zdt("2026-01-01T00:00[UTC]"))
                ?.toPlainDate()
                .toString()
        ).toBe("2026-06-15");

        const yearly = createRecurrenceRule({
            dtstart: zdt("2000-06-15T09:00[UTC]"),
            frequency: "yearly",
        });
        expect(
            nextOccurrence(yearly, zdt("2026-01-01T00:00[UTC]"))
                ?.toPlainDate()
                .toString()
        ).toBe("2026-06-15");

        // Daily with byMonth + byMonthDay (positive & negative)
        const dailyFiltered = createRecurrenceRule({
            dtstart: zdt("2026-01-01T09:00[UTC]"),
            frequency: "daily",
            byMonth: [2],
            byMonthDay: [-1],
            until: zdt("2026-03-01T00:00[UTC]"),
        });
        expect(
            [...occurrences(dailyFiltered)].map((x) =>
                x.toPlainDate().toString()
            )
        ).toEqual(["2026-02-28"]);
    });
});
