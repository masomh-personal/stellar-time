import { describe, expect, test } from "bun:test";
import {
    addBusinessDays,
    businessHoursBetween,
    countBusinessDays,
    createBusinessCalendar,
    isBusinessDay,
    type BusinessCalendar,
    type HolidayRule,
} from "../src/business.js";
import {
    cronRunsBetween,
    nextCronRun,
    parseCron,
    type CronExpression,
} from "../src/cron.js";

// Optimized paths are checked against the simplest possible implementations
// over many seeded random inputs.
function random(seed: number): (bound: number) => number {
    let state = seed;
    return (bound) => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return Math.floor((state / 2 ** 32) * bound);
    };
}

const HOLIDAYS: readonly HolidayRule[] = [
    { kind: "fixed", month: 1, day: 1, observance: "nearestWeekday" },
    { kind: "fixed", month: 12, day: 31, observance: "followingMonday" },
    { kind: "fixed", month: 7, day: 4, observance: "precedingFriday" },
    { kind: "fixed", month: 2, day: 29 },
    { kind: "nthWeekday", month: 5, weekday: 1, nth: -1 },
    { kind: "nthWeekday", month: 11, weekday: 4, nth: 4 },
    { kind: "date", date: Temporal.PlainDate.from("2026-03-17") },
    {
        kind: "custom",
        resolve: (year) =>
            year > -271821
                ? new Temporal.PlainDate(year, 3, 1 + (Math.abs(year) % 20))
                : null,
    },
    // Shares a day with New Year so duplicates are counted once.
    { kind: "fixed", month: 1, day: 1 },
];

const CALENDARS: readonly BusinessCalendar[] = [
    createBusinessCalendar({ holidays: HOLIDAYS }),
    createBusinessCalendar({ holidays: HOLIDAYS, weekendDays: [5, 6] }),
    createBusinessCalendar({ holidays: HOLIDAYS, weekendDays: [] }),
    createBusinessCalendar({
        holidays: HOLIDAYS,
        weekendDays: [1, 2, 3, 4, 5, 6],
    }),
];

const IDS = ["iso8601", "hebrew", "japanese"];

function randomDate(next: (bound: number) => number): Temporal.PlainDate {
    return new Temporal.PlainDate(2000, 1, 1)
        .add({ days: next(20_000) })
        .withCalendar(IDS[next(IDS.length)]!);
}

describe("business day arithmetic matches a day walk", () => {
    test("countBusinessDays", () => {
        const next = random(7);
        for (let i = 0; i < 300; i++) {
            const calendar = CALENDARS[i % CALENDARS.length]!;
            const start = randomDate(next);
            const end = start.add({ days: next(i % 3 ? 900 : 10) });
            let expected = 0;
            let day = start;
            while (Temporal.PlainDate.compare(day, end) <= 0) {
                if (isBusinessDay(day, calendar)) expected++;
                day = day.add({ days: 1 });
            }
            const result = countBusinessDays(start, end, calendar);
            expect(result).toBe(expected);
        }
    });

    test("addBusinessDays", () => {
        const next = random(11);
        for (let i = 0; i < 300; i++) {
            const calendar = CALENDARS[i % CALENDARS.length]!;
            const start = randomDate(next);
            const days = (next(1200) + 1) * (next(2) ? 1 : -1);
            const step = Math.sign(days);
            let expected = start;
            for (let left = Math.abs(days); left > 0;) {
                expected = expected.add({ days: step });
                if (isBusinessDay(expected, calendar)) left--;
            }
            const result = addBusinessDays(start, days, calendar);
            expect(result.toString()).toBe(expected.toString());
        }
    });

    test("custom resolvers see the same years as a day walk", () => {
        const next = random(19);
        for (let i = 0; i < 60; i++) {
            const start = randomDate(next);
            const end = start.add({ days: next(i % 2 ? 4 : 800) });
            const calls = (run: (calendar: BusinessCalendar) => void) => {
                const years: number[] = [];
                run(
                    createBusinessCalendar({
                        holidays: [
                            {
                                kind: "custom",
                                resolve: (year) => {
                                    years.push(year);
                                    return null;
                                },
                            },
                        ],
                    })
                );
                return years;
            };
            const expected = calls((calendar) => {
                let day = start;
                while (Temporal.PlainDate.compare(day, end) <= 0) {
                    isBusinessDay(day, calendar);
                    day = day.add({ days: 1 });
                }
            });
            const result = calls((calendar) => {
                countBusinessDays(start, end, calendar);
            });
            expect(result).toEqual(expected);
        }
    });

    test("works at the edges of Temporal's range", () => {
        const calendar = CALENDARS[0]!;
        for (const [from, days] of [
            ["+275760-09-13", -500],
            ["-271821-04-19", 500],
        ] as const) {
            const start = Temporal.PlainDate.from(from);
            const expected = Math.abs(days) + 1;
            const end = addBusinessDays(start, days, calendar);
            const [low, high] = days < 0 ? [end, start] : [start, end];
            const result =
                countBusinessDays(low, high, calendar) +
                (isBusinessDay(start, calendar) ? 0 : 1);
            expect(result).toBe(expected);
        }
    });
});

function collect(
    cron: CronExpression,
    start: Temporal.Instant,
    end: Temporal.Instant
): string[] {
    const runs: string[] = [];
    // A fresh search per run queries its own transitions.
    let run = nextCronRun(cron, start, { inclusive: true });
    while (run && run.epochNanoseconds <= end.epochNanoseconds) {
        runs.push(run.toString());
        run = nextCronRun(cron, run);
    }
    return runs;
}

describe("reused transitions", () => {
    test("cronRunsBetween matches independent searches across DST", () => {
        const next = random(13);
        const zones = [
            "America/New_York",
            "Australia/Lord_Howe",
            "Pacific/Apia",
        ];
        const policies = ["compatible", "earlier", "later"] as const;
        for (let i = 0; i < 60; i++) {
            const cron = parseCron(
                ["*/30 1-3 * * *", "17 */2 * * *", "0 0 * * *"][i % 3]!,
                {
                    timeZone: zones[next(zones.length)]!,
                    disambiguation: policies[next(policies.length)]!,
                }
            );
            const start = Temporal.Instant.from("2011-01-01T00:00Z").add({
                hours: next(100_000),
            });
            const end = start.add({ hours: 24 * (i % 2 ? 400 : 3) });
            const expected = collect(cron, start, end);
            const result = Array.from(
                cronRunsBetween(cron, start, end),
                String
            );
            expect(result).toEqual(expected);
        }
    });

    test("businessHoursBetween matches a sum of single days", () => {
        const next = random(17);
        const calendar = createBusinessCalendar({
            weekendDays: [],
            workingHours: {
                start: Temporal.PlainTime.from("00:30"),
                end: Temporal.PlainTime.from("03:30"),
                timeZone: "America/New_York",
            },
        });
        const midnight = Temporal.ZonedDateTime.from(
            "2020-01-01T00:00[America/New_York]"
        );
        for (let i = 0; i < 40; i++) {
            const start = midnight.add({ days: next(2000) });
            const days = next(300);
            let expected = 0;
            for (let d = 0; d < days; d++) {
                expected += businessHoursBetween(
                    start.add({ days: d }),
                    start.add({ days: d + 1 }),
                    calendar
                ).total("nanoseconds");
            }
            const result = businessHoursBetween(
                start,
                start.add({ days }),
                calendar
            ).total("nanoseconds");
            expect(result).toBe(expected);
        }
    });
});
