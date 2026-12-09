import { describe, expect, test } from "bun:test";
import {
    addBusinessDays,
    businessHoursBetween,
    countBusinessDays,
    createBusinessCalendar,
} from "../src/business.js";
import { sortAsc, sortDesc } from "../src/compare.js";
import { nextCronRun, parseCron, previousCronRun } from "../src/cron.js";
import { format } from "../src/format.js";
import {
    gaps,
    instantInterval,
    intersectAll,
    merge,
    subtractAll,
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

        const t0 = performance.now();
        const asc = sortAsc(input);
        const desc = sortDesc(input);
        const elapsedMs = performance.now() - t0;

        expect(asc).toHaveLength(n);
        expect(desc).toHaveLength(n);
        expect(asc[0]!.epochNanoseconds <= asc[n - 1]!.epochNanoseconds).toBe(
            true
        );
        expect(desc[0]!.epochNanoseconds >= desc[n - 1]!.epochNanoseconds).toBe(
            true
        );
        expect(asc[0]!.epochNanoseconds).toBe(desc[n - 1]!.epochNanoseconds);
        expect(elapsedMs).toBeLessThan(500);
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

        const t0 = performance.now();
        const merged = merge(slots);
        const free = gaps(slots, bounds);
        const elapsedMs = performance.now() - t0;

        expect(merged).toHaveLength(count);
        expect(free).toHaveLength(count);
        // O(n^2) would take > 3,000ms here; O(n log n) runs in ~5-15ms
        expect(elapsedMs).toBeLessThan(500);
    });

    test("business: O(1) holiday-free fast path handles multi-century spans instantly", () => {
        const cal = createBusinessCalendar();
        const start = Temporal.PlainDate.from("1900-01-01");
        const end = Temporal.PlainDate.from("2900-12-31");

        const t0 = performance.now();
        const counted = countBusinessDays(start, end, cal);
        const forward = addBusinessDays(
            Temporal.PlainDate.from("2026-01-01"),
            250_000,
            cal
        );
        const back = addBusinessDays(forward, -250_000, cal);
        const elapsedMs = performance.now() - t0;

        // 1900-01-01..2900-12-31 = 365,610 days = 52,230 full weeks = 261,150 Mon-Fri days
        expect(counted).toBe(261_150);
        expect(back.toString()).toBe("2026-01-01");
        // An O(days) loop over 600k+ days would blow past this; O(1) runs in < 1ms
        expect(elapsedMs).toBeLessThan(100);
    });

    test("business: full-year DST SLA calculation with holidays stays fast", () => {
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

        const t0 = performance.now();
        const elapsed = businessHoursBetween(
            Temporal.ZonedDateTime.from("2026-01-01T00:00[America/New_York]"),
            Temporal.ZonedDateTime.from("2027-01-01T00:00[America/New_York]"),
            ny
        );
        const elapsedMs = performance.now() - t0;

        // 261 weekdays in 2026 minus 5 observed holidays = 256 days * 8h = 2048h
        expect(elapsed.hours).toBe(2048);
        expect(elapsed.minutes).toBe(0);
        expect(elapsedMs).toBeLessThan(250);
    });

    test("recurrence: O(1) fast-forward queries across 500 years finish in milliseconds", () => {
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

        const t0 = performance.now();
        const dNext = nextOccurrence(daily, target);
        const dPrev = previousOccurrence(daily, target);
        const dWin = [...occurrencesBetween(daily, target, targetEnd)];
        const wNext = nextOccurrence(weekly, target);
        const mNext = nextOccurrence(monthly, target);
        const yNext = nextOccurrence(yearly, target);
        const elapsedMs = performance.now() - t0;

        expect(dNext?.toPlainDate().toString()).toBe("2400-06-15");
        expect(dPrev?.toPlainDate().toString()).toBe("2400-06-14");
        expect(dWin).toHaveLength(7);
        expect(wNext?.toPlainDate().toString()).toBe("2400-06-16");
        expect(mNext?.toPlainDate().toString()).toBe("2400-06-20");
        expect(yNext?.toPlainDate().toString()).toBe("2400-06-15");
        // Without O(1) fast-forward, scanning 182,780 days would take seconds
        expect(elapsedMs).toBeLessThan(150);
    });

    test("parse & format: LRU caches keep repeated parsing and localized formatting fast", () => {
        const dates = Array.from({ length: 2000 }, (_, i) => {
            const month = String((i % 12) + 1).padStart(2, "0");
            const day = String((i % 28) + 1).padStart(2, "0");
            const year = String(2000 + (i % 50));
            return `${year}-${month}-${day}`;
        });
        const zdt = Temporal.ZonedDateTime.from(
            "2026-06-15T14:30:45[America/New_York]"
        );

        const t0 = performance.now();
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
        const elapsedMs = performance.now() - t0;

        expect(parsedCount).toBe(2000);
        expect(formatted).toBe("Monday, June 15, 2026 14:30:45 -04:00 EDT");
        expect(elapsedMs).toBeLessThan(500);
    });

    test("interval: subtractAll and intersectAll run in O((n + m) log(n + m)) on 5,000 intervals", () => {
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

        const t0 = performance.now();
        const remaining = subtractAll(base, removals);
        const common = intersectAll(base, removals);
        const elapsedMs = performance.now() - t0;

        expect(remaining).toHaveLength(5000);
        expect(common).toHaveLength(2500);
        expect(elapsedMs).toBeLessThan(250);
    });

    test("cron: field-jumping finds sparse Feb 29 runs in < 50ms", () => {
        const leapCron = parseCron("0 9 29 2 *", { timeZone: "UTC" });
        const start = Temporal.Instant.from("2025-01-01T00:00:00Z");

        const t0 = performance.now();
        const next = nextCronRun(leapCron, start);
        const prev = previousCronRun(leapCron, start);
        const elapsedMs = performance.now() - t0;

        expect(next?.toPlainDate().toString()).toBe("2028-02-29");
        expect(prev?.toPlainDate().toString()).toBe("2024-02-29");
        expect(elapsedMs).toBeLessThan(50);
    });
});
