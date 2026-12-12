import { test, expect } from "bun:test";
import * as calendar from "../src/calendar.js";
import { offsetReader } from "./timezone.model.js";

const extended = process.env.STELLAR_EXTENDED === "1";
const day = 86400000;

// Thursday determines the ISO week year. Day zero of the next month gives
// its predecessor's length without Temporal arithmetic.
function isoWeek(ms: number) {
    const thursday = ms + (4 - (new Date(ms).getUTCDay() || 7)) * day;
    const year = new Date(thursday).getUTCFullYear();
    return {
        year,
        week: 1 + Math.floor((thursday - Date.UTC(year, 0, 1)) / (7 * day)),
        monday: thursday - 3 * day,
    };
}

for (const seed of extended ? [1] : [73, 199, 431]) {
    test(`Gregorian cycle and ISO weeks, seed ${seed}`, () => {
        let state = seed;
        for (let i = 0; i < 146097; i += extended ? 1 : 1 + (state % 317)) {
            state = (state * 16807) % 2147483647;
            const ms = Date.UTC(2000, 0, 1 + i);
            const d = new Date(ms);
            const year = d.getUTCFullYear();
            const month = d.getUTCMonth();
            const value = new Temporal.PlainDate(
                year,
                month + 1,
                d.getUTCDate()
            );
            const week = isoWeek(ms);
            const monday = calendar.startOfWeek(value);
            expect(
                [
                    calendar.isLeapYear(year),
                    calendar.endOfMonth(value).day,
                    calendar.quarterOfYear(value),
                    monday.yearOfWeek,
                    monday.weekOfYear,
                    monday.toString(),
                    calendar.endOfWeek(value).toString(),
                ],
                value.toString()
            ).toEqual([
                new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1,
                new Date(Date.UTC(year, month + 1, 0)).getUTCDate(),
                Math.ceil((month + 1) / 3),
                week.year,
                week.week,
                new Date(week.monday).toISOString().slice(0, 10),
                new Date(week.monday + 6 * day).toISOString().slice(0, 10),
            ]);
        }
    }, 60000);
}

// Scan actual UTC minutes, including both visits to disconnected dates.
// These fixtures have minute-aligned offsets and transitions.
for (const [zone, utc] of [
    ["America/Goose_Bay", "1988-10-30T02:01Z"],
    ["America/Goose_Bay", "2009-11-01T03:01Z"],
    ["America/St_Johns", "2009-11-01T02:31Z"],
    ["Pacific/Apia", "2011-12-30T10:00Z"],
    ["Asia/Kathmandu", "1985-12-31T18:30Z"],
    ["America/Sao_Paulo", "2018-11-04T03:00Z"],
] as const) {
    test(`civil envelopes near ${zone} ${utc}`, () => {
        const offset = offsetReader(zone);
        const center = Date.parse(utc);
        const bounds = new Map<string, { start: number; end: number }>();
        function keys(ms: number) {
            const local = ms + offset(ms);
            const date = new Date(local);
            const y = date.getUTCFullYear();
            const m = date.getUTCMonth();
            return {
                Day: Math.floor(local / day),
                Week: isoWeek(Math.floor(local / day) * day).monday,
                Month: y * 12 + m,
                Quarter: y * 4 + Math.floor(m / 3),
                Year: y,
            };
        }
        const first = center - 2 * day;
        const last = center + 2 * day;
        for (let ms = first; ms < last; ms += 60000) {
            for (const [period, id] of Object.entries(keys(ms))) {
                const key = period + id;
                const range = bounds.get(key) ?? { start: ms, end: ms };
                range.end = ms + 60000;
                bounds.set(key, range);
            }
        }
        for (
            let ms = center - day;
            ms <= center + day;
            ms += extended ? 60000 : 1800000
        ) {
            const value = new Temporal.ZonedDateTime(
                BigInt(ms) * 1000000n,
                zone
            );
            const ids = keys(ms);
            for (const period of [
                "Day",
                "Week",
                "Month",
                "Quarter",
                "Year",
            ] as const) {
                const range = bounds.get(period + ids[period])!;
                const start =
                    calendar[`startOf${period}`](value).epochNanoseconds;
                const end = calendar[`endOf${period}`](value).epochNanoseconds;
                const label = `${period} ${value}`;
                expect(
                    start <= value.epochNanoseconds &&
                        end >= value.epochNanoseconds,
                    label
                ).toBe(true);
                if (range.start > first)
                    expect(start, label).toBe(BigInt(range.start) * 1000000n);
                if (range.end < last)
                    expect(end, label).toBe(BigInt(range.end) * 1000000n - 1n);
            }
        }
    }, 60000);
}

test("common Hebrew years can border a leap month in the same fiscal year", () => {
    const date = Temporal.PlainDate.from({
        calendar: "hebrew",
        year: 5785,
        month: 1,
        day: 1,
    });
    expect(date.monthsInYear).toBe(12);
    for (const fn of [
        calendar.fiscalQuarter,
        calendar.fiscalYear,
        calendar.startOfFiscalQuarter,
        calendar.endOfFiscalQuarter,
        calendar.startOfFiscalYear,
        calendar.endOfFiscalYear,
    ]) {
        expect(() => fn(date, { startMonth: 12 })).toThrow(RangeError);
    }
});

test("inclusive date iteration stops at maximum and validates calendars eagerly", () => {
    const max = Temporal.PlainDate.from("+275760-09-13");
    expect([...calendar.eachDayOfInterval(max, max)]).toHaveLength(1);
    expect(() =>
        calendar.eachDayOfInterval(max, max.withCalendar("gregory"))
    ).toThrow(RangeError);
});

test("explicit null fields do not select defaults", () => {
    const date = Temporal.PlainDate.from("2026-06-01");
    expect(() =>
        calendar.startOfWeek(date, { weekStartsOn: null as never })
    ).toThrow(TypeError);
    expect(() =>
        calendar.fiscalYear(date, { startMonth: null as never })
    ).toThrow(TypeError);
    expect(() =>
        calendar.isWeekend(date, { weekendDays: null as never })
    ).toThrow(TypeError);
    expect(() =>
        calendar.monthGrid(date.toPlainYearMonth(), {
            fixedWeeks: null as never,
        })
    ).toThrow(TypeError);
    expect(() =>
        calendar.isWeekend(date, { weekendDays: new Array(2) })
    ).toThrow(TypeError);
    expect(() => calendar.startOfMonth({} as never)).toThrow(TypeError);
    expect(() => calendar.isLeapYear(NaN)).toThrow(RangeError);
    expect(() => calendar.isLeapYear("2000" as never)).toThrow(TypeError);
    expect(() =>
        calendar.eachDayOfInterval(date, date.subtract({ days: 1 }))
    ).toThrow(RangeError);
});

test("zoned boundaries clip to the first and last representable instant", () => {
    const limit = 8_640_000_000_000_000_000_000n;
    for (const zone of ["UTC", "America/New_York", "+14:00"]) {
        const min = new Temporal.ZonedDateTime(-limit, zone);
        const max = new Temporal.ZonedDateTime(limit, zone);
        for (const period of [
            "Day",
            "Week",
            "Month",
            "Quarter",
            "Year",
            "FiscalYear",
            "FiscalQuarter",
        ] as const) {
            expect(
                calendar[`startOf${period}`](min).epochNanoseconds,
                `${zone} ${period}`
            ).toBe(-limit);
            expect(
                calendar[`endOf${period}`](max).epochNanoseconds,
                `${zone} ${period}`
            ).toBe(limit);
        }
    }
});

test("fiscal boundaries retain the input zone and twelve-month calendar", () => {
    const input = Temporal.ZonedDateTime.from(
        "2024-03-31T23:00[Europe/Berlin]"
    ).withCalendar("persian");
    for (let startMonth = 1; startMonth <= 12; startMonth++) {
        for (const period of ["FiscalYear", "FiscalQuarter"] as const) {
            const start = calendar[`startOf${period}`](input, { startMonth });
            const end = calendar[`endOf${period}`](input, { startMonth });
            expect(start.calendarId).toBe(input.calendarId);
            expect(end.timeZoneId).toBe(input.timeZoneId);
            expect(
                start.epochNanoseconds <= input.epochNanoseconds &&
                    end.epochNanoseconds >= input.epochNanoseconds
            ).toBe(true);
            expect(
                start
                    .add({ months: period === "FiscalYear" ? 12 : 3 })
                    .equals(end.add({ nanoseconds: 1 }))
            ).toBe(true);
        }
    }
});
