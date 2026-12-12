import { afterEach, expect, test } from "bun:test";
import { localeWeekSettings, startOfWeek } from "../src/calendar.js";
import { formatIsoWeekDate } from "../src/format.js";
import { parseIsoWeekDate } from "../src/parse.js";

// Independent Gregorian rule: a week year has 53 weeks iff it starts on a
// Thursday, or on a Wednesday in a leap year (ISO 8601, via Jan 1 weekday).
function januaryFirstWeekday(year: number): number {
    const y = year - 1;
    const days =
        365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400);
    return (((days % 7) + 7) % 7) + 1; // 0001-01-01 was a Monday.
}

function isLeap(year: number): boolean {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function hasWeek53(year: number): boolean {
    const jan1 = januaryFirstWeekday(year);
    return jan1 === 4 || (jan1 === 3 && isLeap(year));
}

test("week 53 exists exactly in long week years 0000 through 9999", () => {
    let long = 0;
    for (let year = 0; year <= 9999; year++) {
        const y = String(year).padStart(4, "0");
        const last = parseIsoWeekDate(`${y}-W52-7`);
        expect(formatIsoWeekDate(last)).toBe(`${y}-W52-7`);
        if (hasWeek53(year)) {
            long++;
            const date = parseIsoWeekDate(`${y}-W53-1`);
            expect(date.yearOfWeek).toBe(year);
            expect(date.weekOfYear).toBe(53);
            expect(formatIsoWeekDate(date)).toBe(`${y}-W53-1`);
        } else {
            expect(() => parseIsoWeekDate(`${y}-W53-1`), y).toThrow(RangeError);
        }
    }
    expect(long).toBe(25 * 71); // 71 long years per 400-year cycle.
});

test("every date round-trips across week-year boundaries for a century", () => {
    let date = Temporal.PlainDate.from("2000-01-01");
    const end = Temporal.PlainDate.from("2101-01-01");
    let previous = "";
    while (Temporal.PlainDate.compare(date, end) < 0) {
        const text = formatIsoWeekDate(date);
        expect(Temporal.PlainDate.compare(parseIsoWeekDate(text), date)).toBe(
            0
        );
        expect(text > previous).toBe(true); // Lexical order matches time.
        previous = text;
        date = date.add({ days: 1 });
    }
});

test("week years can differ from calendar years at both ends", () => {
    const cases: [string, string][] = [
        ["2026-W53-5", "2027-01-01"],
        ["2027-W01-1", "2027-01-04"],
        ["2025-W01-1", "2024-12-30"],
        ["2020-W53-7", "2021-01-03"],
        ["0000-W01-1", "0000-01-03"],
        ["9999-W52-7", "+010000-01-02"],
    ];
    for (const [week, iso] of cases) {
        expect(parseIsoWeekDate(week).toString()).toBe(iso);
        expect(formatIsoWeekDate(Temporal.PlainDate.from(iso))).toBe(week);
    }
});

test("week dates reject loose syntax and nonexistent weeks", () => {
    for (const input of [
        "2026-W00-1",
        "2026-W54-1",
        "2026-W01-0",
        "2026-W01-8",
        "2026-w01-1",
        "2026W011",
        "2026-W1-1",
        "+002026-W01-1",
        "2026-W01",
        "2026-W01-1\n",
        "2025-W53-1",
    ]) {
        expect(() => parseIsoWeekDate(input), input).toThrow(RangeError);
    }
    expect(() => parseIsoWeekDate(20260101 as never)).toThrow(TypeError);
});

test("formatting requires an ISO PlainDate with a four-digit week year", () => {
    expect(() =>
        formatIsoWeekDate(Temporal.PlainDateTime.from("2026-01-01") as never)
    ).toThrow(TypeError);
    expect(() =>
        formatIsoWeekDate(
            Temporal.PlainDate.from("2026-01-05").withCalendar("gregory")
        )
    ).toThrow(RangeError);
    for (const iso of ["0000-01-02", "+010000-01-03"]) {
        expect(
            () => formatIsoWeekDate(Temporal.PlainDate.from(iso)),
            iso
        ).toThrow(RangeError);
    }
});

const proto = Intl.Locale.prototype as unknown as Record<string, unknown>;
const original = Object.getOwnPropertyDescriptors(proto);

afterEach(() => {
    for (const key of ["getWeekInfo", "weekInfo"]) {
        delete proto[key];
        const descriptor = original[key];
        if (descriptor) Object.defineProperty(proto, key, descriptor);
    }
});

test("locale week settings expose CLDR first day and weekend", () => {
    const us = localeWeekSettings("en-US");
    expect(us).toEqual({ firstDay: 7, weekend: [6, 7] });
    expect(localeWeekSettings("de-DE")).toEqual({
        firstDay: 1,
        weekend: [6, 7],
    });
    expect(localeWeekSettings("en-US-u-fw-mon").firstDay).toBe(1);
    expect(Object.isFrozen(us)).toBe(true);
    expect(Object.isFrozen(us.weekend)).toBe(true);
    expect(
        startOfWeek(Temporal.PlainDate.from("2026-06-17"), {
            weekStartsOn: us.firstDay,
        }).toString()
    ).toBe("2026-06-14");
});

test("locale week settings validate input and runtime data", () => {
    expect(() => localeWeekSettings(undefined as never)).toThrow(TypeError);
    expect(() => localeWeekSettings("not a locale")).toThrow(RangeError);

    delete proto.getWeekInfo;
    Object.defineProperty(proto, "weekInfo", {
        configurable: true,
        get: () => ({ firstDay: 6, weekend: [6, 5] }),
    });
    expect(localeWeekSettings("ar-EG")).toEqual({
        firstDay: 6,
        weekend: [5, 6],
    });

    Object.defineProperty(proto, "weekInfo", {
        configurable: true,
        get: () => ({ firstDay: 0, weekend: [] }),
    });
    expect(() => localeWeekSettings("en")).toThrow(RangeError);

    Object.defineProperty(proto, "weekInfo", {
        configurable: true,
        get: () => ({ firstDay: 1, weekend: "6,7" }),
    });
    expect(() => localeWeekSettings("en")).toThrow(/weekend to be an array/);

    delete proto.weekInfo;
    expect(() => localeWeekSettings("en")).toThrow(/week info is unavailable/);
});
