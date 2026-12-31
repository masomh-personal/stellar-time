import { expect, test } from "bun:test";
import {
    formatCalendarRelative,
    formatRelative,
    type CalendarRelativeOptions,
} from "../src/relative.js";

const date = Temporal.PlainDate.from("2024-01-01");

test("calendar month midpoint depends on the actual month length", () => {
    for (const [start, days] of [
        ["2023-02-01", 28],
        ["2024-02-01", 29],
        ["2024-04-01", 30],
        ["2024-05-01", 31],
    ] as const) {
        const now = Temporal.PlainDateTime.from(`${start}T00:00`);
        const half = now.add({ hours: days * 12 });
        const options: CalendarRelativeOptions<Temporal.PlainDateTime> = {
            now,
            unit: "month",
        };
        expect(
            formatCalendarRelative(half.subtract({ nanoseconds: 1 }), options)
        ).toBe("this month");
        expect(formatCalendarRelative(half, options)).toBe("next month");
        expect(
            formatCalendarRelative(half, { ...options, now: now.add({ days }) })
        ).toBe("last month");
    }
});

test("leap year and Hebrew leap month use the input calendar", () => {
    expect(
        formatCalendarRelative(date.add({ days: 182 }), {
            now: date,
            unit: "year",
        })
    ).toBe("this year");
    expect(
        formatCalendarRelative(date.add({ days: 183 }), {
            now: date,
            unit: "year",
        })
    ).toBe("next year");
    // 1 Tishrei 5784 to 1 Nisan 5784 spans seven Hebrew months but six ISO months.
    const now = Temporal.PlainDate.from("2023-09-16[u-ca=hebrew]");
    const target = Temporal.PlainDate.from("2024-04-09[u-ca=hebrew]");
    expect(formatCalendarRelative(target, { now, unit: "month" })).toBe(
        "in 7 months"
    );
});

test.each([
    ["2026-06-15T23:00", "2026-06-16T01:00"],
    ["2026-06-15T20:00", "2026-06-16T07:00"],
    ["2026-06-15T08:00", "2026-06-16T20:00"],
])("day unit counts calendar dates from %s to %s", (from, to) => {
    const plain = {
        now: Temporal.PlainDateTime.from(from),
        target: Temporal.PlainDateTime.from(to),
    };
    const zoned = {
        now: plain.now.toZonedDateTime("America/New_York"),
        target: plain.target.toZonedDateTime("America/New_York"),
    };
    const expected = ["tomorrow", "yesterday", "tomorrow", "yesterday"];
    const result = [
        formatCalendarRelative(plain.target, { now: plain.now, unit: "day" }),
        formatCalendarRelative(plain.now, { now: plain.target, unit: "day" }),
        formatCalendarRelative(zoned.target, { now: zoned.now, unit: "day" }),
        formatCalendarRelative(zoned.now, { now: zoned.target, unit: "day" }),
    ];
    expect(result).toEqual(expected);
});

test("day unit changes at local midnight on 23- and 25-hour New York days", () => {
    for (const [day, minutes] of [
        ["2024-03-10", 690],
        ["2024-11-03", 750],
    ] as const) {
        const now = Temporal.ZonedDateTime.from(
            `${day}T00:00[America/New_York]`
        );
        const half = now.add({ minutes });
        const midnight = now.add({ days: 1 });
        const lastInstant = midnight.subtract({ nanoseconds: 1 });
        const options = { now, unit: "day" } as const;
        expect(formatCalendarRelative(half, options)).toBe("today");
        expect(formatCalendarRelative(lastInstant, options)).toBe("today");
        expect(formatCalendarRelative(midnight, options)).toBe("tomorrow");
        expect(
            formatRelative(
                minutes === 690 ? half : half.subtract({ nanoseconds: 1 }),
                { now, unit: "day" }
            )
        ).toBe(minutes === 690 ? "today" : "tomorrow");
    }
});

test("local week ties follow 167- and 169-hour New York weeks", () => {
    for (const [day, minutes] of [
        ["2024-03-10", 5010],
        ["2024-11-03", 5070],
    ] as const) {
        const now = Temporal.ZonedDateTime.from(
            `${day}T00:00[America/New_York]`
        );
        const half = now.add({ minutes });
        const before = half.subtract({ nanoseconds: 1 });
        const options = { now, unit: "week" } as const;
        expect(formatCalendarRelative(before, options)).toBe("this week");
        expect(formatCalendarRelative(half, options)).toBe("next week");
    }
});

test("day unit still rejects mismatched calendars", () => {
    const plain = date.toPlainDateTime();
    const zoned = date.toZonedDateTime("UTC");
    const comparePlain = () =>
        formatCalendarRelative(plain, {
            now: plain.withCalendar("hebrew"),
            unit: "day",
        });
    const compareZoned = () =>
        formatCalendarRelative(zoned, {
            now: zoned.withCalendar("hebrew"),
            unit: "day",
        });
    expect(comparePlain).toThrow(RangeError);
    expect(compareZoned).toThrow(RangeError);
});

test("week rounding respects localized display options", () => {
    const now = date.toPlainDateTime();
    const display = { style: "short", numeric: "always" } as const;
    expect(
        formatCalendarRelative(now.subtract({ hours: 84 }), {
            now,
            unit: "week",
            locale: "de-DE",
            ...display,
        })
    ).toBe(new Intl.RelativeTimeFormat("de-DE", display).format(-1, "week"));
});

test("requires compatible reference, calendar, zone, and explicit calendar unit", () => {
    const zoned = date.toZonedDateTime("UTC");
    expect(() =>
        formatCalendarRelative(date, {
            // @ts-expect-error The reference must match the target class.
            now: date.toPlainDateTime(),
            unit: "day",
        })
    ).toThrow(TypeError);
    const instant = zoned.toInstant();
    expect(() =>
        // @ts-expect-error Instants have no calendar.
        formatCalendarRelative(instant, { now: zoned, unit: "day" })
    ).toThrow(TypeError);
    // @ts-expect-error No implicit clock.
    expect(() => formatCalendarRelative(date, { unit: "day" })).toThrow(
        TypeError
    );
    // @ts-expect-error No automatic units.
    expect(() => formatCalendarRelative(date, { now: date })).toThrow(
        TypeError
    );
    expect(() =>
        // @ts-expect-error Hours are elapsed units.
        formatCalendarRelative(date, { now: date, unit: "hour" })
    ).toThrow(RangeError);
    expect(() =>
        formatCalendarRelative(date, {
            now: date.withCalendar("hebrew"),
            unit: "month",
        })
    ).toThrow(RangeError);
    expect(() =>
        formatCalendarRelative(zoned, {
            now: zoned.withTimeZone("Asia/Tokyo"),
            unit: "day",
        })
    ).toThrow(RangeError);
    for (const key of ["now", "unit", "style", "numeric", "locale"]) {
        expect(() =>
            formatCalendarRelative(date, {
                now: date,
                unit: "day",
                [key]: null,
            })
        ).toThrow(TypeError);
    }
});

test("omitted now falls back to the current clock for each target type", () => {
    // Targets long before any plausible clock keep the assertion deterministic.
    for (const target of [
        Temporal.Instant.fromEpochMilliseconds(0),
        Temporal.ZonedDateTime.from("1900-01-01T00:00[UTC]"),
        Temporal.PlainDate.from("1900-01-01"),
        Temporal.PlainDateTime.from("1900-01-01T00:00"),
    ])
        expect(formatRelative(target)).toMatch(/^\d+ years ago$/);
    expect(() =>
        formatCalendarRelative(
            date,
            undefined as unknown as CalendarRelativeOptions<Temporal.PlainDate>
        )
    ).toThrow(TypeError);
});
