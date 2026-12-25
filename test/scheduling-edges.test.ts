import { describe, expect, spyOn, test } from "bun:test";
import { eachAvailableSlot } from "../src/availability.js";
import {
    businessHoursBetween,
    createBusinessCalendar,
    eachWorkingInterval,
    type WorkingScheduleInput,
} from "../src/business.js";
import { describeCron } from "../src/cron-description.js";
import { parseCron } from "../src/cron.js";
import { format } from "../src/format.js";
import { dateRange, instantInterval, zonedInterval } from "../src/interval.js";

const instant = (text: string): Temporal.Instant => Temporal.Instant.from(text);
const schedule = (input: Partial<WorkingScheduleInput>) =>
    createBusinessCalendar({
        workingSchedule: { timeZone: "UTC", weekly: {}, ...input },
    });
const hours = (slots: Iterable<{ start: Temporal.ZonedDateTime }>): string[] =>
    Array.from(slots, ({ start }) =>
        start.toPlainDateTime().toString({ smallestUnit: "minute" })
    );
const window = { start: "09:00", end: "10:00" };

describe("availability edges", () => {
    describe("Edge Cases", () => {
        test("keeps one grid through both passes of a fold", () => {
            const expected = [
                [
                    "00:10-04:00",
                    "00:40-04:00",
                    "01:10-04:00",
                    "01:40-04:00",
                    "01:10-05:00",
                    "01:40-05:00",
                ],
                // Lord Howe repeats only half an hour.
                [
                    "00:10+11:00",
                    "00:30+11:00",
                    "00:50+11:00",
                    "01:10+11:00",
                    "01:30+11:00",
                    "01:40+10:30",
                ],
            ];
            const starts = (
                timeZone: string,
                from: string,
                step: number
            ): string[] => {
                const calendar = createBusinessCalendar({
                    workingSchedule: {
                        timeZone,
                        weekly: { 7: [{ start: "00:10", end: "01:50" }] },
                    },
                });
                return Array.from(
                    eachAvailableSlot(
                        instant(from),
                        instant(from).add({ hours: 24 }),
                        {
                            calendar,
                            duration: { minutes: 10 },
                            step: { minutes: step },
                        }
                    ),
                    ({ start }) =>
                        `${start.toPlainTime().toString({ smallestUnit: "minute" })}${start.offset}`
                );
            };
            const result = [
                starts("America/New_York", "2026-11-01T00:00Z", 30),
                starts("Australia/Lord_Howe", "2026-04-04T00:00Z", 20),
            ];
            expect(result).toEqual(expected);
        });

        test("stays on the grid after a booking in the second pass", () => {
            const expected = ["2026-11-01T01:40"];
            const calendar = createBusinessCalendar({
                workingSchedule: {
                    timeZone: "America/New_York",
                    weekly: { 7: [{ start: "00:10", end: "01:50" }] },
                },
            });
            const result = hours(
                eachAvailableSlot(
                    instant("2026-11-01T06:00Z"),
                    instant("2026-11-01T08:00Z"),
                    {
                        calendar,
                        duration: { minutes: 10 },
                        step: { minutes: 30 },
                        busy: [
                            instantInterval(
                                instant("2026-11-01T06:05Z"),
                                instant("2026-11-01T06:15Z")
                            ),
                        ],
                    }
                )
            );
            expect(result).toEqual(expected);
        });

        test("orders pieces of windows that a fold splits", () => {
            const expected = [
                "2026-11-01T01:00:00-04:00",
                "2026-11-01T01:30:00-04:00",
                "2026-11-01T01:00:00-05:00",
                "2026-11-01T01:30:00-05:00",
            ];
            const calendar = createBusinessCalendar({
                workingSchedule: {
                    timeZone: "America/New_York",
                    weekly: {
                        7: [
                            { start: "01:00", end: "01:30" },
                            { start: "01:30", end: "02:00" },
                        ],
                    },
                },
            });
            const result = Array.from(
                eachAvailableSlot(
                    instant("2026-11-01T00:00Z"),
                    instant("2026-11-02T00:00Z"),
                    { calendar, duration: { minutes: 30 } }
                ),
                (slot) => slot.start.toString().slice(0, 25)
            );
            expect(result).toEqual(expected);
        });

        test("normalizes open and busy intervals", () => {
            const expected = ["2026-06-15T10:00"];
            const at = (time: string) =>
                instant(`2026-06-15T${time}Z`).toZonedDateTimeISO("UTC");
            const open = [
                zonedInterval(at("09:00"), at("10:30")),
                zonedInterval(at("09:00"), at("09:30")),
                zonedInterval(at("10:00"), at("11:00")),
                zonedInterval(at("12:00"), at("12:00")),
            ];
            const busy = [
                instantInterval(
                    at("09:00").toInstant(),
                    at("09:59").toInstant(),
                    "[]"
                ),
                instantInterval(
                    at("09:30").toInstant(),
                    at("09:45").toInstant()
                ),
                instantInterval(
                    at("09:00").toInstant(),
                    at("09:00").toInstant()
                ),
            ];
            const result = hours(
                eachAvailableSlot(at("00:00"), at("23:00"), {
                    open,
                    busy,
                    duration: { minutes: 60 },
                })
            );
            expect(result).toEqual(expected);
        });

        test("reads the clock only for notice", () => {
            const expected = [2, 0, 0, 1];
            const calendar = schedule({ weekly: { 1: [window] } });
            const range = [
                instant("2000-01-03T00:00Z"),
                instant("2000-01-04T00:00Z"),
            ] as const;
            const options = { calendar, duration: { minutes: 30 } };
            const clock = spyOn(Temporal.Now, "instant").mockReturnValue(
                instant("2000-01-05T00:00Z")
            );
            try {
                const plain = hours(eachAvailableSlot(...range, options));
                const reads = clock.mock.calls.length;
                const noticed = hours(
                    eachAvailableSlot(...range, {
                        ...options,
                        minimumNotice: { minutes: 1 },
                    })
                );
                const result = [
                    plain.length,
                    reads,
                    noticed.length,
                    clock.mock.calls.length,
                ];
                expect(result).toEqual(expected);
            } finally {
                clock.mockRestore();
            }
        });

        test("finds every slot at the ends of the instant range", () => {
            const expected = [
                ["+275760-09-11T09:00", "+275760-09-12T09:00"],
                ["-271821-04-20T09:00", "-271821-04-21T09:00"],
                ["+275760-09-12T09:00", "+275760-09-13T09:00"],
                ["-271821-04-19T13:00", "-271821-04-20T13:00"],
            ];
            const daily = (timeZone: string, start: string, end: string) =>
                createBusinessCalendar({
                    workingSchedule: {
                        timeZone,
                        weekly: Object.fromEntries(
                            [1, 2, 3, 4, 5, 6, 7].map((d) => [
                                d,
                                [{ start, end }],
                            ])
                        ),
                    },
                });
            const max = instant("+275760-09-13T00:00Z");
            const min = instant("-271821-04-20T00:00Z");
            const last = [max.subtract({ hours: 48 }), max] as const;
            const first = [min, min.add({ hours: 48 })] as const;
            const duration = { minutes: 60 };
            const result = [
                [last, daily("UTC", "09:00", "10:00")] as const,
                [first, daily("UTC", "09:00", "10:00")] as const,
                [last, daily("+14:00", "09:00", "10:00")] as const,
                [first, daily("-12:00", "13:00", "14:00")] as const,
            ].map(([range, calendar]) =>
                hours(eachAvailableSlot(...range, { calendar, duration }))
            );
            expect(result).toEqual(expected);
        });

        test("handles overnight windows and notice at the range end", () => {
            const expected = [
                [
                    "10T00",
                    "10T01",
                    "10T22",
                    "10T23",
                    "11T00",
                    "11T01",
                    "11T22",
                    "11T23",
                    "12T00",
                    "12T01",
                    "12T22",
                    "12T23",
                ].map((t) => `+275760-09-${t}:00`),
                [],
            ];
            const calendar = schedule({
                weekly: Object.fromEntries(
                    [1, 2, 3, 4, 5, 6, 7].map((d) => [
                        d,
                        [{ start: "22:00", end: "02:00" }],
                    ])
                ),
            });
            const max = instant("+275760-09-13T00:00Z");
            const range = [max.subtract({ hours: 72 }), max] as const;
            const options = { calendar, duration: { minutes: 60 } };
            const result = [
                hours(eachAvailableSlot(...range, options)),
                hours(
                    eachAvailableSlot(...range, {
                        ...options,
                        now: max,
                        minimumNotice: { hours: 1 },
                    })
                ),
            ];
            expect(result).toEqual(expected);
        });

        test("adds a later window after an overnight remainder", () => {
            const expected = ["2026-06-02T00:00", "2026-06-02T09:00"];
            const calendar = schedule({
                overrides: [
                    {
                        date: Temporal.PlainDate.from("2026-06-01"),
                        windows: [{ start: "23:00", end: "01:00" }],
                    },
                    { date: "2026-06-02", windows: [window] },
                ],
            });
            const result = Array.from(
                eachWorkingInterval(
                    instant("2026-06-02T00:00Z"),
                    instant("2026-06-03T00:00Z"),
                    calendar
                ),
                ({ start }) =>
                    start.toPlainDateTime().toString({ smallestUnit: "minute" })
            );
            expect(result).toEqual(expected);
        });

        test("joins a touching window to an overnight remainder", () => {
            const expected = ["2026-06-02T00:00 2026-06-02T03:00"];
            const calendar = schedule({
                overrides: [
                    {
                        date: "2026-06-01",
                        windows: [{ start: "23:00", end: "01:00" }],
                    },
                    {
                        date: "2026-06-02",
                        windows: [{ start: "01:00", end: "03:00" }],
                    },
                ],
            });
            const result = Array.from(
                eachWorkingInterval(
                    instant("2026-06-02T00:00Z"),
                    instant("2026-06-03T00:00Z"),
                    calendar
                ),
                ({ start, end }) =>
                    [start, end]
                        .map((v) =>
                            v
                                .toPlainDateTime()
                                .toString({ smallestUnit: "minute" })
                        )
                        .join(" ")
            );
            expect(result).toEqual(expected);
        });

        test("rejects unusable intervals", () => {
            const day = Temporal.PlainDate.from("2026-06-15");
            const from = instant("2026-06-15T00:00Z");
            const interval = instantInterval(from, from.add({ hours: 1 }));
            const run = (extra: object) => () =>
                eachAvailableSlot(from, from, {
                    open: [],
                    duration: { minutes: 1 },
                    ...extra,
                } as never);
            expect(run({ busy: [dateRange(day, day)] })).toThrow(TypeError);
            expect(run({ open: [interval] })).toThrow(TypeError);
            expect(run({ busy: 1 })).toThrow(TypeError);
            expect(run({ now: day })).toThrow(TypeError);
        });
    });
});

describe("schedule input edges", () => {
    describe("Edge Cases", () => {
        test("rejects overrides that collide with a neighbouring night", () => {
            const night = [{ start: "22:00", end: "06:00" }];
            const early = [{ start: "05:00", end: "08:00" }];
            const colliding = [
                // Into Monday night's weekly window.
                {
                    weekly: { 1: night },
                    overrides: [{ date: "2026-06-16", windows: early }],
                },
                // Into another override.
                {
                    overrides: [
                        { date: "2026-06-15", windows: night },
                        { date: "2026-06-16", windows: early },
                    ],
                },
                // From an override into the next day's weekly window.
                {
                    weekly: { 2: early },
                    overrides: [{ date: "2026-06-15", windows: night }],
                },
            ];
            for (const input of colliding) {
                expect(() => schedule(input)).toThrow("Overlapping windows");
            }
        });

        test("allows an override when the neighbouring day is closed", () => {
            const night = [{ start: "22:00", end: "06:00" }];
            const early = [{ start: "05:00", end: "08:00" }];
            const overrides = [{ date: "2026-06-16", windows: early }];
            expect(() =>
                createBusinessCalendar({
                    holidays: [
                        {
                            kind: "date",
                            date: Temporal.PlainDate.from("2026-06-15"),
                        },
                    ],
                    workingSchedule: {
                        timeZone: "UTC",
                        weekly: { 1: night },
                        overrides,
                    },
                })
            ).not.toThrow();
            expect(() =>
                schedule({
                    weekly: { 1: night },
                    overrides: [
                        { date: "2026-06-15", windows: [] },
                        ...overrides,
                    ],
                })
            ).not.toThrow();
        });

        test("accepts overrides on the first and last dates", () => {
            for (const iso of ["-271821-04-19", "+275760-09-13"]) {
                const date = Temporal.PlainDate.from(iso);
                expect(() =>
                    schedule({ overrides: [{ date, windows: [window] }] })
                ).not.toThrow();
            }
        });

        test("counts the overnight remainder at the first instant", () => {
            const expected = ["PT2H", 2];
            const night = [{ start: "22:00", end: "02:00" }];
            const calendar = schedule({
                weekly: Object.fromEntries(
                    [1, 2, 3, 4, 5, 6, 7].map((d) => [d, night])
                ),
            });
            const from = instant("-271821-04-20T00:00Z");
            const to = from.add({ hours: 2 });
            const result = [
                businessHoursBetween(from, to, calendar).toString(),
                hours(
                    eachAvailableSlot(from, to, {
                        calendar,
                        duration: { minutes: 60 },
                    })
                ).length,
            ];
            expect(result).toEqual(expected);
        });

        test("rejects weekday keys that only look like numbers", () => {
            for (const key of ["0", "8", "01", "1e0", "+1", " 1 "]) {
                expect(() => schedule({ weekly: { [key]: [window] } })).toThrow(
                    RangeError
                );
            }
        });

        test("skips holiday rules for time outside simple hours", () => {
            const expected = ["PT0S", 0];
            let calls = 0;
            const calendar = createBusinessCalendar({
                holidays: [
                    {
                        kind: "custom",
                        resolve: () => {
                            calls++;
                            return null;
                        },
                    },
                ],
            });
            const total = businessHoursBetween(
                instant("2026-06-15T00:00Z"),
                instant("2026-06-15T01:00Z"),
                calendar
            );
            const result = [total.toString(), calls];
            expect(result).toEqual(expected);
        });

        test("rejects wrong types", () => {
            const bad = [
                { weekly: undefined },
                { weekly: { 1: {} } },
                { weekly: { 1: [undefined] } },
                { weekly: { 1: [{ start: 9, end: "10:00" }] } },
                { overrides: [undefined] },
                { overrides: [{ date: 1, windows: [] }] },
            ];
            for (const input of bad) {
                expect(() => schedule(input as never)).toThrow(TypeError);
            }
            expect(() =>
                createBusinessCalendar({ workingSchedule: null as never })
            ).toThrow(TypeError);
            expect(() =>
                createBusinessCalendar({
                    holidays: [{ kind: "date", date: "2026-01-01" as never }],
                })
            ).toThrow(TypeError);
        });

        test("ignores undefined weekdays and accepts Temporal values", () => {
            const expected = 1;
            const calendar = schedule({
                weekly: {
                    1: undefined as never,
                    2: [
                        {
                            start: Temporal.PlainTime.from("09:00"),
                            end: Temporal.PlainTime.from("10:00"),
                        },
                    ],
                },
            });
            const result = [
                ...eachWorkingInterval(
                    instant("2026-06-15T00:00Z"),
                    instant("2026-06-17T00:00Z"),
                    calendar
                ),
            ].length;
            expect(result).toBe(expected);
        });

        test("describes remaining cron shapes", () => {
            const expected = [
                "At 09:00, on the second Friday of the month",
                "At 09:00, on days 1 and 2 of the month",
                "Every second, at minute 5 past every hour",
            ];
            const result = ["0 9 * * 5#2", "0 9 1,2 * *", "* 5 * * * *"].map(
                (e) => describeCron(parseCron(e))
            );
            expect(result).toEqual(expected);
        });

        test("describes hour and day-field combinations", () => {
            const expected = [
                "Every minute, during the 09:00 hour",
                "At 09:00, on day 1 of the month or on Monday through Wednesday",
                "At 09:00, on day 1 of the month, only on Tuesday, Thursday, Saturday and Sunday",
            ];
            const result = ["* 9 * * *", "0 9 1 * 1-3", "0 9 1 * */2"].map(
                (e) => describeCron(parseCron(e))
            );
            expect(result).toEqual(expected);
        });

        test("suggests nothing for unknown letters", () => {
            const date = Temporal.PlainDate.from("2026-06-15");
            expect(() => format(date, "Q YYYY", { strict: true })).toThrow(
                "Escape literal text"
            );
            expect(() => format(date, "[at] yyyy", { strict: true })).toThrow(
                'Did you mean "[at] YYYY"?'
            );
        });
    });
});
