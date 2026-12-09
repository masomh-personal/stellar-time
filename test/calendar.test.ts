import { describe, expect, test } from "bun:test";
import {
    eachDayOfInterval,
    eachDayOfMonth,
    endOfDay,
    endOfFiscalQuarter,
    endOfFiscalYear,
    endOfMonth,
    endOfQuarter,
    endOfWeek,
    endOfYear,
    fiscalQuarter,
    fiscalYear,
    isLeapYear,
    isWeekend,
    monthGrid,
    quarterOfYear,
    startOfDay,
    startOfFiscalQuarter,
    startOfFiscalYear,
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
        expect(() => fiscalYear(hebrewLeap)).toThrow(RangeError);
        expect(() => fiscalQuarter(hebrewLeap)).toThrow(RangeError);
        expect(() => startOfFiscalYear(hebrewLeap)).toThrow(RangeError);
        expect(() => endOfFiscalYear(hebrewLeap)).toThrow(RangeError);
        expect(() => startOfFiscalQuarter(hebrewLeap)).toThrow(RangeError);
        expect(() => endOfFiscalQuarter(hebrewLeap)).toThrow(RangeError);
    });

    test("startOfDay and endOfDay preserve type and are DST-safe", () => {
        const pd = Temporal.PlainDate.from("2026-06-17");
        expect(startOfDay(pd).toString()).toBe("2026-06-17");
        expect(endOfDay(pd).toString()).toBe("2026-06-17");

        const pdt = Temporal.PlainDateTime.from("2026-06-17T14:35:12.500");
        expect(startOfDay(pdt).toString()).toBe("2026-06-17T00:00:00");
        expect(endOfDay(pdt).toString()).toBe("2026-06-17T23:59:59.999999999");

        // Spring-forward 23-hour day in America/New_York
        const springDay = Temporal.ZonedDateTime.from(
            "2026-03-08T12:00:00[America/New_York]"
        );
        const sStart = startOfDay(springDay);
        const sEnd = endOfDay(springDay);
        expect(sStart.toString()).toBe(
            "2026-03-08T00:00:00-05:00[America/New_York]"
        );
        expect(sEnd.toString()).toBe(
            "2026-03-08T23:59:59.999999999-04:00[America/New_York]"
        );
        expect(sStart.until(sEnd.add({ nanoseconds: 1 })).hours).toBe(23);

        // Fall-back 25-hour day in America/New_York
        const fallDay = Temporal.ZonedDateTime.from(
            "2026-11-01T12:00:00[America/New_York]"
        );
        const fStart = startOfDay(fallDay);
        const fEnd = endOfDay(fallDay);
        expect(fStart.until(fEnd.add({ nanoseconds: 1 })).hours).toBe(25);

        // Midnight spring-forward transition (America/Havana 2026-03-08 skips 00:00..00:59)
        const havana = Temporal.ZonedDateTime.from(
            "2026-03-08T12:00:00[America/Havana]"
        );
        expect(startOfDay(havana).hour).toBe(1);
    });

    test("fiscal year and fiscal quarter helpers support custom startMonth", () => {
        // Default startMonth = 1 (calendar year)
        const jun = Temporal.PlainDate.from("2026-06-15");
        expect(fiscalYear(jun)).toBe(2026);
        expect(fiscalQuarter(jun)).toBe(2);
        expect(startOfFiscalYear(jun).toString()).toBe("2026-01-01");
        expect(endOfFiscalYear(jun).toString()).toBe("2026-12-31");
        expect(startOfFiscalQuarter(jun).toString()).toBe("2026-04-01");
        expect(endOfFiscalQuarter(jun).toString()).toBe("2026-06-30");

        // US federal fiscal year (startMonth = 10, October)
        const sep30 = Temporal.PlainDate.from("2026-09-30");
        const oct01 = Temporal.PlainDate.from("2026-10-01");
        expect(fiscalYear(sep30, { startMonth: 10 })).toBe(2026);
        expect(fiscalQuarter(sep30, { startMonth: 10 })).toBe(4);
        expect(startOfFiscalYear(sep30, { startMonth: 10 }).toString()).toBe(
            "2025-10-01"
        );
        expect(endOfFiscalYear(sep30, { startMonth: 10 }).toString()).toBe(
            "2026-09-30"
        );
        expect(startOfFiscalQuarter(sep30, { startMonth: 10 }).toString()).toBe(
            "2026-07-01"
        );
        expect(endOfFiscalQuarter(sep30, { startMonth: 10 }).toString()).toBe(
            "2026-09-30"
        );

        expect(fiscalYear(oct01, { startMonth: 10 })).toBe(2027);
        expect(fiscalQuarter(oct01, { startMonth: 10 })).toBe(1);
        expect(startOfFiscalYear(oct01, { startMonth: 10 }).toString()).toBe(
            "2026-10-01"
        );
        expect(endOfFiscalYear(oct01, { startMonth: 10 }).toString()).toBe(
            "2027-09-30"
        );
        expect(startOfFiscalQuarter(oct01, { startMonth: 10 }).toString()).toBe(
            "2026-10-01"
        );
        expect(endOfFiscalQuarter(oct01, { startMonth: 10 }).toString()).toBe(
            "2026-12-31"
        );

        // Leap year end of fiscal year (startMonth = 3 -> ends Feb 29 on leap year 2024)
        const mar2023 = Temporal.PlainDate.from("2023-05-10");
        expect(endOfFiscalYear(mar2023, { startMonth: 3 }).toString()).toBe(
            "2024-02-29"
        );

        // Preserves ZonedDateTime and PlainYearMonth support
        const ym = Temporal.PlainYearMonth.from("2026-04");
        expect(fiscalYear(ym, { startMonth: 4 })).toBe(2027);
        expect(fiscalQuarter(ym, { startMonth: 4 })).toBe(1);

        const zdt = Temporal.ZonedDateTime.from(
            "2026-11-15T10:30[America/New_York]"
        );
        expect(startOfFiscalQuarter(zdt, { startMonth: 10 }).toString()).toBe(
            "2026-10-01T00:00:00-04:00[America/New_York]"
        );
        expect(endOfFiscalQuarter(zdt, { startMonth: 10 }).toString()).toBe(
            "2026-12-31T23:59:59.999999999-05:00[America/New_York]"
        );

        // Boundary validation
        expect(() => fiscalYear(jun, { startMonth: 0 })).toThrow(RangeError);
        expect(() => fiscalYear(jun, { startMonth: 13 })).toThrow(RangeError);
        expect(() => fiscalYear(jun, { startMonth: 1.5 })).toThrow(RangeError);
        expect(() =>
            fiscalYear(jun, { startMonth: "10" as unknown as number })
        ).toThrow(TypeError);
        expect(() =>
            fiscalQuarter("2026-06-15" as unknown as Temporal.PlainDate)
        ).toThrow(TypeError);
    });
});
