import { describe, expect, test } from "bun:test";
import {
    eachDayOfInterval,
    eachDayOfMonth,
    endOfMonth,
    endOfQuarter,
    endOfWeek,
    endOfYear,
    isLeapYear,
    isWeekend,
    monthGrid,
    quarterOfYear,
    startOfMonth,
    startOfQuarter,
    startOfWeek,
    startOfYear,
} from "../src/calendar.js";

describe("calendar", () => {
    test("startOfWeek and endOfWeek with ISO Monday default and custom weekStartsOn", () => {
        // 2026-06-17 is Wednesday (dayOfWeek = 3)
        const wed = Temporal.PlainDate.from("2026-06-17");
        expect(startOfWeek(wed).toString()).toBe("2026-06-15");
        expect(endOfWeek(wed).toString()).toBe("2026-06-21");

        // Sunday-start week (weekStartsOn: 7)
        expect(startOfWeek(wed, { weekStartsOn: 7 }).toString()).toBe(
            "2026-06-14"
        );
        expect(endOfWeek(wed, { weekStartsOn: 7 }).toString()).toBe(
            "2026-06-20"
        );

        // PlainDateTime preserves type and sets 00:00:00 / 23:59:59.999999999
        const dt = Temporal.PlainDateTime.from("2026-06-17T14:30:00");
        expect(startOfWeek(dt).toString()).toBe("2026-06-15T00:00:00");
        expect(endOfWeek(dt).toString()).toBe("2026-06-21T23:59:59.999999999");

        // ZonedDateTime preserves timeZoneId
        const zdt = Temporal.ZonedDateTime.from(
            "2026-06-17T14:30[America/New_York]"
        );
        expect(startOfWeek(zdt).toString()).toBe(
            "2026-06-15T00:00:00-04:00[America/New_York]"
        );
        expect(endOfWeek(zdt).toString()).toBe(
            "2026-06-21T23:59:59.999999999-04:00[America/New_York]"
        );
    });

    test("startOfMonth, endOfMonth, startOfQuarter, endOfQuarter, startOfYear, endOfYear", () => {
        const leapFeb = Temporal.PlainDate.from("2024-02-10");
        expect(startOfMonth(leapFeb).toString()).toBe("2024-02-01");
        expect(endOfMonth(leapFeb).toString()).toBe("2024-02-29");

        const nonLeapFeb = Temporal.PlainDate.from("2026-02-10");
        expect(endOfMonth(nonLeapFeb).toString()).toBe("2026-02-28");

        const q2 = Temporal.PlainDate.from("2026-05-15");
        expect(startOfQuarter(q2).toString()).toBe("2026-04-01");
        expect(endOfQuarter(q2).toString()).toBe("2026-06-30");

        const q4 = Temporal.PlainDate.from("2026-11-20");
        expect(startOfQuarter(q4).toString()).toBe("2026-10-01");
        expect(endOfQuarter(q4).toString()).toBe("2026-12-31");

        expect(startOfYear(q2).toString()).toBe("2026-01-01");
        expect(endOfYear(q2).toString()).toBe("2026-12-31");
    });

    test("quarterOfYear", () => {
        expect(quarterOfYear(Temporal.PlainDate.from("2026-01-01"))).toBe(1);
        expect(quarterOfYear(Temporal.PlainDate.from("2026-03-31"))).toBe(1);
        expect(quarterOfYear(Temporal.PlainDate.from("2026-04-01"))).toBe(2);
        expect(quarterOfYear(Temporal.PlainDate.from("2026-09-30"))).toBe(3);
        expect(quarterOfYear(Temporal.PlainYearMonth.from("2026-12"))).toBe(4);
    });

    test("isWeekend with default and custom weekend days", () => {
        const fri = Temporal.PlainDate.from("2026-06-12"); // Friday = 5
        const sat = Temporal.PlainDate.from("2026-06-13"); // Saturday = 6
        const sun = Temporal.PlainDate.from("2026-06-14"); // Sunday = 7
        const mon = Temporal.PlainDate.from("2026-06-15"); // Monday = 1

        expect(isWeekend(fri)).toBe(false);
        expect(isWeekend(sat)).toBe(true);
        expect(isWeekend(sun)).toBe(true);
        expect(isWeekend(mon)).toBe(false);

        // Friday–Saturday weekend (e.g. Middle East)
        expect(isWeekend(fri, { weekendDays: [5, 6] })).toBe(true);
        expect(isWeekend(sun, { weekendDays: [5, 6] })).toBe(false);
    });

    test("isLeapYear for integers and Temporal values", () => {
        expect(isLeapYear(2000)).toBe(true);
        expect(isLeapYear(1900)).toBe(false);
        expect(isLeapYear(2024)).toBe(true);
        expect(isLeapYear(2026)).toBe(false);
        expect(isLeapYear(Temporal.PlainDate.from("2024-06-01"))).toBe(true);
        expect(isLeapYear(Temporal.PlainYearMonth.from("2026-02"))).toBe(false);
    });

    test("eachDayOfInterval and eachDayOfMonth yield lazy inclusive sequences", () => {
        const range = Array.from(
            eachDayOfInterval(
                Temporal.PlainDate.from("2026-02-27"),
                Temporal.PlainDate.from("2026-03-02")
            )
        ).map((d) => d.toString());
        expect(range).toEqual([
            "2026-02-27",
            "2026-02-28",
            "2026-03-01",
            "2026-03-02",
        ]);

        const single = Array.from(
            eachDayOfInterval(
                Temporal.PlainDate.from("2026-06-15"),
                Temporal.PlainDate.from("2026-06-15")
            )
        );
        expect(single).toHaveLength(1);

        const febLeap = Array.from(
            eachDayOfMonth(Temporal.PlainYearMonth.from("2024-02"))
        );
        expect(febLeap).toHaveLength(29);
        expect(febLeap[0]?.toString()).toBe("2024-02-01");
        expect(febLeap[28]?.toString()).toBe("2024-02-29");
    });

    test("monthGrid builds natural and fixed 6-week grids", () => {
        // 2026-02 starts on Sunday (dayOfWeek = 7) and has 28 days
        const ym = Temporal.PlainYearMonth.from("2026-02");

        // ISO Monday start: 5 rows (Jan 26 .. Mar 1)
        const isoGrid = monthGrid(ym);
        expect(isoGrid).toHaveLength(5);
        expect(isoGrid[0]?.[0]?.toString()).toBe("2026-01-26");
        expect(isoGrid[4]?.[6]?.toString()).toBe("2026-03-01");

        // Sunday start: exactly 4 rows (Feb 1 .. Feb 28)
        const sunGrid = monthGrid(ym, { weekStartsOn: 7 });
        expect(sunGrid).toHaveLength(4);
        expect(sunGrid[0]?.[0]?.toString()).toBe("2026-02-01");
        expect(sunGrid[3]?.[6]?.toString()).toBe("2026-02-28");

        // Fixed 6 weeks: always 6 rows of 7 days
        const fixed = monthGrid(ym, { weekStartsOn: 7, fixedWeeks: true });
        expect(fixed).toHaveLength(6);
        for (const row of fixed) {
            expect(row).toHaveLength(7);
        }
        expect(fixed[5]?.[6]?.toString()).toBe("2026-03-14");
    });

    test("quarter helpers reject non-12-month calendar years", () => {
        // 5784 is a 13-month Hebrew leap year
        const hebrewLeap = Temporal.PlainDate.from({
            calendar: "hebrew",
            year: 5784,
            month: 13,
            day: 1,
        });
        expect(() => quarterOfYear(hebrewLeap)).toThrow(RangeError);
        expect(() => startOfQuarter(hebrewLeap)).toThrow(RangeError);
        expect(() => endOfQuarter(hebrewLeap)).toThrow(RangeError);
    });
});
