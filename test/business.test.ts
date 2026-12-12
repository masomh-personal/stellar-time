import { describe, expect, test } from "bun:test";
import {
    addBusinessDays,
    addBusinessHours,
    businessHoursBetween,
    countBusinessDays,
    createBusinessCalendar,
    eachBusinessDay,
    eachHoliday,
    holidaysInYear,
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

        // Eager generator validation (throws before calling .next())
        expect(() => eachBusinessDay(d("2026-06-20"), d("2026-06-10"))).toThrow(
            RangeError
        );

        // Safe integer check on days
        expect(() => addBusinessDays(d("2026-06-15"), 1e20)).toThrow(
            RangeError
        );
        expect(() => subtractBusinessDays(d("2026-06-15"), 1e20)).toThrow(
            RangeError
        );

        // Impossible fixed holiday month/day pairs rejected at creation
        expect(() =>
            createBusinessCalendar({
                holidays: [{ kind: "fixed", month: 2, day: 30 }],
            })
        ).toThrow(RangeError);
        expect(() =>
            createBusinessCalendar({
                holidays: [{ kind: "fixed", month: 4, day: 31 }],
            })
        ).toThrow(RangeError);
        // Feb 29 remains valid
        expect(() =>
            createBusinessCalendar({
                holidays: [{ kind: "fixed", month: 2, day: 29 }],
            })
        ).not.toThrow();

        // Forged calendar object rejected by private WeakMap brand
        const forged = {
            weekendDays: new Set([6, 7]),
            holidays: [],
            workingHours: {
                start: t("09:00"),
                end: t("17:00"),
                timeZone: "UTC",
            },
        } as unknown as BusinessCalendar;
        expect(() => isBusinessDay(d("2026-06-15"), forged)).toThrow(TypeError);
    });

    test("weekendDays is frozen and immutable, non-ISO dates work, and O(1) holiday-free fast path matches", () => {
        const cal = createBusinessCalendar({
            holidays: [
                { kind: "date", date: d("2026-07-04").withCalendar("hebrew") },
            ],
        });
        expect(Object.isFrozen(cal.weekendDays)).toBe(true);
        expect("add" in cal.weekendDays).toBe(false);
        expect("delete" in cal.weekendDays).toBe(false);
        expect("clear" in cal.weekendDays).toBe(false);
        expect(cal.weekendDays.size).toBe(2);
        expect(cal.weekendDays.has(6)).toBe(true);
        expect(cal.weekendDays.has(1)).toBe(false);
        expect([...cal.weekendDays]).toEqual([6, 7]);
        expect([...cal.weekendDays.keys()]).toEqual([6, 7]);
        expect([...cal.weekendDays.values()]).toEqual([6, 7]);
        expect([...cal.weekendDays.entries()]).toEqual([
            [6, 6],
            [7, 7],
        ]);
        const seen: number[] = [];
        cal.weekendDays.forEach((v) => {
            seen.push(v);
        });
        expect(seen).toEqual([6, 7]);

        // Non-ISO PlainDate matches holiday and business day accurately
        const hebrewJuly4 = d("2026-07-04").withCalendar("hebrew");
        expect(isHoliday(hebrewJuly4, cal)).toBe(true);

        // O(1) fast path for holiday-free calendar (including starting on weekend)
        const noHolidays = createBusinessCalendar();
        expect(addBusinessDays(d("2026-06-13"), 5, noHolidays).toString()).toBe(
            "2026-06-19"
        );
        expect(
            addBusinessDays(d("2026-06-13"), 10, noHolidays).toString()
        ).toBe("2026-06-26");
        expect(
            addBusinessDays(d("2026-06-15"), -10, noHolidays).toString()
        ).toBe("2026-06-01");
        expect(
            countBusinessDays(d("2026-01-01"), d("2026-12-31"), noHolidays)
        ).toBe(261);
    });

    test("handles DST spring-forward working windows without inversion and guards all-holiday calendars", () => {
        // 2026-03-08 is Sunday spring-forward in America/New_York (02:00 -> 03:00 skipped)
        const makeSunCal = (start: string, end: string) =>
            createBusinessCalendar({
                weekendDays: [],
                workingHours: {
                    start: t(start),
                    end: t(end),
                    timeZone: "America/New_York",
                },
            });

        const dayStart = zdt("2026-03-08T00:00[America/New_York]");
        const dayEnd = zdt("2026-03-08T06:00[America/New_York]");

        // 02:30-03:15 -> snaps start to 03:00 -> 15 minutes
        expect(
            businessHoursBetween(
                dayStart,
                dayEnd,
                makeSunCal("02:30", "03:15")
            ).toString()
        ).toBe("PT15M");

        // 01:30-02:30 -> snaps end to 03:00 (= 02:00 EST) -> 30 minutes
        expect(
            businessHoursBetween(
                dayStart,
                dayEnd,
                makeSunCal("01:30", "02:30")
            ).toString()
        ).toBe("PT30M");

        // 02:15-02:45 -> both snap to 03:00 -> 0 minutes
        expect(
            businessHoursBetween(
                dayStart,
                dayEnd,
                makeSunCal("02:15", "02:45")
            ).toString()
        ).toBe("PT0S");

        // All-holiday calendar terminates quickly with RangeError
        const allHolidays = createBusinessCalendar({
            weekendDays: [1, 2, 3, 4, 5, 6],
            holidays: Array.from({ length: 53 }, (_, i) => ({
                kind: "custom" as const,
                resolve: (year: number) => {
                    const jan1 = Temporal.PlainDate.from({
                        year,
                        month: 1,
                        day: 1,
                    });
                    const offset = (7 - jan1.dayOfWeek + 7) % 7;
                    const candidate = jan1.add({ days: offset + i * 7 });
                    return candidate.year === year ? candidate : null;
                },
            })),
        });
        expect(() => nextBusinessDay(d("2026-01-01"), allHolidays)).toThrow(
            RangeError
        );
        expect(() => previousBusinessDay(d("2026-01-01"), allHolidays)).toThrow(
            RangeError
        );
        expect(() => addBusinessDays(d("2026-01-01"), 1, allHolidays)).toThrow(
            RangeError
        );
        expect(() =>
            addBusinessHours(
                zdt("2026-01-01T10:00[UTC]"),
                { hours: 1 },
                allHolidays
            )
        ).toThrow(RangeError);
    });

    test("holidaysInYear and eachHoliday enumerate observed holidays in chronological order", () => {
        const cal = createBusinessCalendar({
            holidays: [
                {
                    kind: "fixed",
                    month: 1,
                    day: 1,
                    observance: "nearestWeekday",
                },
                {
                    kind: "fixed",
                    month: 7,
                    day: 4,
                    observance: "nearestWeekday",
                },
                {
                    kind: "nthWeekday",
                    month: 11,
                    weekday: 4,
                    nth: 4,
                },
            ],
        });

        // 2026: Jan 1 (Thu), Jul 4 (Sat -> observed Fri Jul 3), Thanksgiving Nov 26
        expect(holidaysInYear(2026, cal).map((x) => x.toString())).toEqual([
            "2026-01-01",
            "2026-07-03",
            "2026-11-26",
        ]);

        // 2027: Jan 1 is Friday, 2028-01-01 is Saturday -> observed Fri 2027-12-31!
        expect(holidaysInYear(2027, cal).map((x) => x.toString())).toEqual([
            "2027-01-01",
            "2027-07-05",
            "2027-11-25",
            "2027-12-31",
        ]);

        // Empty default calendar returns []
        expect(holidaysInYear(2026)).toEqual([]);

        // eachHoliday spans multiple years cleanly
        const spanned = Array.from(
            eachHoliday(d("2026-07-01"), d("2027-07-05"), cal)
        ).map((x) => x.toString());
        expect(spanned).toEqual([
            "2026-07-03",
            "2026-11-26",
            "2027-01-01",
            "2027-07-05",
        ]);

        // Boundary validation
        expect(() => holidaysInYear("2026" as unknown as number, cal)).toThrow(
            TypeError
        );
        expect(() => holidaysInYear(2026.5, cal)).toThrow(RangeError);
        expect(() =>
            eachHoliday(d("2026-06-10"), d("2026-06-01"), cal)
        ).toThrow(RangeError);
    });
});
