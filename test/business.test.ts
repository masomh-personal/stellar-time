import { describe, expect, test } from "bun:test";
import {
    addBusinessDays,
    addBusinessHours,
    businessHoursBetween,
    countBusinessDays,
    createBusinessCalendar,
    eachBusinessDay,
    isBusinessDay,
    isHoliday,
    nextBusinessDay,
    previousBusinessDay,
    subtractBusinessDays,
    type BusinessCalendar,
} from "../src/business.js";

const d = (iso: string): Temporal.PlainDate => Temporal.PlainDate.from(iso);
const t = (iso: string): Temporal.PlainTime => Temporal.PlainTime.from(iso);
const zdt = (iso: string): Temporal.ZonedDateTime =>
    Temporal.ZonedDateTime.from(iso);

describe("business", () => {
    test("default Mon–Fri calendar operations", () => {
        // 2026-06-12 is Friday, 2026-06-13 Sat, 2026-06-14 Sun, 2026-06-15 Mon
        expect(isBusinessDay(d("2026-06-12"))).toBe(true);
        expect(isBusinessDay(d("2026-06-13"))).toBe(false);
        expect(isBusinessDay(d("2026-06-14"))).toBe(false);
        expect(isHoliday(d("2026-06-12"))).toBe(false);

        expect(nextBusinessDay(d("2026-06-12")).toString()).toBe("2026-06-15");
        expect(previousBusinessDay(d("2026-06-15")).toString()).toBe(
            "2026-06-12"
        );

        expect(addBusinessDays(d("2026-06-12"), 0).toString()).toBe(
            "2026-06-12"
        );
        expect(addBusinessDays(d("2026-06-12"), 1).toString()).toBe(
            "2026-06-15"
        );
        expect(addBusinessDays(d("2026-06-12"), 5).toString()).toBe(
            "2026-06-19"
        );
        expect(addBusinessDays(d("2026-06-15"), -1).toString()).toBe(
            "2026-06-12"
        );
        expect(subtractBusinessDays(d("2026-06-15"), 2).toString()).toBe(
            "2026-06-11"
        );

        expect(countBusinessDays(d("2026-06-12"), d("2026-06-15"))).toBe(2);
        expect(
            [...eachBusinessDay(d("2026-06-12"), d("2026-06-16"))].map((x) =>
                x.toString()
            )
        ).toEqual(["2026-06-12", "2026-06-15", "2026-06-16"]);
    });

    test("custom weekends and all holiday rule types + observance shifts", () => {
        const cal = createBusinessCalendar({
            holidays: [
                // Fixed date on Saturday 2026-07-04 -> nearestWeekday shifts to Friday 2026-07-03
                {
                    kind: "fixed",
                    month: 7,
                    day: 4,
                    observance: "nearestWeekday",
                    name: "Independence Day",
                },
                // Fixed date on Saturday 2028-01-01 -> nearestWeekday shifts to Friday 2027-12-31!
                {
                    kind: "fixed",
                    month: 1,
                    day: 1,
                    observance: "nearestWeekday",
                    name: "New Year",
                },
                // Fixed date on Sunday 2026-06-14 -> followingMonday shifts to 2026-06-15
                {
                    kind: "fixed",
                    month: 6,
                    day: 14,
                    observance: "followingMonday",
                },
                // Fixed date on Sunday 2026-08-16 -> precedingFriday shifts to 2026-08-14
                {
                    kind: "fixed",
                    month: 8,
                    day: 16,
                    observance: "precedingFriday",
                },
                // Fixed leap day (skipped in non-leap years)
                { kind: "fixed", month: 2, day: 29, observance: "none" },
                // Memorial Day: last Monday of May (2026-05-25)
                {
                    kind: "nthWeekday",
                    month: 5,
                    weekday: 1,
                    nth: -1,
                    name: "Memorial Day",
                },
                // Thanksgiving: 4th Thursday of November (2026-11-26)
                {
                    kind: "nthWeekday",
                    month: 11,
                    weekday: 4,
                    nth: 4,
                    name: "Thanksgiving",
                },
                // 5th weekday that may not exist in some months
                { kind: "nthWeekday", month: 2, weekday: 1, nth: 5 },
                // Explicit one-off date
                {
                    kind: "date",
                    date: d("2026-09-10"),
                    name: "Company Offsite",
                },
                // Custom resolver
                {
                    kind: "custom",
                    resolve: (year) => (year === 2026 ? d("2026-04-03") : null),
                    name: "Good Friday",
                },
            ],
        });

        // Independence Day observed Friday July 3, 2026
        expect(isHoliday(d("2026-07-03"), cal)).toBe(true);
        expect(isBusinessDay(d("2026-07-03"), cal)).toBe(false);
        expect(isHoliday(d("2026-07-04"), cal)).toBe(false);

        // Year-boundary observance shift: 2028-01-01 (Sat) observed on 2027-12-31 (Fri)!
        expect(isHoliday(d("2027-12-31"), cal)).toBe(true);
        expect(isBusinessDay(d("2027-12-31"), cal)).toBe(false);

        // followingMonday and precedingFriday
        expect(isHoliday(d("2026-06-15"), cal)).toBe(true);
        expect(isHoliday(d("2026-08-14"), cal)).toBe(true);

        // Leap day observed in 2024, skipped cleanly in 2026
        expect(isHoliday(d("2024-02-29"), cal)).toBe(true);

        // Nth weekday rules
        expect(isHoliday(d("2026-05-25"), cal)).toBe(true);
        expect(isHoliday(d("2026-11-26"), cal)).toBe(true);

        // Explicit date & custom resolver
        expect(isHoliday(d("2026-09-10"), cal)).toBe(true);
        expect(isHoliday(d("2026-04-03"), cal)).toBe(true);

        // Custom Friday–Saturday weekend (e.g., Middle East schedule)
        const friSat = createBusinessCalendar({ weekendDays: [5, 6] });
        expect(isBusinessDay(d("2026-06-12"), friSat)).toBe(false); // Friday
        expect(isBusinessDay(d("2026-06-14"), friSat)).toBe(true); // Sunday
    });

    test("addBusinessHours and businessHoursBetween handle weekends, holidays, and DST transitions", () => {
        const ny = createBusinessCalendar({
            holidays: [{ kind: "date", date: d("2026-06-15") }], // Monday holiday
            workingHours: {
                start: t("09:00"),
                end: t("17:00"),
                timeZone: "America/New_York",
            },
        });

        // Friday 16:00 + 3 business hours -> skips Sat, Sun, Mon holiday -> Tuesday 11:00
        const friLate = zdt("2026-06-12T16:00[America/New_York]");
        const target = addBusinessHours(friLate, { hours: 3 }, ny);
        expect(target.toString()).toBe(
            "2026-06-16T11:00:00-04:00[America/New_York]"
        );

        // Zero duration returns same instant in calendar timezone
        expect(
            addBusinessHours(
                Temporal.Instant.from("2026-06-12T20:00:00Z"),
                { hours: 0 },
                ny
            ).toString()
        ).toBe("2026-06-12T16:00:00-04:00[America/New_York]");

        // Starting before working hours begins counting at 09:00
        const early = zdt("2026-06-16T07:30[America/New_York]");
        expect(
            addBusinessHours(early, { hours: 2, minutes: 30 }, ny).toString()
        ).toBe("2026-06-16T11:30:00-04:00[America/New_York]");

        // businessHoursBetween round-trips with addBusinessHours
        const elapsed = businessHoursBetween(friLate, target, ny);
        expect(elapsed.hours).toBe(3);
        expect(elapsed.minutes).toBe(0);

        // Equal endpoints -> 0 hours
        expect(businessHoursBetween(friLate, friLate, ny).hours).toBe(0);

        // Across America/New_York DST spring-forward weekend (2026-03-06 Fri -> 2026-03-09 Mon)
        const preDst = zdt("2026-03-06T15:00[America/New_York]"); // EST -05:00
        const postDst = addBusinessHours(preDst, { hours: 4 }, ny); // 2h Fri + 2h Mon
        expect(postDst.toString()).toBe(
            "2026-03-09T11:00:00-04:00[America/New_York]"
        ); // EDT -04:00
        expect(businessHoursBetween(preDst, postDst, ny).hours).toBe(4);
    });

    test("error boundaries reject invalid calendars, rules, dates, days, and SLA durations", () => {
        expect(() =>
            createBusinessCalendar(null as unknown as Record<string, never>)
        ).toThrow(TypeError);
        expect(() =>
            createBusinessCalendar({
                weekendDays: "sat" as unknown as (6 | 7)[],
            })
        ).toThrow(TypeError);
        expect(() =>
            createBusinessCalendar({ weekendDays: [1, 2, 3, 4, 5, 6, 7] })
        ).toThrow(RangeError);
        expect(() =>
            createBusinessCalendar({
                holidays: "none" as unknown as [],
            })
        ).toThrow(TypeError);
        expect(() =>
            createBusinessCalendar({
                holidays: [
                    null as unknown as {
                        kind: "date";
                        date: Temporal.PlainDate;
                    },
                ],
            })
        ).toThrow(TypeError);
        expect(() =>
            createBusinessCalendar({
                holidays: [
                    {
                        kind: "fixed",
                        month: 13,
                        day: 1,
                    },
                ],
            })
        ).toThrow(RangeError);
        expect(() =>
            createBusinessCalendar({
                holidays: [
                    {
                        kind: "fixed",
                        month: 7,
                        day: 4,
                        observance: "invalid" as unknown as "none",
                    },
                ],
            })
        ).toThrow(RangeError);
        expect(() =>
            createBusinessCalendar({
                holidays: [
                    {
                        kind: "nthWeekday",
                        month: 5,
                        weekday: 1,
                        nth: 0 as unknown as 1,
                    },
                ],
            })
        ).toThrow(RangeError);
        expect(() =>
            createBusinessCalendar({
                holidays: [
                    {
                        kind: "custom",
                        resolve: "fn" as unknown as () => null,
                    },
                ],
            })
        ).toThrow(TypeError);
        expect(() =>
            createBusinessCalendar({
                holidays: [
                    { kind: "unknown" } as unknown as {
                        kind: "date";
                        date: Temporal.PlainDate;
                    },
                ],
            })
        ).toThrow(RangeError);
        expect(() =>
            createBusinessCalendar({
                workingHours: {
                    start: t("17:00"),
                    end: t("09:00"),
                    timeZone: "UTC",
                },
            })
        ).toThrow(RangeError);
        expect(() =>
            createBusinessCalendar({
                workingHours: {
                    start: t("09:00"),
                    end: t("17:00"),
                    timeZone: "Invalid/Zone",
                },
            })
        ).toThrow(RangeError);

        expect(() =>
            isBusinessDay(d("2026-06-15"), {} as unknown as BusinessCalendar)
        ).toThrow(TypeError);
        expect(() =>
            addBusinessDays(d("2026-06-15"), "2" as unknown as number)
        ).toThrow(TypeError);
        expect(() => addBusinessDays(d("2026-06-15"), 1.5)).toThrow(RangeError);
        expect(() =>
            subtractBusinessDays(d("2026-06-15"), "1" as unknown as number)
        ).toThrow(TypeError);
        expect(() => subtractBusinessDays(d("2026-06-15"), 1.5)).toThrow(
            RangeError
        );
        expect(() =>
            countBusinessDays(d("2026-06-20"), d("2026-06-10"))
        ).toThrow(RangeError);
        expect(() => [
            ...eachBusinessDay(d("2026-06-20"), d("2026-06-10")),
        ]).toThrow(RangeError);

        const ts = zdt("2026-06-15T10:00[UTC]");
        expect(() => addBusinessHours(ts, { days: 1 })).toThrow(RangeError);
        expect(() => addBusinessHours(ts, { hours: -1 })).toThrow(RangeError);
        expect(() =>
            businessHoursBetween(
                zdt("2026-06-15T12:00[UTC]"),
                zdt("2026-06-15T10:00[UTC]")
            )
        ).toThrow(RangeError);

        // Custom holiday returning non-PlainDate throws TypeError
        const badCustom = createBusinessCalendar({
            holidays: [
                {
                    kind: "custom",
                    resolve: () =>
                        "2026-01-01" as unknown as Temporal.PlainDate,
                },
            ],
        });
        expect(() => isHoliday(d("2026-01-01"), badCustom)).toThrow(TypeError);
    });
});
