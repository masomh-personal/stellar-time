import { expect, test } from "bun:test";
import { createRecurrenceRule, occurrences } from "../src/recurrence.js";
import {
    addBusinessDays,
    addBusinessHours,
    createBusinessCalendar,
    eachBusinessDay,
    eachHoliday,
    holidaysInYear,
    previousWorkingTime,
    subtractBusinessHours,
    nextWorkingTime,
} from "../src/business.js";
import {
    parsePlainDate,
    parsePlainDateTime,
    parsePlainTime,
} from "../src/parse.js";

const MAX =
    Temporal.Instant.fromEpochNanoseconds(8_640_000_000_000_000_000_000n);
const MIN =
    Temporal.Instant.fromEpochNanoseconds(-8_640_000_000_000_000_000_000n);
const T = (s: string) => Temporal.PlainTime.from(s);
const allDay = (timeZone: string) =>
    createBusinessCalendar({
        weekendDays: [],
        workingHours: { start: T("00:00"), end: T("23:59"), timeZone },
    });

test("business calendar rejects malformed holiday names and working-hour times", () => {
    expect(() =>
        createBusinessCalendar({
            holidays: [{ kind: "fixed", month: 1, day: 1, name: 5 as never }],
        })
    ).toThrow(/name to be a string/);
    const end = T("17:00");
    expect(() =>
        createBusinessCalendar({
            workingHours: { start: "09:00" as never, end, timeZone: "UTC" },
        })
    ).toThrow(/workingHours.start/);
    expect(() =>
        createBusinessCalendar({
            workingHours: {
                start: end,
                end: "18:00" as never,
                timeZone: "UTC",
            },
        })
    ).toThrow(/workingHours.end/);
});

test("leap-day holidays at the Temporal year limits follow the leap year", () => {
    const leapDay = createBusinessCalendar({
        holidays: [{ kind: "fixed", month: 2, day: 29 }],
    });
    expect(holidaysInYear(-271821, leapDay)).toEqual([]);
    expect(holidaysInYear(275760, leapDay).map(String)).toEqual([
        "+275760-02-29",
    ]);
});

test("a calendar without holidays yields none", () => {
    const start = Temporal.PlainDate.from("2026-01-01");
    expect([...eachHoliday(start, start.add({ years: 1 }))]).toEqual([]);
});

test("working-time arithmetic accepts Duration instances", () => {
    const start = Temporal.Instant.from("2026-06-15T09:00Z");
    expect(
        addBusinessHours(start, Temporal.Duration.from({ hours: 1 })).toString()
    ).toBe("2026-06-15T10:00:00+00:00[UTC]");
});

test("working-time navigation is inclusive at both Temporal instant limits", () => {
    expect(previousWorkingTime(MAX, allDay("UTC")).toInstant()).toEqual(MAX);
    expect(previousWorkingTime(MAX, allDay("Etc/GMT-14")).toInstant()).toEqual(
        MAX
    );
    const nearMin = MIN.add({ hours: 1 });
    expect(
        previousWorkingTime(nearMin, allDay("Etc/GMT-14")).toInstant()
    ).toEqual(nearMin);
});

test("working-time results beyond the Temporal instant range throw", () => {
    const office = createBusinessCalendar({
        weekendDays: [],
        workingHours: { start: T("09:00"), end: T("17:00"), timeZone: "UTC" },
    });
    const exceeds = /exceeds the Temporal instant range/;
    expect(() =>
        addBusinessHours(
            MAX.subtract({ hours: 1 }),
            { hours: 2 },
            allDay("UTC")
        )
    ).toThrow(exceeds);
    expect(() =>
        subtractBusinessHours(
            MIN.add({ hours: 1 }),
            { hours: 2 },
            allDay("UTC")
        )
    ).toThrow(exceeds);
    expect(() => nextWorkingTime(MAX, office)).toThrow(exceeds);
});

test("pattern parsing accepts trailing literals, morning meridiems and omitted minutes", () => {
    expect(parsePlainDate("2026-01-01x", "YYYY-MM-DDx").toString()).toBe(
        "2026-01-01"
    );
    expect(parsePlainTime("09:00 AM", "HH:mm A").toString()).toBe("09:00:00");
    expect(() => parsePlainTime("09:00 PM", "HH:mm A")).toThrow(RangeError);
    expect(
        parsePlainDateTime("2026-01-01 14", "YYYY-MM-DD HH").toString()
    ).toBe("2026-01-01T14:00:00");
});

test("a null duration is a TypeError, not working-time navigation", () => {
    const saturday = Temporal.Instant.from("2026-06-13T12:00Z");
    expect(() => addBusinessHours(saturday, null as never)).toThrow(TypeError);
    expect(() => subtractBusinessHours(saturday, null as never)).toThrow(
        TypeError
    );
});

test("selector lists and nth values report wrong types as TypeError", () => {
    const dtstart = Temporal.ZonedDateTime.from(
        "2026-01-05T09:00[America/New_York]"
    );
    const rule = (extra: object) => () =>
        createRecurrenceRule({ dtstart, frequency: "yearly", ...extra });
    for (const extra of [
        { byWeekday: null },
        { byMonth: "1" },
        { byMonth: Object.assign(new Array<number>(3), { 0: 1, 2: 3 }) },
        { byMonthDay: ["5"] },
        { nthWeekday: { weekday: 1, nth: "1" } },
    ])
        expect(rule(extra as never), JSON.stringify(extra)).toThrow(TypeError);
    for (const extra of [
        { byMonth: [] },
        { byMonth: [13] },
        { byMonthDay: [0] },
    ])
        expect(rule(extra as never), JSON.stringify(extra)).toThrow(RangeError);
    expect(() =>
        createBusinessCalendar({
            holidays: [
                { kind: "nthWeekday", month: 1, weekday: 1, nth: "1" as never },
            ],
        })
    ).toThrow(TypeError);
});

test("results never return a caller's Temporal subclass", () => {
    class Zoned extends Temporal.ZonedDateTime {}
    const rule = createRecurrenceRule({
        dtstart: new Zoned(1_781_000_000_000_000_000n, "UTC"),
        frequency: "daily",
        count: 2,
    });
    expect(rule.dtstart.constructor).toBe(Temporal.ZonedDateTime);
    for (const run of occurrences(rule))
        expect(run.constructor).toBe(Temporal.ZonedDateTime);

    class Day extends Temporal.PlainDate {}
    const monday = new Day(2026, 6, 15);
    expect(addBusinessDays(monday, 0).constructor).toBe(Temporal.PlainDate);
    for (const day of eachBusinessDay(monday, monday.add({ days: 1 })))
        expect(day.constructor).toBe(Temporal.PlainDate);
});
