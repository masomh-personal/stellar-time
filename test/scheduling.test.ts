import { describe, expect, test } from "bun:test";
import { eachAvailableSlot } from "../src/availability.js";
import {
    addBusinessHours,
    businessHoursBetween,
    createBusinessCalendar,
    eachWorkingInterval,
    nextWorkingTime,
    subtractBusinessHours,
    type BusinessCalendar,
    type WorkingScheduleInput,
} from "../src/business.js";
import { instantInterval, zonedInterval } from "../src/interval.js";

const zdt = (text: string): Temporal.ZonedDateTime =>
    Temporal.ZonedDateTime.from(text);
const ny = (text: string): Temporal.ZonedDateTime =>
    zdt(`${text}[America/New_York]`);
const day = [
    { start: "09:00", end: "12:00" },
    { start: "13:00", end: "17:00" },
];
const clinic = createBusinessCalendar({
    holidays: [{ kind: "date", date: Temporal.PlainDate.from("2026-12-25") }],
    workingSchedule: {
        timeZone: "America/New_York",
        weekly: { 1: day, 4: day, 5: [{ start: "22:00", end: "06:00" }] },
        overrides: [
            { date: "2026-12-24", windows: [{ start: "09:00", end: "12:00" }] },
        ],
    },
});

const label = (value: Temporal.ZonedDateTime): string =>
    value.toPlainDateTime().toString({ smallestUnit: "minute" });

describe("weekly working schedule", () => {
    describe("Basics", () => {
        test("applies lunch breaks, a half day and a holiday", () => {
            const expected = [
                "2026-12-24T09:00 2026-12-24T12:00",
                "2026-12-28T09:00 2026-12-28T12:00",
                "2026-12-28T13:00 2026-12-28T17:00",
            ];
            const result = Array.from(
                eachWorkingInterval(
                    ny("2026-12-24T00:00"),
                    ny("2026-12-29T00:00"),
                    clinic
                ),
                (span) => `${label(span.start)} ${label(span.end)}`
            );
            expect(result).toEqual(expected);
        });

        test("summarizes the envelope and keeps the simple shape", () => {
            const expected = ["00:00:00", "23:59:59.999999999", false];
            const simple = createBusinessCalendar();
            const result = [
                String(clinic.workingHours.start),
                String(clinic.workingHours.end),
                "workingSchedule" in simple,
            ];
            expect(result).toEqual(expected);
        });

        test("moves through lunch in both directions", () => {
            const expected = ["2026-12-28T14:00", "2026-12-28T11:00"];
            const result = [
                label(
                    addBusinessHours(
                        ny("2026-12-28T11:00"),
                        { hours: 2 },
                        clinic
                    )
                ),
                label(
                    subtractBusinessHours(
                        ny("2026-12-28T14:00"),
                        { hours: 2 },
                        clinic
                    )
                ),
            ];
            expect(result).toEqual(expected);
        });
    });

    describe("Edge Cases", () => {
        const make = (schedule: Partial<WorkingScheduleInput>) => () =>
            createBusinessCalendar({
                workingSchedule: { timeZone: "UTC", weekly: {}, ...schedule },
            });

        test("rejects invalid schedules", () => {
            const window = { start: "09:00", end: "12:00" };
            const cases: [() => unknown, RegExp][] = [
                [make({}), /at least one window/],
                [make({ weekly: { 1: [window, window] } }), /Overlapping/],
                [
                    make({
                        weekly: {
                            7: [{ start: "22:00", end: "10:00" }],
                            1: [window],
                        },
                    }),
                    /runs into weekday 1/,
                ],
                [
                    make({ weekly: { 1: [{ start: "9:00", end: "10:00" }] } }),
                    /HH:mm/,
                ],
                [
                    make({ weekly: { 1: [{ start: "09:00", end: "09:00" }] } }),
                    /different start and end/,
                ],
                [make({ weekly: { 8: [window] } as never }), /1 \(Monday\)/],
                [
                    make({
                        overrides: [
                            { date: "2026-01-01", windows: [] },
                            { date: "2026-01-01", windows: [] },
                        ],
                    }),
                    /Duplicate override/,
                ],
                [
                    make({ overrides: [{ date: "1 Jan", windows: [] }] }),
                    /YYYY-MM-DD/,
                ],
            ];
            for (const [run, message] of cases) expect(run).toThrow(message);
            expect(() =>
                createBusinessCalendar({
                    workingHours: clinic.workingHours,
                    workingSchedule: { timeZone: "UTC", weekly: {} },
                })
            ).toThrow(/not both/);
            expect(() => make({ weekly: 1 as never })()).toThrow(TypeError);
            expect(() => make({ overrides: {} as never })()).toThrow(TypeError);
        });

        test("opens a weekend day that has windows", () => {
            const expected = "2026-06-13T10:00";
            const calendar = createBusinessCalendar({
                workingSchedule: {
                    timeZone: "UTC",
                    weekly: { 6: [{ start: "10:00", end: "14:00" }] },
                },
            });
            const result = label(
                nextWorkingTime(
                    Temporal.Instant.from("2026-06-12T00:00Z"),
                    calendar
                )
            );
            expect(result).toBe(expected);
        });

        test("counts both passes of an overnight fold", () => {
            const expected = "PT5H";
            const calendar = createBusinessCalendar({
                workingSchedule: {
                    timeZone: "America/New_York",
                    weekly: { 6: [{ start: "23:00", end: "03:00" }] },
                },
            });
            const result = businessHoursBetween(
                ny("2026-10-31T00:00"),
                ny("2026-11-02T00:00"),
                calendar
            ).toString();
            expect(result).toBe(expected);
        });
    });
});

const slotStarts = (
    calendar: BusinessCalendar,
    from: Temporal.ZonedDateTime,
    to: Temporal.ZonedDateTime,
    extra: Record<string, unknown> = {}
): string[] =>
    Array.from(
        eachAvailableSlot(from, to, {
            calendar,
            duration: { minutes: 30 },
            ...extra,
        }),
        (slot) => label(slot.start).slice(11)
    );

describe("eachAvailableSlot", () => {
    const from = ny("2026-12-24T00:00");
    const to = ny("2026-12-25T00:00");

    describe("Basics", () => {
        test("keeps the grid fixed around a booking", () => {
            const expected = ["09:00", "10:30", "11:00", "11:30"];
            const busy = [
                zonedInterval(ny("2026-12-24T09:45"), ny("2026-12-24T10:10")),
            ];
            const result = slotStarts(clinic, from, to, { busy });
            expect(result).toEqual(expected);
        });

        test.each([
            ["[]", ["10:00", "10:30", "11:00", "11:30"]],
            ["[)", ["09:30", "10:00", "10:30", "11:00", "11:30"]],
        ] as const)(
            "a %s booking ending at a slot start blocks it only when closed",
            (bounds, expected) => {
                const booked = zonedInterval(
                    ny("2026-12-24T09:00"),
                    ny("2026-12-24T09:30"),
                    bounds
                );
                const result = slotStarts(clinic, from, to, { busy: [booked] });
                expect(result).toEqual([...expected]);
            }
        );

        test("applies buffers, step, notice and now", () => {
            const expected = ["10:45", "11:00", "11:15", "11:30"];
            const busy = [
                instantInterval(
                    ny("2026-12-24T09:00").toInstant(),
                    ny("2026-12-24T10:30").toInstant()
                ),
            ];
            const result = slotStarts(clinic, from, to, {
                busy,
                step: { minutes: 15 },
                bufferBefore: { minutes: 15 },
                bufferAfter: { minutes: 15 },
                minimumNotice: { hours: 1 },
                now: ny("2026-12-24T09:00"),
            });
            expect(result).toEqual(expected);
        });

        test("accepts open intervals and keeps their zone", () => {
            const expected = ["2026-06-15T09:00", "2026-06-15T10:00"];
            const open = [
                zonedInterval(
                    zdt("2026-06-15T09:00[Europe/Berlin]"),
                    zdt("2026-06-15T10:00[Europe/Berlin]")
                ),
                zonedInterval(
                    zdt("2026-06-15T10:00[Europe/Berlin]"),
                    zdt("2026-06-15T11:00[Europe/Berlin]")
                ),
            ];
            const result = Array.from(
                eachAvailableSlot(
                    Temporal.Instant.from("2026-06-15T00:00Z"),
                    Temporal.Instant.from("2026-06-16T00:00Z"),
                    { open, duration: { minutes: 60 } }
                ),
                (slot) => label(slot.start)
            );
            expect(result).toEqual(expected);
        });
    });

    describe("Edge Cases", () => {
        test("anchors the grid at the opening even when the query starts later", () => {
            const expected = ["09:30", "10:00"];
            const result = slotStarts(
                clinic,
                ny("2026-12-24T09:10"),
                ny("2026-12-24T10:30")
            );
            expect(result).toEqual(expected);
        });

        test("never starts a slot in a gap", () => {
            const expected = ["01:00", "03:00"];
            const calendar = createBusinessCalendar({
                workingSchedule: {
                    timeZone: "America/New_York",
                    weekly: { 7: [{ start: "01:00", end: "04:00" }] },
                },
            });
            const result = Array.from(
                eachAvailableSlot(
                    ny("2026-03-08T00:00"),
                    ny("2026-03-09T00:00"),
                    { calendar, duration: { hours: 1 } }
                ),
                (slot) => label(slot.start).slice(11)
            );
            expect(result).toEqual(expected);
        });

        test("rejects invalid options", () => {
            const call = (options: unknown) => () =>
                eachAvailableSlot(from, to, options as never);
            const duration = { minutes: 30 };
            expect(call(undefined)).toThrow(TypeError);
            expect(call({ duration })).toThrow(/exactly one/);
            expect(call({ calendar: clinic, open: [], duration })).toThrow(
                /exactly one/
            );
            expect(call({ calendar: {}, duration })).toThrow(TypeError);
            expect(call({ calendar: clinic, duration: {} })).toThrow(TypeError);
            expect(
                call({ calendar: clinic, duration: { minutes: 0 } })
            ).toThrow(/positive/);
            expect(call({ calendar: clinic, duration: { days: 1 } })).toThrow(
                /time-only/
            );
            expect(call({ open: [{}], duration })).toThrow(TypeError);
            expect(() =>
                eachAvailableSlot(to, from, { calendar: clinic, duration })
            ).toThrow(RangeError);
        });
    });
});

// Independent reference: decide every minute from its own wall clock.
const SCENARIOS = [
    ["America/New_York", "2026-03-07T00:00Z"],
    ["America/New_York", "2026-10-31T00:00Z"],
    ["Australia/Lord_Howe", "2026-04-04T00:00Z"],
    ["Europe/London", "2026-03-28T00:00Z"],
    ["America/Santiago", "2026-09-05T00:00Z"],
    ["Asia/Kolkata", "2028-02-27T00:00Z"],
    ["Pacific/Apia", "2011-12-28T00:00Z"],
] as const;

function random(seed: number): (limit: number) => number {
    let state = seed;
    return (limit) => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return Math.floor((state / 2 ** 32) * limit);
    };
}

const clock = (minutes: number): string =>
    `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

interface Model {
    readonly calendar: BusinessCalendar;
    /** Wall windows of a date in minutes from its midnight. */
    readonly windows: (date: Temporal.PlainDate) => [number, number][];
}

function randomModel(
    pick: (limit: number) => number,
    timeZone: string,
    base: Temporal.PlainDate
): Model {
    // Windows end by 06:00 the next day, so weekdays never conflict.
    const list = (): [number, number][] => {
        const result: [number, number][] = [];
        let at = 360 + pick(240);
        while (result.length < 2 && at < 1500) {
            const end = Math.min(at + 30 * (1 + pick(16)), 1800);
            result.push([at, end]);
            at = end + 30 * (1 + pick(8));
        }
        return pick(5) === 0 ? [] : result.filter(([open]) => open < 1440);
    };
    const text = (windows: [number, number][]) =>
        windows.map(([a, b]) => ({ start: clock(a), end: clock(b) }));
    const weekly = new Map(
        [1, 2, 3, 4, 5, 6, 7].map((d) => [d, list()] as const)
    );
    const overrides = new Map(
        [pick(4), 4 + pick(3)].map(
            (n) => [base.add({ days: n }).toString(), list()] as const
        )
    );
    const holiday = base.add({ days: pick(6) });
    return {
        calendar: createBusinessCalendar({
            holidays: [{ kind: "date", date: holiday }],
            workingSchedule: {
                timeZone,
                weekly: Object.fromEntries(
                    [...weekly].map(([d, w]) => [d, text(w)])
                ),
                overrides: [...overrides].map(([date, w]) => ({
                    date,
                    windows: text(w),
                })),
            },
        }),
        windows: (date) =>
            overrides.get(date.toString()) ??
            (date.equals(holiday) ? [] : weekly.get(date.dayOfWeek)!),
    };
}

// The window, named by its start date and position, that contains a local time.
function windowAt(
    model: Model,
    local: Temporal.ZonedDateTime
): string | undefined {
    const minute = local.hour * 60 + local.minute;
    for (const [back, at] of [
        [0, minute],
        [1, minute + 1440],
    ] as const) {
        const date = local.toPlainDate().subtract({ days: back });
        const index = model
            .windows(date)
            .findIndex(([a, b]) => a <= at && at < b);
        if (index >= 0) return `${date.toString()}#${index}`;
    }
    return undefined;
}

// Randomly generated overrides may collide with a neighbouring night, which
// the library rejects; draw again until the schedule is valid.
function validModel(
    pick: (limit: number) => number,
    timeZone: string,
    base: Temporal.PlainDate
): Model {
    for (;;) {
        try {
            return randomModel(pick, timeZone, base);
        } catch (error) {
            if (!String(error).includes("Overlapping windows")) throw error;
        }
    }
}

describe("schedule reference model", () => {
    describe("Stress Tests", () => {
        test("working time and slots match a minute-by-minute model", () => {
            const failures: string[] = [];
            let compared = 0;
            for (const [timeZone, iso] of SCENARIOS) {
                const start = Temporal.Instant.from(iso);
                const base = start.toZonedDateTimeISO(timeZone).toPlainDate();
                for (const seed of [17, 4271, 3779, 99]) {
                    const pick = random(seed);
                    const model = validModel(pick, timeZone, base);
                    const minutes = 6 * 1440;
                    // Windows that began before the query still set its grid.
                    const lead = 2 * 1440;
                    const windowOf = Array.from(
                        { length: lead + minutes },
                        (_, i) =>
                            windowAt(
                                model,
                                start
                                    .add({ minutes: i - lead })
                                    .toZonedDateTimeISO(timeZone)
                            )
                    );
                    const end = start.add({ minutes });
                    const worked = windowOf.slice(lead).filter(Boolean).length;
                    const total = businessHoursBetween(
                        start,
                        end,
                        model.calendar
                    ).total("minutes");
                    if (total !== worked)
                        failures.push(
                            `${timeZone} ${seed}: ${total} != ${worked}`
                        );

                    const busy = Array.from({ length: 6 }, () => {
                        const at = pick(minutes - 200);
                        return [at, at + 15 + pick(180)] as const;
                    });
                    const step = 5 * (2 + pick(9));
                    const openings = new Map<string, number>();
                    const expected: number[] = [];
                    for (let i = 0; i < windowOf.length; i++) {
                        const name = windowOf[i];
                        if (name === undefined) continue;
                        if (!openings.has(name)) openings.set(name, i);
                        const at = i - lead;
                        if (
                            (i - openings.get(name)!) % step === 0 &&
                            at >= 0 &&
                            at + 30 <= minutes &&
                            windowOf
                                .slice(i, i + 30)
                                .every((other) => other === name) &&
                            busy.every(([a, b]) => b <= at || a >= at + 40)
                        )
                            expected.push(at);
                    }
                    const result = Array.from(
                        eachAvailableSlot(start, end, {
                            calendar: model.calendar,
                            duration: { minutes: 30 },
                            step: { minutes: step },
                            bufferAfter: { minutes: 10 },
                            busy: busy.map(([a, b]) =>
                                instantInterval(
                                    start.add({ minutes: a }),
                                    start.add({ minutes: b })
                                )
                            ),
                        }),
                        (slot) =>
                            start.until(slot.start.toInstant()).total("minutes")
                    );
                    if (result.join() !== expected.join())
                        failures.push(
                            `${timeZone} ${seed}: [${result.join()}] != [${expected.join()}]`
                        );
                    compared += expected.length;
                }
            }
            expect(failures).toEqual([]);
            // Guards against a model and a library that both find nothing.
            expect(compared).toBeGreaterThan(200);
        });
    });
});
