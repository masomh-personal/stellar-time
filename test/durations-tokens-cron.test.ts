import { describe, expect, test } from "bun:test";
import { describeCron } from "../src/cron-description.js";
import {
    cronRunsBetween,
    matchesCron,
    parseCron,
    previousCronRun,
} from "../src/cron.js";
import { format } from "../src/format.js";
import { parseDuration } from "../src/parse.js";
import { formatDuration } from "../src/relative.js";

const duration = (fields: Temporal.DurationLike): Temporal.Duration =>
    Temporal.Duration.from(fields);

describe("parseDuration", () => {
    describe("Basics", () => {
        test("reads English units and ISO 8601", () => {
            const expected = [
                "PT1H30M",
                "PT90M",
                "P2D",
                "PT1H30M",
                "PT1M30S",
                "PT1.5S",
                "P1Y2M3W4DT5H6M7.00800901S",
                "P2DT4H",
                "-PT1H",
                "P1DT2H",
                "PT1H30M",
                "P1DT2H30M",
            ];
            const result = [
                "1h 30m",
                "90 min",
                "2 days",
                "1.5 hours",
                "1.5 min",
                "1.5s",
                "1y 2mo 3w 4d 5h 6m 7s 8ms 9us 10ns",
                "P2DT4H",
                "-PT1H",
                "1 Day, 2 Hours",
                "1h30m",
                "1d2h30min",
            ].map((text) => parseDuration(text).toString());
            expect(result).toEqual(expected);
        });
    });

    describe("Edge Cases", () => {
        test("rejects ambiguous or malformed input", () => {
            const inputs = [
                "",
                "5",
                "1M",
                "1h30",
                "1h30.5m2s",
                "30m 1h",
                "1h 1h",
                "-1h",
                "1.5 days",
                "1.5h 1m",
                "1 hour,",
                "1 fortnight",
                "P",
                "99999999999999999999 h",
                "9007199254740991 y",
            ];
            for (const input of inputs) {
                expect(() => parseDuration(input)).toThrow(RangeError);
            }
            expect(() => parseDuration(5 as never)).toThrow(TypeError);
        });
    });
});

describe("formatDuration balancing", () => {
    describe("Basics", () => {
        test("balances and limits units", () => {
            const expected = [
                "5,400 seconds",
                "1 hour, 30 minutes",
                "1 day",
                "1 hour",
                "1 year, 1 month",
                "2 weeks",
                "-2 hours",
                "90 minutes",
                "0 seconds",
            ];
            const relativeTo = Temporal.PlainDate.from("2026-01-01");
            const result = [
                formatDuration(duration({ seconds: 5400 })),
                formatDuration(duration({ seconds: 5400 }), {
                    largestUnit: "hours",
                }),
                formatDuration(duration({ days: 1, minutes: 5 }), {
                    maxUnits: 2,
                }),
                formatDuration(duration({ minutes: 59, seconds: 40 }), {
                    largestUnit: "hour",
                    maxUnits: 1,
                }),
                formatDuration(duration({ days: 400 }), {
                    largestUnit: "year",
                    relativeTo,
                    maxUnits: 2,
                }),
                formatDuration(duration({ weeks: 2 }), { maxUnits: 1 }),
                formatDuration(duration({ hours: -1, minutes: -40 }), {
                    maxUnits: 1,
                }),
                formatDuration(duration({ minutes: 90 }), { maxUnits: 1 }),
                formatDuration(duration({ seconds: 0 }), { maxUnits: 1 }),
            ];
            expect(result).toEqual(expected);
        });
    });

    describe("Edge Cases", () => {
        test("rejects impossible requests", () => {
            const value = duration({ days: 400 });
            expect(() =>
                formatDuration(value, { largestUnit: "month" })
            ).toThrow(/relativeTo/);
            expect(() =>
                formatDuration(value, { largestUnit: "fortnight" as never })
            ).toThrow(/largestUnit/);
            expect(() => formatDuration(value, { maxUnits: 0 })).toThrow(
                RangeError
            );
            expect(() =>
                formatDuration(value, { maxUnits: 1, style: "digital" })
            ).toThrow(/digital/);
            expect(() =>
                formatDuration(value, {
                    largestUnit: "month",
                    relativeTo: "nope" as never,
                })
            ).toThrow(TypeError);
        });
    });
});

describe("strict format", () => {
    const date = Temporal.PlainDate.from("2026-06-15");
    const strict = (pattern: string): string =>
        format(date, pattern, { strict: true });

    describe("Basics", () => {
        test("accepts known tokens and escaped text", () => {
            const expected = "2026-06-15 Due Monday";
            const result = strict("YYYY-MM-DD [Due] dddd");
            expect(result).toBe(expected);
        });

        test("suggests the right pattern", () => {
            const cases = [
                ["yyyy-MM-dd", "YYYY-MM-DD"],
                ["YYYY-MM-DDTHH", "YYYY-MM-DD[T]HH"],
                ["EEEE, MMMM d", "dddd, MMMM d"],
            ] as const;
            for (const [pattern, suggestion] of cases) {
                expect(() => strict(pattern)).toThrow(
                    `Did you mean "${suggestion}"?`
                );
            }
        });
    });

    describe("Edge Cases", () => {
        test("rejects malformed runs and literal words", () => {
            for (const pattern of ["DDD", "MMMMM", "ZZZ", "DD de MMMM"]) {
                expect(() => strict(pattern)).toThrow(RangeError);
            }
            expect(() => format(date, "D", { strict: 1 as never })).toThrow(
                TypeError
            );
        });

        test("leaves the default permissive", () => {
            const expected = "yyyy-06-M";
            const result = format(date, "yyyy-MM-dd");
            expect(result).toBe(expected);
        });
    });
});

describe("cron L, # and ?", () => {
    const after = Temporal.Instant.from("2026-12-25T12:00Z");

    describe("Basics", () => {
        test("matches a day-by-day model over four years", () => {
            const start = Temporal.PlainDate.from("2026-01-01");
            const isNth = (d: Temporal.PlainDate, weekday: number, n: number) =>
                d.dayOfWeek === weekday && Math.ceil(d.day / 7) === n;
            const isLast = (d: Temporal.PlainDate, weekday: number) =>
                d.dayOfWeek === weekday && d.day + 7 > d.daysInMonth;
            const cases: [string, (d: Temporal.PlainDate) => boolean][] = [
                ["0 0 L * *", (d) => d.day === d.daysInMonth],
                [
                    "0 0 15,L * *",
                    (d) => d.day === 15 || d.day === d.daysInMonth,
                ],
                ["0 0 * * 5L", (d) => isLast(d, 5)],
                ["0 0 * * FRIL", (d) => isLast(d, 5)],
                [
                    "0 0 ? * MON#1,WED#3",
                    (d) => isNth(d, 1, 1) || isNth(d, 3, 3),
                ],
                ["0 0 * * 7#5", (d) => isNth(d, 7, 5)],
                [
                    "0 0 L * MON",
                    (d) => d.day === d.daysInMonth || d.dayOfWeek === 1,
                ],
                ["0 0 */2 * 1#2", (d) => d.day % 2 === 1 && isNth(d, 1, 2)],
                ["0 0 L 2 *", (d) => d.month === 2 && d.day === d.daysInMonth],
            ];
            for (const [expression, matches] of cases) {
                const cron = parseCron(expression);
                const expected: string[] = [];
                for (let i = 0; i < 1461; i++) {
                    const date = start.add({ days: i });
                    if (matches(date)) expected.push(date.toString());
                }
                const result = Array.from(
                    cronRunsBetween(
                        cron,
                        start.toZonedDateTime("UTC"),
                        start.add({ days: 1460 }).toZonedDateTime("UTC")
                    ),
                    (run) => run.toPlainDate().toString()
                );
                expect(result).toEqual(expected);
                expect(matchesCron(cron, previousCronRun(cron, after)!)).toBe(
                    true
                );
            }
        });

        test("adds fields only when used", () => {
            const expected = [false, false, true, 1];
            const plain = parseCron("0 0 * * *");
            const special = parseCron("0 0 L * 5L");
            const result = [
                "lastDayOfMonth" in plain,
                "nthDaysOfWeek" in plain,
                special.lastDayOfMonth,
                special.nthDaysOfWeek?.length,
            ];
            expect(result).toEqual(expected);
        });
    });

    describe("Edge Cases", () => {
        test("rejects unsupported syntax", () => {
            for (const expression of [
                "0 0 W * *",
                "0 0 LW * *",
                "0 0 * * L",
                "0 ? * * *",
                "0 0 * * MON#6",
                "0 0 * * 8L",
                "0 0 1-L * *",
            ]) {
                expect(() => parseCron(expression)).toThrow(RangeError);
            }
        });
    });
});

describe("describeCron", () => {
    describe("Basics", () => {
        test("explains common schedules", () => {
            const cases = [
                ["0 9 * * MON-FRI", "At 09:00, Monday through Friday"],
                ["0 9,17 * * *", "At 09:00 and 17:00, every day"],
                ["*/15 * * * *", "Every 15 minutes"],
                ["* * * * *", "Every minute"],
                ["* * * * * *", "Every second"],
                ["*/10 * * * * *", "Every 10 seconds"],
                ["30 0 9 * * *", "At 09:00:30, every day"],
                ["@hourly", "Every hour"],
                ["0 */2 * * *", "Every 2 hours"],
                ["0 8-18 * * *", "Every hour from 08:00 through 18:00"],
                [
                    "30 9-17 * * 1-5",
                    "At minute 30, from 09:00 through 17:59, Monday through Friday",
                ],
                ["5,10 * * * *", "At minutes 5 and 10 past every hour"],
                [
                    "* 9,17 * * *",
                    "Every minute, during the 09:00 and 17:00 hours",
                ],
                ["* */3 * * *", "Every minute, every 3 hours"],
                ["0 18 L * *", "At 18:00, on the last day of the month"],
                [
                    "0 18 15,L * *",
                    "At 18:00, on day 15 and the last day of the month",
                ],
                ["0 9 * * 5L", "At 09:00, on the last Friday of the month"],
                [
                    "0 9 * * MON,WED#3",
                    "At 09:00, on Monday and the third Wednesday of the month",
                ],
                ["0 0 1 * MON", "At 00:00, on day 1 of the month or on Monday"],
                ["0 0 1-31 * MON", "At 00:00, every day"],
                ["0 9 * * 0,6", "At 09:00, on Saturday and Sunday"],
                ["0 9 * 6 *", "At 09:00, every day in June"],
                [
                    "0 0 1 1-3 *",
                    "At 00:00, on day 1 of the month, in January through March",
                ],
            ] as const;
            for (const [expression, expected] of cases) {
                const result = describeCron(parseCron(expression));
                expect(result).toBe(expected);
            }
        });
    });

    describe("Edge Cases", () => {
        test("describes combined day restrictions and rejects other values", () => {
            const expected = true;
            const result = describeCron(parseCron("0 0 */2 * MON")).includes(
                "of the month, only on Monday"
            );
            expect(result).toBe(expected);
            expect(() => describeCron({} as never)).toThrow(TypeError);
        });
    });
});

describe("release edges", () => {
    describe("Edge Cases", () => {
        test("validates relativeTo even when nothing is rounded", () => {
            const hour = Temporal.Duration.from({ hours: 1 });
            for (const relativeTo of [{}, "2026-01-01", null, 0]) {
                expect(() =>
                    formatDuration(hour, { relativeTo } as never)
                ).toThrow(TypeError);
            }
        });

        test("calls a step uniform only when it divides evenly", () => {
            const expected = [
                "At minutes 0, 17, 34 and 51 past every hour",
                "Every 15 minutes",
                "Every 7 seconds",
            ];
            const result = ["*/17 * * * *", "*/15 * * * *"].map((e) =>
                describeCron(parseCron(e))
            );
            expect(result).toEqual(expected.slice(0, 2));
            expect(describeCron(parseCron("*/7 * * * * *"))).not.toContain(
                expected[2]!
            );
        });

        test("rejects unescaped letters of any script in strict mode", () => {
            const expected = "2026年06月15日";
            const date = Temporal.PlainDate.from("2026-06-15");
            expect(() =>
                format(date, "YYYY年MM月DD日", { strict: true })
            ).toThrow(RangeError);
            const result = format(date, "YYYY[年]MM[月]DD[日]", {
                strict: true,
            });
            expect(result).toBe(expected);
        });
    });
});
