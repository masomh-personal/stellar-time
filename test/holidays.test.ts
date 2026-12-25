import { describe, expect, test } from "bun:test";
import {
    createBusinessCalendar,
    holidaysInYear,
    isHoliday,
} from "../src/business.js";
import {
    easterHoliday,
    easterSunday,
    US_FEDERAL_HOLIDAYS,
} from "../src/holidays.js";

describe("Basics", () => {
    test("western Easter matches published dates", () => {
        const expected = [
            "1954-04-18",
            "1981-04-19",
            "2000-04-23",
            "2008-03-23",
            "2011-04-24",
            "2019-04-21",
            "2024-03-31",
            "2025-04-20",
            "2026-04-05",
            "2027-03-28",
            "2038-04-25",
            "2285-03-22",
        ];
        const result = expected.map((date) =>
            String(easterSunday(Number(date.slice(0, 4))))
        );
        expect(result).toEqual(expected);
    });

    test("Orthodox Easter matches published dates", () => {
        const expected = [
            "2008-04-27",
            "2016-05-01",
            "2021-05-02",
            "2023-04-16",
            "2024-05-05",
            "2025-04-20",
            "2026-04-12",
            "2027-05-02",
            "2028-04-16",
            "2029-04-08",
            "2030-04-28",
        ];
        const result = expected.map((date) =>
            String(
                easterSunday(Number(date.slice(0, 4)), {
                    tradition: "orthodox",
                })
            )
        );
        expect(result).toEqual(expected);
    });

    test("US federal holidays of 2027, observed", () => {
        const calendar = createBusinessCalendar({
            holidays: US_FEDERAL_HOLIDAYS,
        });
        const expected = [
            "2027-01-01",
            "2027-01-18",
            "2027-02-15",
            "2027-05-31",
            "2027-06-18",
            "2027-07-05",
            "2027-09-06",
            "2027-10-11",
            "2027-11-11",
            "2027-11-25",
            "2027-12-24",
            // New Year's Day 2028 is a Saturday.
            "2027-12-31",
        ];
        const result = holidaysInYear(2027, calendar).map(String);
        expect(result).toEqual(expected);
    });
});

describe("Edge Cases", () => {
    test("offsets cross year ends and the supported range", () => {
        const calendar = createBusinessCalendar({
            holidays: [easterHoliday(366), easterHoliday(-366)],
        });
        const later = easterSunday(2026).add({ days: 366 });
        const expected = [true, false];
        const result = [
            isHoliday(later, calendar),
            isHoliday(Temporal.PlainDate.from("1500-04-01"), calendar),
        ];
        expect(result).toEqual(expected);
    });

    test("the constant and its rules are frozen", () => {
        const expected = true;
        const result =
            Object.isFrozen(US_FEDERAL_HOLIDAYS) &&
            US_FEDERAL_HOLIDAYS.every((rule) => Object.isFrozen(rule));
        expect(result).toBe(expected);
    });

    test("invalid input", () => {
        const expected = [RangeError, RangeError, TypeError, RangeError];
        const result = [
            () => easterSunday(1582),
            () => easterSunday(2026.5),
            () => easterSunday("2026" as unknown as number),
            () => easterHoliday(367),
        ];
        result.forEach((run, i) => expect(run).toThrow(expected[i]!));
        expect(() =>
            easterSunday(2026, { tradition: "coptic" as "western" })
        ).toThrow(RangeError);
    });
});
