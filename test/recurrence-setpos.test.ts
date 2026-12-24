import { describe, expect, test } from "bun:test";
import {
    createRecurrenceRule,
    occurrences,
    occurrencesBetween,
    parseRRule,
    previousOccurrence,
    toRRule,
    type RecurrenceFrequency,
    type RecurrenceRuleOptions,
} from "../src/recurrence.js";
import type { DayOfWeek } from "../src/calendar.js";

const DAY_MS = 86_400_000;
const at = (text: string) => Temporal.ZonedDateTime.from(`${text}T09:00[UTC]`);
const dates = (values: Iterable<Temporal.ZonedDateTime>) =>
    Array.from(values, (v) => v.toPlainDate().toString());
const take = (rrule: string, from: string) =>
    dates(occurrences(parseRRule(rrule, at(from))));

describe("BYSETPOS basics", () => {
    test("selects the last weekday of each month", () => {
        const expected = ["2026-01-30", "2026-02-27", "2026-03-31"];
        const result = take(
            "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=3",
            "2026-01-01"
        );
        expect(result).toEqual(expected);
    });

    test("selects first and last in date order", () => {
        const expected = ["2026-01-01", "2026-01-31", "2026-02-01"];
        const result = take(
            "FREQ=MONTHLY;BYMONTHDAY=1,15,-1;BYSETPOS=-1,1;COUNT=3",
            "2026-01-01"
        );
        expect(result).toEqual(expected);
    });

    test("ranks the whole week even when DTSTART is mid-week", () => {
        // Wednesday start: the first position, Monday, is already past.
        const expected = ["2026-06-22", "2026-06-29"];
        const result = take(
            "FREQ=WEEKLY;BYDAY=MO,FR;BYSETPOS=1;COUNT=2",
            "2026-06-17"
        );
        expect(result).toEqual(expected);
    });

    test("selects across a whole year", () => {
        const expected = ["2026-12-31", "2027-12-31"];
        const result = take(
            "FREQ=YEARLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=2",
            "2026-06-01"
        );
        expect(result).toEqual(expected);
    });

    test("round-trips through RRULE and freezes deduplicated positions", () => {
        const expected = "FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1,-1";
        const rule = parseRRule(
            "FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1,-1,1",
            at("2026-01-01")
        );
        const result = toRRule(rule);
        expect(result).toBe(expected);
        expect(Object.isFrozen(rule.bySetPosition)).toBe(true);
    });
});

describe("BYSETPOS edge cases", () => {
    const base = { dtstart: at("2026-01-01"), frequency: "monthly" } as const;

    test("rejects invalid positions", () => {
        for (const bySetPosition of [[], [0], [367], [1.5]]) {
            expect(() =>
                createRecurrenceRule({
                    ...base,
                    byWeekday: [1],
                    bySetPosition,
                })
            ).toThrow(RangeError);
        }
        expect(() =>
            createRecurrenceRule({
                ...base,
                byWeekday: [1],
                bySetPosition: 1 as never,
            })
        ).toThrow(TypeError);
        const parseBad = () =>
            take("FREQ=MONTHLY;BYDAY=MO;BYSETPOS=x", "2026-01-01");
        expect(parseBad).toThrow(RangeError);
        expect(parseBad).toThrow('Invalid RRULE BYSETPOS token "x".');
    });

    test("until keeps only selected dates up to and including it", () => {
        const expected = ["2026-01-30", "2026-02-27"];
        const result = take(
            "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;UNTIL=20260330T090000Z",
            "2026-01-01"
        );
        expect(result).toEqual(expected);
        const inclusive = take(
            "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;UNTIL=20260227T090000Z",
            "2026-01-01"
        );
        expect(inclusive).toEqual(expected);
    });

    test("requires another BY selector", () => {
        expect(() =>
            createRecurrenceRule({ ...base, bySetPosition: [1] })
        ).toThrow(RangeError);
    });

    test("a position that never exists terminates in both directions", () => {
        for (const frequency of ["daily", "weekly", "monthly"] as const) {
            const rule = createRecurrenceRule({
                dtstart: at("2026-01-01"),
                frequency,
                byWeekday: [1],
                bySetPosition: [30],
            });
            const expected: string[] = [];
            const result = dates(occurrences(rule));
            expect(result).toEqual(expected);
            expect(
                previousOccurrence(rule, at("2030-01-01"))?.toString() ?? null
            ).toBeNull();
        }
    });

    test("ranks complete weeks at the edges of Temporal's range", () => {
        for (const from of ["+275760-08-25", "-271821-04-21"]) {
            const rule = createRecurrenceRule({
                dtstart: at(from),
                frequency: "weekly",
                byWeekday: [1, 2, 3, 4, 5, 6, 7],
                bySetPosition: [-1],
                count: 2,
            });
            const expected = [7, 7];
            const result = Array.from(occurrences(rule), (v) => v.dayOfWeek);
            expect(result).toEqual(expected);
        }
    });

    test("selects before exclusions and COUNT counts selected dates", () => {
        const expected = ["2026-03-31", "2026-04-30"];
        const result = dates(
            occurrences(
                createRecurrenceRule({
                    ...base,
                    byWeekday: [1, 2, 3, 4, 5],
                    bySetPosition: [-1],
                    count: 4,
                    exdates: [
                        Temporal.PlainDate.from("2026-01-30"),
                        Temporal.PlainDate.from("2026-02-27"),
                    ],
                })
            )
        );
        expect(result).toEqual(expected);
    });
});

// Independent model: enumerate each complete period day by day, rank, clip.
function model(options: RecurrenceRuleOptions, end: number): number[] {
    const {
        dtstart,
        frequency,
        interval = 1,
        byMonth,
        byMonthDay,
        byWeekday,
        weekStartsOn = 1,
        bySetPosition = [],
    } = options;
    const start = dtstart.epochMilliseconds;
    const anchor = new Date(start);
    const periods = new Map<string, number[]>();
    for (let ms = start - 370 * DAY_MS; ms <= end + 370 * DAY_MS;) {
        const date = new Date(ms);
        const year = date.getUTCFullYear();
        const month = date.getUTCMonth() + 1;
        const day = date.getUTCDate();
        const weekday = date.getUTCDay() || 7;
        const sinceStart = Math.round((ms - start) / DAY_MS);
        const week = Math.floor(
            (sinceStart + ((dtstart.dayOfWeek - weekStartsOn + 7) % 7)) / 7
        );
        const index = {
            daily: sinceStart,
            weekly: week,
            monthly:
                (year - anchor.getUTCFullYear()) * 12 +
                month -
                (anchor.getUTCMonth() + 1),
            yearly: year - anchor.getUTCFullYear(),
        }[frequency];
        const weekdays =
            byWeekday ??
            (frequency === "weekly" ? [dtstart.dayOfWeek] : undefined);
        const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
        const defaultDay =
            !weekdays &&
            !byMonthDay &&
            (frequency === "monthly" || frequency === "yearly");
        if (
            index % interval === 0 &&
            (!byMonth || byMonth.includes(month)) &&
            (!weekdays || weekdays.includes(weekday as DayOfWeek)) &&
            (!byMonthDay ||
                byMonthDay.includes(day) ||
                byMonthDay.includes(day - length - 1)) &&
            (!defaultDay || day === anchor.getUTCDate())
        ) {
            const key = String(index);
            periods.set(key, [...(periods.get(key) ?? []), ms]);
        }
        ms += DAY_MS;
    }
    return [...periods.values()]
        .flatMap((set) =>
            set.filter((_, i) =>
                bySetPosition.some(
                    (p) => i === (p > 0 ? p - 1 : set.length + p)
                )
            )
        )
        .sort((a, b) => a - b)
        .filter((ms) => ms >= start && ms <= end)
        .slice(0, options.count);
}

describe("BYSETPOS stress tests", () => {
    test("matches an independent model, forwards and backwards", () => {
        let state = 29;
        const next = (bound: number) => {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
            return Math.floor((state / 2 ** 32) * bound);
        };
        const frequencies: RecurrenceFrequency[] = [
            "daily",
            "weekly",
            "monthly",
            "yearly",
        ];
        for (let i = 0; i < 160; i++) {
            const frequency = frequencies[i % 4]!;
            const dtstart = at("2024-01-01").add({ days: next(800) });
            const options: RecurrenceRuleOptions = {
                dtstart,
                frequency,
                interval: next(3) + 1,
                weekStartsOn: (next(7) + 1) as DayOfWeek,
                bySetPosition: [
                    [1],
                    [-1],
                    [2, -2],
                    frequency === "daily" ? [1] : [3, 1],
                ][next(4)]!,
                ...(next(2)
                    ? { byWeekday: [1, 3, 5] as DayOfWeek[] }
                    : { byMonth: [1, 2, 6, 12] }),
                ...(next(4) === 0 ? { byMonthDay: [1, 2, 3, 28, -1] } : {}),
                ...(next(3) === 0 ? { count: next(8) + 1 } : {}),
            };
            const rule = createRecurrenceRule(options);
            const end = dtstart.add({ years: 3 });
            const expected = model(options, end.epochMilliseconds);
            const result = Array.from(
                occurrencesBetween(rule, dtstart, end),
                (v) => v.epochMilliseconds
            );
            expect(result).toEqual(expected);
            const last = previousOccurrence(rule, end, { inclusive: true });
            expect(last?.epochMilliseconds).toBe(expected.at(-1));
        }
    });
});
