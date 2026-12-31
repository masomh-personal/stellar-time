import { describe, expect, spyOn, test } from "bun:test";
import {
    addBusinessDays,
    businessHoursBetween,
    countBusinessDays,
    createBusinessCalendar,
} from "../src/business.js";
import { sortAsc, sortDesc } from "../src/compare.js";
import {
    cronRunsBetween,
    nextCronRun,
    parseCron,
    previousCronRun,
} from "../src/cron.js";
import { format } from "../src/format.js";
import { getOrCreateCached } from "../src/internal/cache.js";
import {
    eachInterval,
    gaps,
    instantInterval,
    intersectAll,
    merge,
    splitBy,
    subtractAll,
    zonedInterval,
} from "../src/interval.js";
import { parsePlainDate } from "../src/parse.js";
import {
    createRecurrenceRule,
    nextOccurrence,
    occurrencesBetween,
    previousOccurrence,
} from "../src/recurrence.js";

/**
 * Deterministic LCG pseudo-random generator so stress tests never depend on
 * `Math.random()` or wall-clock state.
 */
function createLcg(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state;
    };
}

describe("performance & algorithmic complexity guards", () => {
    test("compare: sortAsc and sortDesc scale at O(n log n) over 5,000 instants", () => {
        const nextRand = createLcg(42);
        const baseNs = Temporal.Instant.from(
            "2026-01-01T00:00:00Z"
        ).epochNanoseconds;
        const n = 5000;
        const input: Temporal.Instant[] = [];
        for (let i = 0; i < n; i++) {
            const offsetSec = BigInt(nextRand() % 31_536_000);
            input.push(
                Temporal.Instant.fromEpochNanoseconds(
                    baseNs + offsetSec * 1_000_000_000n
                )
            );
        }

        using comparisons = spyOn(Temporal.Instant, "compare");
        const asc = sortAsc(input);
        const desc = sortDesc(input);
        expect(comparisons.mock.calls.length).toBeLessThan(
            5 * n * Math.ceil(Math.log2(n))
        );

        expect(asc).toHaveLength(n);
        expect(desc).toHaveLength(n);
        expect(asc[0]!.epochNanoseconds <= asc[n - 1]!.epochNanoseconds).toBe(
            true
        );
        expect(desc[0]!.epochNanoseconds >= desc[n - 1]!.epochNanoseconds).toBe(
            true
        );
        expect(asc[0]!.epochNanoseconds).toBe(desc[n - 1]!.epochNanoseconds);
        expect(asc.map((v) => v.epochNanoseconds)).toEqual(
            desc.reverse().map((v) => v.epochNanoseconds)
        );
    });

    test("interval: merge and bounded gaps run in O(n log n) over 5,000 unsorted slots", () => {
        const nextRand = createLcg(1337);
        const base = Temporal.Instant.from("2026-01-01T00:00:00Z");
        const count = 5000;
        const slots = Array.from({ length: count }, (_, i) =>
            instantInterval(
                base.add({ hours: i * 2 }),
                base.add({ hours: i * 2 + 1 })
            )
        );
        // Deterministic Fisher-Yates shuffle
        for (let i = slots.length - 1; i > 0; i--) {
            const j = nextRand() % (i + 1);
            const tmp = slots[i]!;
            slots[i] = slots[j]!;
            slots[j] = tmp;
        }
        const bounds = instantInterval(base, base.add({ hours: count * 2 }));

        let reads = 0;
        const tracked = slots.map((slot) => ({
            ...slot,
            get start() {
                reads++;
                return slot.start;
            },
        }));
        const merged = merge(slots);
        const free = gaps(tracked, bounds);

        expect(merged).toHaveLength(count);
        expect(free).toHaveLength(count);
        expect(reads).toBeLessThan(10 * count * Math.ceil(Math.log2(count)));
        expect(
            free.every(
                (gap, i) =>
                    gap.start.equals(merged[i]!.end) &&
                    gap.end.equals(merged[i + 1]?.start ?? bounds.end)
            )
        ).toBe(true);
    });

    test("business: holiday-free shifts only step through residual weekdays", () => {
        const cal = createBusinessCalendar();
        const start = Temporal.PlainDate.from("1900-01-01");
        const end = Temporal.PlainDate.from("2900-12-31");

        using additions = spyOn(Temporal.PlainDate.prototype, "add");
        const counted = countBusinessDays(start, end, cal);
        const forward = addBusinessDays(
            Temporal.PlainDate.from("2026-01-01"),
            250_000,
            cal
        );
        const back = addBusinessDays(forward, -250_000, cal);

        // 1900-01-01..2900-12-31 = 365,610 days = 52,230 full weeks = 261,150 Mon-Fri days
        expect(counted).toBe(261_150);
        expect(back.toString()).toBe("2026-01-01");
        expect(additions.mock.calls.length).toBeLessThan(32);
    });

    test("business: full-year DST SLA calculation with holidays", () => {
        const ny = createBusinessCalendar({
            holidays: [
                {
                    kind: "fixed",
                    month: 1,
                    day: 1,
                    observance: "nearestWeekday",
                },
                { kind: "nthWeekday", month: 5, weekday: 1, nth: -1 },
                {
                    kind: "fixed",
                    month: 7,
                    day: 4,
                    observance: "nearestWeekday",
                },
                { kind: "nthWeekday", month: 11, weekday: 4, nth: 4 },
                {
                    kind: "fixed",
                    month: 12,
                    day: 25,
                    observance: "nearestWeekday",
                },
            ],
            workingHours: {
                start: Temporal.PlainTime.from("09:00"),
                end: Temporal.PlainTime.from("17:00"),
                timeZone: "America/New_York",
            },
        });

        const elapsed = businessHoursBetween(
            Temporal.ZonedDateTime.from("2026-01-01T00:00[America/New_York]"),
            Temporal.ZonedDateTime.from("2027-01-01T00:00[America/New_York]"),
            ny
        );

        // 261 weekdays in 2026 minus 5 observed holidays = 256 days * 8h = 2048h
        expect(elapsed.hours).toBe(2048);
        expect(elapsed.minutes).toBe(0);
    });

    test("recurrence: queries across 500 years project only nearby candidates", () => {
        const anchor = Temporal.ZonedDateTime.from(
            "1900-01-01T09:00[America/New_York]"
        );
        const target = Temporal.ZonedDateTime.from(
            "2400-06-15T00:00[America/New_York]"
        );
        const targetEnd = Temporal.ZonedDateTime.from(
            "2400-06-22T00:00[America/New_York]"
        );

        const daily = createRecurrenceRule({
            dtstart: anchor,
            frequency: "daily",
        });
        const weekly = createRecurrenceRule({
            dtstart: anchor,
            frequency: "weekly",
            byWeekday: [1, 3, 5],
        });
        const monthly = createRecurrenceRule({
            dtstart: anchor,
            frequency: "monthly",
            nthWeekday: { weekday: 2, nth: 3 },
        });
        const yearly = createRecurrenceRule({
            dtstart: anchor,
            frequency: "yearly",
            byMonth: [6],
            byMonthDay: [15],
        });

        using projections = spyOn(
            Temporal.PlainDateTime.prototype,
            "toZonedDateTime"
        );
        const dNext = nextOccurrence(daily, target);
        const dPrev = previousOccurrence(daily, target);
        const dWin = [...occurrencesBetween(daily, target, targetEnd)];
        const wNext = nextOccurrence(weekly, target);
        const mNext = nextOccurrence(monthly, target);
        const yNext = nextOccurrence(yearly, target);

        expect(dNext?.toPlainDate().toString()).toBe("2400-06-15");
        expect(dPrev?.toPlainDate().toString()).toBe("2400-06-14");
        expect(dWin).toHaveLength(7);
        expect(wNext?.toPlainDate().toString()).toBe("2400-06-16");
        expect(mNext?.toPlainDate().toString()).toBe("2400-06-20");
        expect(yNext?.toPlainDate().toString()).toBe("2400-06-15");
        expect(projections.mock.calls.length).toBeLessThan(100);
    });

    test("recurrence: sparse previous searches at most one year back for January 1", () => {
        const rule = createRecurrenceRule({
            dtstart: Temporal.ZonedDateTime.from(
                "1900-01-01T09:00[America/New_York]"
            ),
            frequency: "daily",
            byMonth: [1],
            byMonthDay: [1],
        });
        using additions = spyOn(Temporal.PlainDate.prototype, "add");
        const previous = previousOccurrence(
            rule,
            Temporal.Instant.from("2026-06-15T16:00Z")
        );
        expect(previous?.toInstant().toString()).toBe("2026-01-01T14:00:00Z");
        expect(additions.mock.calls.length).toBeLessThan(366);
    });

    test("cache: a hot key survives repeated capacity turnovers", () => {
        const cache = new Map<string, number>();
        let builds = 0;
        for (let i = 0; i < 2000; i++) {
            getOrCreateCached(cache, String(i), () => i);
            getOrCreateCached(cache, "hot", () => ++builds);
        }
        expect(builds).toBe(1);
        expect(cache.size).toBe(64);
    });

    test("parse & format: repeated patterns preserve values", () => {
        const dates = Array.from({ length: 2000 }, (_, i) => {
            const month = String((i % 12) + 1).padStart(2, "0");
            const day = String((i % 28) + 1).padStart(2, "0");
            const year = String(2000 + (i % 50));
            return `${year}-${month}-${day}`;
        });
        const zdt = Temporal.ZonedDateTime.from(
            "2026-06-15T14:30:45[America/New_York]"
        );

        let parsedCount = 0;
        for (const str of dates) {
            const d = parsePlainDate(str, "YYYY-MM-DD");
            if (d.year >= 2000) {
                parsedCount += 1;
            }
        }
        let formatted = "";
        for (let i = 0; i < 1000; i++) {
            formatted = format(zdt, "dddd, MMMM D, YYYY HH:mm:ss Z zzz", {
                locale: "en-US",
            });
        }

        expect(parsedCount).toBe(2000);
        expect(formatted).toBe("Monday, June 15, 2026 14:30:45 -04:00 EDT");
    });

    test("interval: subtractAll and intersectAll partition 5,000 intervals", () => {
        const origin = Temporal.Instant.from("2026-01-01T00:00:00Z");
        const base = Array.from({ length: 2500 }, (_, i) =>
            instantInterval(
                origin.add({ hours: i * 4 }),
                origin.add({ hours: i * 4 + 3 })
            )
        );
        const removals = Array.from({ length: 2500 }, (_, i) =>
            instantInterval(
                origin.add({ hours: i * 4 + 1 }),
                origin.add({ hours: i * 4 + 2 })
            )
        );

        const remaining = subtractAll(base, removals);
        const common = intersectAll(base, removals);

        expect(remaining).toHaveLength(5000);
        expect(common).toHaveLength(2500);
        expect(
            common.every(
                (iv, i) =>
                    iv.start.equals(remaining[2 * i]!.end) &&
                    iv.end.equals(remaining[2 * i + 1]!.start)
            )
        ).toBe(true);
    });

    test("interval: eachInterval stops early and reuses each cut as the next start", () => {
        const start = Temporal.ZonedDateTime.from(
            "2026-03-08T00:00[America/New_York]"
        );
        const huge = zonedInterval(start, start.add({ hours: 1_000_000 }));
        using additions = spyOn(Temporal.ZonedDateTime.prototype, "add");
        const parts = eachInterval(huge, { hours: 1 });
        const first = parts.next().value!;
        const second = parts.next().value!;
        parts.return();
        expect(additions.mock.calls.length).toBe(2);
        expect(second.start).toBe(first.end);
        expect(second.start.hour).toBe(1);

        const day = splitBy(zonedInterval(start, start.add({ days: 1 })), {
            hours: 1,
        });
        expect(day).toHaveLength(23);
        expect(
            day.every((p, i) => i === 0 || p.start === day[i - 1]!.end)
        ).toBe(true);
    });

    test("cron: a dense transition-day lookup skips the rewind window and yields lazily", () => {
        const dense = parseCron("* * * * * *", {
            timeZone: "America/New_York",
        });
        const noon = Temporal.Instant.from("2026-03-08T16:00Z");
        using projections = spyOn(
            Temporal.PlainDateTime.prototype,
            "toZonedDateTime"
        );
        using transitions = spyOn(
            Temporal.ZonedDateTime.prototype,
            "getTimeZoneTransition"
        );
        expect(nextCronRun(dense, noon)?.toInstant().toString()).toBe(
            "2026-03-08T16:00:01Z"
        );
        const runs = cronRunsBetween(
            dense,
            noon,
            Temporal.Instant.from("2400-01-01T00:00Z")
        );
        expect(runs.next().value?.toInstant().equals(noon)).toBe(true);
        runs.return();
        expect(runs.next().done).toBe(true);
        // A three-hour replay would resolve more than 10,000 labels.
        expect(
            projections.mock.calls.length + transitions.mock.calls.length
        ).toBeLessThan(32);
    });

    test("cron: field-jumping finds sparse Feb 29 runs", () => {
        const leapCron = parseCron("0 9 29 2 *", { timeZone: "UTC" });
        const start = Temporal.Instant.from("2025-01-01T00:00:00Z");

        using additions = spyOn(Temporal.PlainDate.prototype, "add");
        const next = nextCronRun(leapCron, start);
        const prev = previousCronRun(leapCron, start);

        expect(next?.toPlainDate().toString()).toBe("2028-02-29");
        expect(prev?.toPlainDate().toString()).toBe("2024-02-29");
        expect(additions.mock.calls.length).toBeLessThan(366);
    });

    test("format: many month names scan the pattern once", () => {
        const pattern = "MMMM ".repeat(20_000);
        const date = Temporal.PlainDate.from("2026-06-15");
        const expected = "June ".repeat(20_000);
        const scans = spyOn(String.prototype, "matchAll");
        try {
            const result = format(date, pattern);
            expect(result).toBe(expected);
            expect(scans.mock.calls.length).toBe(1);
        } finally {
            scans.mockRestore();
        }
    });

    test("parse: input longer than the pattern is rejected without folding names", () => {
        const locales = ["en-US", "fr-FR", "tr-TR", "el-GR", "ja-JP"];
        const parse = (input: string, locale: string) => () =>
            parsePlainDate(input, "D MMMM YYYY", { locale });
        // Compiling a pattern folds its names, so do that before counting.
        for (const locale of locales) {
            expect(parse("x", locale)).toThrow(RangeError);
        }
        const long = "1".repeat(100_000);

        using lowering = spyOn(String.prototype, "toLocaleLowerCase");
        for (const locale of locales) {
            expect(parse(long, locale)).toThrow(RangeError);
        }

        expect(lowering.mock.calls.length).toBe(0);
    });

    test("parse: ASCII month names fold only the captured name", () => {
        parsePlainDate("15 June 2026", "D MMMM YYYY");

        using lowering = spyOn(String.prototype, "toLocaleLowerCase");
        parsePlainDate("15 June 2026", "D MMMM YYYY");

        expect(lowering.mock.calls.length).toBe(2);
    });

    test("format: ISO month and weekday names are formatted once", () => {
        const date = Temporal.PlainDate.from("2026-06-15");
        format(date, "dddd D MMMM YYYY");

        // Month names come from `formatToParts`, weekday names from `format`.
        // Both build the `Date` they format, so none is built on a cache hit.
        using dates = spyOn(Date, "UTC");
        const result = format(date, "dddd D MMMM YYYY");

        expect(result).toBe("Monday 15 June 2026");
        expect(dates.mock.calls.length).toBe(0);
    });

    test("business: holiday counting and shifts do not walk every day", () => {
        const cal = createBusinessCalendar({
            holidays: [{ kind: "fixed", month: 7, day: 4 }],
        });
        const start = Temporal.PlainDate.from("2000-01-01");

        using additions = spyOn(Temporal.PlainDate.prototype, "add");
        countBusinessDays(start, Temporal.PlainDate.from("2099-12-31"), cal);
        addBusinessDays(start, 25_000, cal);

        // About 96 years: a few steps each, not one per day.
        expect(additions.mock.calls.length).toBeLessThan(2000);
    });

    test("cron: consecutive runs share one segment's transitions", () => {
        const cron = parseCron("* * * * *", { timeZone: "America/New_York" });
        const start = Temporal.Instant.from("2026-06-01T00:00Z");
        using transitions = spyOn(
            Temporal.ZonedDateTime.prototype,
            "getTimeZoneTransition"
        );
        const result = Array.from(
            cronRunsBetween(cron, start, start.add({ minutes: 1439 }))
        );
        expect(result).toHaveLength(1440);
        expect(transitions.mock.calls.length).toBeLessThan(8);
    });

    test("business: working time queries each transition once", () => {
        const cal = createBusinessCalendar({
            workingHours: {
                start: Temporal.PlainTime.from("09:00"),
                end: Temporal.PlainTime.from("17:00"),
                timeZone: "America/New_York",
            },
        });
        using transitions = spyOn(
            Temporal.ZonedDateTime.prototype,
            "getTimeZoneTransition"
        );
        businessHoursBetween(
            Temporal.Instant.from("2026-01-01T00:00Z"),
            Temporal.Instant.from("2027-01-01T00:00Z"),
            cal
        );
        expect(transitions.mock.calls.length).toBeLessThan(8);
    });
});
