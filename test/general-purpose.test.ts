import { describe, expect, test } from "bun:test";
import {
    createBusinessCalendar,
    isBusinessDay,
    subtractBusinessHours,
} from "../src/business.js";
import {
    isSameQuarter,
    isSameWeek,
    nextWeekday,
    previousWeekday,
} from "../src/calendar.js";
import { isFuture, isPast, isToday } from "../src/compare.js";
import { format } from "../src/format.js";
import {
    parsePlainDate,
    parsePlainDateTime,
    parsePlainTime,
} from "../src/parse.js";

const date = Temporal.PlainDate.from("2026-06-15");
const zoned = Temporal.ZonedDateTime.from("2026-06-15T12:00[America/New_York]");

// The month form Intl itself puts next to a day.
function contextual(locale: string, value: Temporal.PlainDate): string {
    return new Intl.DateTimeFormat(locale, {
        day: "numeric",
        month: "long",
        calendar: "gregory",
        timeZone: "UTC",
    })
        .formatToParts(new Date(`${value.toString()}T12:00Z`))
        .find((part) => part.type === "month")!.value;
}

describe("month names", () => {
    test("uses the form that goes next to a day", () => {
        for (const locale of ["ru", "pl", "cs", "uk", "fi", "hr", "lt"]) {
            const expected = `15 ${contextual(locale, date)}`;
            const result = format(date, "D MMMM", { locale });
            expect(result).toBe(expected);
        }
    });

    test("keeps the standalone name without a day or for numeric forms", () => {
        for (const locale of ["ru", "ja", "zh", "ko", "ca", "en-US"]) {
            const expected = new Intl.DateTimeFormat(locale, {
                month: "long",
                calendar: "gregory",
                timeZone: "UTC",
            }).format(new Date("2026-06-15T12:00Z"));
            const result = format(date, "MMMM [D]", { locale });
            expect(result).toBe(`${expected} D`);
        }
        for (const locale of ["ja", "zh", "ko", "ca"]) {
            const expected = format(date, "MMMM", { locale });
            const result = format(date, "D|MMMM", { locale }).split("|")[1]!;
            expect(result).toBe(expected);
        }
    });

    test("parses what format writes, ignoring case", () => {
        for (const locale of ["en-US", "fr-FR", "ru", "tr", "el", "ja"]) {
            for (let month = 1; month <= 12; month++) {
                const expected = date.with({ month }).toString();
                const text = format(date.with({ month }), "D MMMM YYYY", {
                    locale,
                });
                for (const input of [text, text.toLocaleUpperCase(locale)]) {
                    const result = parsePlainDate(input, "D MMMM YYYY", {
                        locale,
                    }).toString();
                    expect(result).toBe(expected);
                }
                const standalone = format(date.with({ month }), "MMMM", {
                    locale,
                });
                expect(
                    parsePlainDate(`${standalone} 15 2026`, "MMMM D YYYY", {
                        locale,
                    }).month
                ).toBe(month);
            }
        }
    });

    test("keeps long and short names apart", () => {
        const expected = "2026-06-15T09:30:00";
        const result = parsePlainDateTime(
            "jun 15 2026 09:30",
            "MMM D YYYY HH:mm"
        ).toString();
        expect(result).toBe(expected);
        expect(() => parsePlainDate("Jun 15 2026", "MMMM D YYYY")).toThrow(
            RangeError
        );
        expect(() => parsePlainDate("June 15 2026", "MMM D YYYY")).toThrow(
            RangeError
        );
    });

    test("rejects unsupported tokens, locales and ambiguous patterns", () => {
        expect(() => parsePlainTime("June", "MMMM")).toThrow(RangeError);
        expect(() => parsePlainDate("Mon", "ddd")).toThrow(RangeError);
        expect(() =>
            parsePlainDate("x", "MMMM", { locale: 1 as never })
        ).toThrow(TypeError);
        expect(() =>
            parsePlainDate("x", "YYYY-MM-DD", { locale: "!" })
        ).toThrow(RangeError);
        // Japanese month names start with digits.
        expect(() =>
            parsePlainDate("x", "DMMMM YYYY", { locale: "ja" })
        ).toThrow("Ambiguous numeric fields");
        expect(parsePlainDate("5June2026", "DMMMMYYYY").toString()).toBe(
            "2026-06-05"
        );
    });
});

// No current CLDR locale has two months with one name, so fake one.
test("rejects a locale whose month names collide", () => {
    const Original = Intl.DateTimeFormat;
    try {
        Intl.DateTimeFormat = class {
            format = (): string => "same";
            formatToParts = (): Intl.DateTimeFormatPart[] => [];
        } as unknown as typeof Intl.DateTimeFormat;
        expect(() =>
            parsePlainDate("x", "MMMM", { locale: "en-GB-x-clash" })
        ).toThrow("two months are named");
    } finally {
        Intl.DateTimeFormat = Original;
    }
});

describe("locale-aware month names", () => {
    test("matches whole names by locale, including decomposed input", () => {
        const expected = "2026-03-15";
        for (const name of ["ΜΆΡΤΙΟΣ", "Μαρτίου", "μαρτιος"]) {
            for (const text of [name, name.normalize("NFD")]) {
                const result = parsePlainDate(
                    `15 ${text} 2026`,
                    "D MMMM YYYY",
                    {
                        locale: "el",
                    }
                ).toString();
                expect(result).toBe(expected);
            }
        }
    });

    test("keeps literals case-sensitive and rejects unknown names", () => {
        const parse = (input: string) => () =>
            parsePlainDate(input, "D [de] MMMM YYYY", { locale: "es" });
        const expected = "2026-03-15";
        const result = parse("15 de MARZO 2026")().toString();
        expect(result).toBe(expected);
        expect(parse("15 DE marzo 2026")).toThrow(RangeError);
        expect(parse("15 de marzoo 2026")).toThrow(RangeError);
        expect(parse("15 de  2026")).toThrow(RangeError);
    });
});

describe("format PlainYearMonth", () => {
    const month = Temporal.PlainYearMonth.from("2026-06");

    test("formats year and month tokens", () => {
        const expected = "June Jun 06 6 2026 26 D";
        const result = format(month, "MMMM MMM MM M YYYY YY [D]");
        expect(result).toBe(expected);
    });

    test("names months of other calendars", () => {
        const hebrew = date.withCalendar("hebrew").toPlainYearMonth();
        const expected = format(date.withCalendar("hebrew"), "MMMM YYYY");
        const result = format(hebrew, "MMMM YYYY");
        expect(result).toBe(expected);
    });

    test("rejects day, weekday, time and zone tokens", () => {
        for (const token of ["D", "DD", "dddd", "HH", "A", "Z", "zzz"]) {
            expect(() => format(month, token)).toThrow(RangeError);
        }
        const time = Temporal.PlainTime.from("12:00");
        expect(() => format(time, "D")).toThrow(RangeError);
    });
});

describe("isToday, isPast, isFuture", () => {
    test("compare against an injected now", () => {
        const expected = [true, false, false];
        const result = [isToday, isPast, isFuture].map((is) =>
            is(date, { now: date })
        );
        expect(result).toEqual(expected);
        expect(isPast(date.subtract({ days: 1 }), { now: date })).toBe(true);
        expect(isFuture(date.add({ days: 1 }), { now: date })).toBe(true);
        expect(isFuture(zoned.add({ hours: 1 }), { now: zoned })).toBe(true);
        expect(isPast(zoned.toInstant(), { now: zoned })).toBe(false);
        const noon = date.toPlainDateTime("12:00");
        expect(isFuture(noon.add({ hours: 1 }), { now: noon })).toBe(true);
    });

    test.each([
        ["past Instant", zoned.subtract({ hours: 1 }).toInstant(), true],
        ["past ZonedDateTime", zoned.subtract({ hours: 1 }), true],
        ["future Instant", zoned.add({ hours: 1 }).toInstant(), false],
        ["future ZonedDateTime", zoned.add({ hours: 1 }), false],
    ])("tells a %s from its opposite", (_name, value, past) => {
        const expected = [past, !past];
        const result = [isPast, isFuture].map((is) =>
            is(value, { now: zoned })
        );
        expect(result).toEqual(expected);
    });

    test("views now in the value's zone and ignores calendars", () => {
        const now = Temporal.Instant.from("2026-06-16T02:00Z");
        const expected = true;
        const result = isToday(zoned.withCalendar("hebrew"), { now });
        expect(result).toBe(expected);
        expect(
            isToday(date.toPlainDateTime(), {
                now: date.toPlainDateTime("23:00"),
            })
        ).toBe(true);
        expect(isToday(date.withCalendar("japanese"), { now: date })).toBe(
            true
        );
    });

    test("rejects instants for isToday and mismatched references", () => {
        expect(() => isToday(zoned.toInstant() as never)).toThrow(TypeError);
        expect(() => isPast(date, { now: zoned })).toThrow(TypeError);
        expect(() => isFuture(zoned, { now: date })).toThrow(TypeError);
        expect(() => isPast("2026" as never)).toThrow(TypeError);
        expect(() => isPast(date, null as never)).toThrow(TypeError);
    });

    test("default to the system clock", () => {
        const far = Temporal.PlainDate.from("+200000-01-01");
        const expected = [false, false, true];
        const result = [isToday(far), isPast(far), isFuture(far)];
        expect(result).toEqual(expected);
    });
});

describe("week, quarter and weekday helpers", () => {
    test("isSameWeek respects weekStartsOn", () => {
        const sunday = date.subtract({ days: 1 });
        const expected = [false, true];
        const result = [
            isSameWeek(sunday, date),
            isSameWeek(sunday, date, { weekStartsOn: 7 }),
        ];
        expect(result).toEqual(expected);
        expect(isSameWeek(date, date.withCalendar("hebrew"))).toBe(false);
        const first = Temporal.PlainDate.from("-271821-04-19");
        expect(isSameWeek(first, first)).toBe(true);
        expect(() => isSameWeek(date, zoned as never)).toThrow(TypeError);
    });

    test("isSameQuarter compares year and quarter", () => {
        const expected = [true, false, false];
        const result = [
            isSameQuarter(date, date.with({ month: 4 })),
            isSameQuarter(date, date.with({ month: 7 })),
            isSameQuarter(
                date.toPlainYearMonth(),
                date.toPlainYearMonth().add({ years: 1 })
            ),
        ];
        expect(result).toEqual(expected);
        const leap =
            Temporal.PlainDate.from("2024-03-01").withCalendar("hebrew");
        expect(() => isSameQuarter(leap, leap)).toThrow(RangeError);
    });

    test("next and previous weekday are strict and keep the class", () => {
        const expected = ["2026-06-22", "2026-06-08"];
        const result = [nextWeekday(date, 1), previousWeekday(date, 1)].map(
            String
        );
        expect(result).toEqual(expected);
        expect(nextWeekday(zoned, 2).toString()).toBe(
            zoned.add({ days: 1 }).toString()
        );
        expect(() => nextWeekday(date, 8 as never)).toThrow(RangeError);
        expect(() => previousWeekday(date, "1" as never)).toThrow(TypeError);
    });
});

describe("previousWeekday across a skipped civil date", () => {
    test("stays strictly before the value", () => {
        // Samoa skipped Friday 2011-12-30.
        const value = Temporal.ZonedDateTime.from(
            "2011-12-31T12:00[Pacific/Apia]"
        );
        const expected = "2011-12-23T12:00:00-10:00[Pacific/Apia]";
        const result = previousWeekday(value, 5).toString();
        expect(result).toBe(expected);
    });
});

describe("business fixes", () => {
    test("calendars work without the ES2025 Set methods", () => {
        const names = [
            "union",
            "intersection",
            "difference",
            "symmetricDifference",
            "isSubsetOf",
            "isSupersetOf",
            "isDisjointFrom",
        ] as const;
        const saved = names.map(
            (name) =>
                [
                    name,
                    Object.getOwnPropertyDescriptor(Set.prototype, name)!,
                ] as const
        );
        try {
            for (const name of names) {
                Reflect.deleteProperty(Set.prototype, name);
            }
            const expected = true;
            const result = isBusinessDay(date, createBusinessCalendar());
            expect(result).toBe(expected);
        } finally {
            for (const [name, descriptor] of saved) {
                Object.defineProperty(Set.prototype, name, descriptor);
            }
        }
        expect(
            createBusinessCalendar().weekendDays.union(new Set([1])).size
        ).toBe(3);
    });

    test("duration errors do not name the wrong function", () => {
        expect(() => subtractBusinessHours(zoned, { hours: -1 })).toThrow(
            "Expected duration to be non-negative."
        );
    });
});
