import { describe, expect, test } from "bun:test";
import {
    eachDayOfInterval,
    eachDayOfMonth,
    isLeapYear,
    isWeekend,
    monthGrid,
    quarterOfYear,
    startOfWeek,
} from "../src/calendar.js";
import {
    clamp,
    compareTemporal,
    isBetween,
    isSameDay,
    isSameMonth,
    isSameYear,
    max,
    min,
    sortAsc,
} from "../src/compare.js";
import { format } from "../src/format.js";
import {
    fromDate,
    fromUnixMilliseconds,
    fromUnixSeconds,
    toDate,
    toUnixMilliseconds,
    toUnixSeconds,
} from "../src/interop.js";
import {
    parseInstant,
    parsePlainDate,
    parsePlainDateTime,
    parsePlainTime,
    parseZonedDateTime,
} from "../src/parse.js";
import { formatDuration, formatRelative } from "../src/relative.js";
import {
    compareTimeZones,
    formatTimeZoneName,
    getTimeZoneOffset,
    inTimeZone,
    isDST,
    nextDSTTransition,
    previousDSTTransition,
} from "../src/timezone.js";

describe("error boundaries", () => {
    test("interop rejects invalid Date, NaN, Infinity, and non-integers", () => {
        expect(() => fromDate("2026-01-01" as unknown as Date)).toThrow(
            TypeError
        );
        expect(() => fromDate(new Date(Number.NaN))).toThrow(RangeError);
        expect(() =>
            toDate("not-an-instant" as unknown as Temporal.Instant)
        ).toThrow(TypeError);
        expect(() => fromUnixSeconds("100" as unknown as number)).toThrow(
            TypeError
        );
        expect(() => fromUnixSeconds(Number.NaN)).toThrow(RangeError);
        expect(() => fromUnixSeconds(Number.POSITIVE_INFINITY)).toThrow(
            RangeError
        );
        expect(() => fromUnixMilliseconds(123.45)).toThrow(RangeError);
        expect(() => fromUnixMilliseconds(Number.NaN)).toThrow(RangeError);
        expect(() =>
            toUnixSeconds(null as unknown as Temporal.Instant)
        ).toThrow(TypeError);
        expect(() =>
            toUnixMilliseconds(undefined as unknown as Temporal.Instant)
        ).toThrow(TypeError);
    });

    test("compare rejects mixed types, non-Temporal values, empty iterables, and inverted ranges", () => {
        const d = Temporal.PlainDate.from("2026-06-15");
        const t = Temporal.PlainTime.from("12:00");
        const i = Temporal.Instant.from("2026-06-15T12:00:00Z");
        const z = Temporal.ZonedDateTime.from("2026-06-15T12:00[UTC]");
        const dt = Temporal.PlainDateTime.from("2026-06-15T12:00");
        const ym = Temporal.PlainYearMonth.from("2026-06");
        const dur = Temporal.Duration.from({ hours: 1 });

        expect(() =>
            compareTemporal(d, t as unknown as Temporal.PlainDate)
        ).toThrow(TypeError);
        expect(() =>
            compareTemporal(i, z as unknown as Temporal.Instant)
        ).toThrow(TypeError);
        expect(() =>
            compareTemporal(z, i as unknown as Temporal.ZonedDateTime)
        ).toThrow(TypeError);
        expect(() =>
            compareTemporal(dt, d as unknown as Temporal.PlainDateTime)
        ).toThrow(TypeError);
        expect(() =>
            compareTemporal(t, d as unknown as Temporal.PlainTime)
        ).toThrow(TypeError);
        expect(() =>
            compareTemporal(ym, d as unknown as Temporal.PlainYearMonth)
        ).toThrow(TypeError);
        expect(() =>
            compareTemporal(dur, i as unknown as Temporal.Duration)
        ).toThrow(TypeError);
        expect(() =>
            compareTemporal(
                1 as unknown as Temporal.PlainDate,
                2 as unknown as Temporal.PlainDate
            )
        ).toThrow(TypeError);

        expect(() => isSameDay(d, dt as unknown as Temporal.PlainDate)).toThrow(
            TypeError
        );
        expect(() =>
            isSameDay(
                i as unknown as Temporal.PlainDate,
                i as unknown as Temporal.PlainDate
            )
        ).toThrow(TypeError);
        expect(() =>
            isSameMonth(d, ym as unknown as Temporal.PlainDate)
        ).toThrow(TypeError);
        expect(() =>
            isSameMonth(
                t as unknown as Temporal.PlainDate,
                t as unknown as Temporal.PlainDate
            )
        ).toThrow(TypeError);
        expect(() =>
            isSameYear(d, ym as unknown as Temporal.PlainDate)
        ).toThrow(TypeError);
        expect(() =>
            isSameYear(
                t as unknown as Temporal.PlainDate,
                t as unknown as Temporal.PlainDate
            )
        ).toThrow(TypeError);

        const d1 = Temporal.PlainDate.from("2026-06-01");
        const d2 = Temporal.PlainDate.from("2026-06-30");
        expect(() => isBetween(d, d2, d1)).toThrow(RangeError);
        expect(() => isBetween(d, d1, d2, "<>" as unknown as "[]")).toThrow(
            RangeError
        );
        expect(() => clamp(d, d2, d1)).toThrow(RangeError);
        expect(() => min([])).toThrow(RangeError);
        expect(() => max([])).toThrow(RangeError);
        expect(() =>
            min(null as unknown as Iterable<Temporal.PlainDate>)
        ).toThrow(TypeError);
        expect(() =>
            sortAsc(42 as unknown as Iterable<Temporal.PlainDate>)
        ).toThrow(TypeError);
    });

    test("calendar rejects invalid types, weekStartsOn out of 1..7, and inverted intervals", () => {
        const d1 = Temporal.PlainDate.from("2026-06-01");
        const d2 = Temporal.PlainDate.from("2026-06-15");

        expect(() =>
            startOfWeek("2026-06-01" as unknown as Temporal.PlainDate)
        ).toThrow(TypeError);
        expect(() =>
            startOfWeek(d1, { weekStartsOn: 0 as unknown as 1 })
        ).toThrow(RangeError);
        expect(() =>
            startOfWeek(d1, { weekStartsOn: 8 as unknown as 1 })
        ).toThrow(RangeError);
        expect(() =>
            startOfWeek(d1, { weekStartsOn: "1" as unknown as 1 })
        ).toThrow(TypeError);
        expect(() =>
            isWeekend(d1, { weekendDays: "sat" as unknown as [6, 7] })
        ).toThrow(TypeError);
        expect(() =>
            isWeekend(d1, { weekendDays: [9 as unknown as 6] })
        ).toThrow(RangeError);
        expect(() =>
            quarterOfYear(
                Temporal.Instant.from(
                    "2026-06-01T00:00:00Z"
                ) as unknown as Temporal.PlainDate
            )
        ).toThrow(TypeError);
        expect(() => isLeapYear(2026.5)).toThrow(RangeError);
        expect(() => isLeapYear("2026" as unknown as number)).toThrow(
            TypeError
        );
        expect(() => eachDayOfInterval(d2, d1)).toThrow(RangeError);
        expect(() =>
            eachDayOfMonth(d1 as unknown as Temporal.PlainYearMonth)
        ).toThrow(TypeError);
        expect(() =>
            monthGrid(d1 as unknown as Temporal.PlainYearMonth)
        ).toThrow(TypeError);
    });

    test("timezone rejects invalid IANA zones, wrong types, and invalid styles", () => {
        const instant = Temporal.Instant.from("2026-06-15T12:00:00Z");
        const zdt = instant.toZonedDateTimeISO("UTC");

        expect(() => inTimeZone(instant, "Invalid/Zone")).toThrow(RangeError);
        expect(() =>
            inTimeZone("2026-06-15" as unknown as Temporal.Instant, "UTC")
        ).toThrow(TypeError);
        expect(() => getTimeZoneOffset("Invalid/Zone", instant)).toThrow(
            RangeError
        );
        expect(() =>
            getTimeZoneOffset("UTC", zdt as unknown as Temporal.Instant)
        ).toThrow(TypeError);
        expect(() =>
            isDST(instant as unknown as Temporal.ZonedDateTime)
        ).toThrow(TypeError);
        expect(() =>
            nextDSTTransition(instant as unknown as Temporal.ZonedDateTime)
        ).toThrow(TypeError);
        expect(() =>
            previousDSTTransition(instant as unknown as Temporal.ZonedDateTime)
        ).toThrow(TypeError);
        expect(() =>
            formatTimeZoneName(zdt, {
                style: "invalid" as unknown as "short",
            })
        ).toThrow(RangeError);
        expect(() =>
            formatTimeZoneName(zdt, { locale: 123 as unknown as string })
        ).toThrow(TypeError);
        expect(() => compareTimeZones("UTC", "Not/AZone", instant)).toThrow(
            RangeError
        );
    });

    test("format rejects missing Instant timeZone, unclosed brackets, and incompatible tokens", () => {
        const instant = Temporal.Instant.from("2026-06-15T12:00:00Z");
        const date = Temporal.PlainDate.from("2026-06-15");
        const time = Temporal.PlainTime.from("12:00:00");

        expect(() => format(instant, "YYYY-MM-DD")).toThrow(RangeError);
        expect(() =>
            format(instant, "YYYY-MM-DD", { timeZone: "Invalid/Zone" })
        ).toThrow(RangeError);
        expect(() => format(date, "YYYY-[unclosed")).toThrow(RangeError);
        expect(() => format(date, "HH:mm")).toThrow(RangeError);
        expect(() => format(date, "Z")).toThrow(RangeError);
        expect(() => format(time, "YYYY")).toThrow(RangeError);
        expect(() => format(time, "zzz")).toThrow(RangeError);
        expect(() =>
            format("2026-06-15" as unknown as Temporal.PlainDate, "YYYY")
        ).toThrow(TypeError);
        expect(() =>
            format(date, "YYYY", { locale: 42 as unknown as string })
        ).toThrow(TypeError);
    });

    test("parse rejects invalid calendar dates (Feb 30), pattern mismatches, and ambiguous time patterns", () => {
        expect(() => parsePlainDate("2026-02-30", "YYYY-MM-DD")).toThrow(
            RangeError
        );
        expect(() => parsePlainDate("2026-02-29", "YYYY-MM-DD")).toThrow(
            RangeError
        );
        expect(() => parsePlainDate("2026-13-01", "YYYY-MM-DD")).toThrow(
            RangeError
        );
        expect(() => parsePlainDate("not-a-date", "YYYY-MM-DD")).toThrow(
            RangeError
        );
        expect(() => parsePlainDate("2026-06", "YYYY-MM")).toThrow(RangeError);
        expect(() => parsePlainDate("2026-06-15", "YYYY-MM-DD HH")).toThrow(
            RangeError
        );
        expect(() =>
            parsePlainDate("2026-2025-06-15", "YYYY-YYYY-MM-DD")
        ).toThrow(RangeError);
        expect(() => parsePlainDate("2026-06-15", "YYYY-[bad")).toThrow(
            RangeError
        );
        expect(() =>
            parsePlainDate("2026-06-15", "YYYY-MM-DD", {
                twoDigitYearBase: 2000.5,
            })
        ).toThrow(RangeError);

        expect(() => parsePlainTime("25:00", "HH:mm")).toThrow(RangeError);
        expect(() => parsePlainTime("02:30", "hh:mm")).toThrow(RangeError);
        expect(() => parsePlainTime("13:00 PM", "hh:mm A")).toThrow(RangeError);
        expect(() => parsePlainTime("14 02 PM", "HH hh A")).toThrow(RangeError);
        expect(() => parsePlainTime("14:00 AM", "HH:mm A")).toThrow(RangeError);
        expect(() => parsePlainTime("30", "mm")).toThrow(RangeError);

        expect(() =>
            parsePlainDateTime("2026-02-30 12:00", "YYYY-MM-DD HH:mm")
        ).toThrow(RangeError);
        expect(() => parsePlainDateTime("2026-06", "YYYY-MM")).toThrow(
            RangeError
        );

        expect(() =>
            parseZonedDateTime("2026-06-15T12:00:00-05:00[America/New_York]")
        ).toThrow(RangeError);
        expect(() =>
            parseZonedDateTime("2026-06-15T12:00:00-04:00[America/New_York]", {
                offset: "bad" as unknown as "reject",
            })
        ).toThrow(RangeError);
        expect(() =>
            parseZonedDateTime("2026-06-15T12:00:00-04:00[America/New_York]", {
                disambiguation: "bad" as unknown as "compatible",
            })
        ).toThrow(RangeError);
        expect(() => parseInstant("2026-06-15")).toThrow(RangeError);
        expect(() => parseInstant(123 as unknown as string)).toThrow(TypeError);
    });

    test("relative rejects mismatched now types and invalid options", () => {
        const instant = Temporal.Instant.from("2026-06-15T12:00:00Z");
        const date = Temporal.PlainDate.from("2026-06-15");
        const dt = Temporal.PlainDateTime.from("2026-06-15T12:00:00");
        const dur = Temporal.Duration.from({ hours: 1 });

        expect(() => formatRelative(instant, { now: date })).toThrow(TypeError);
        expect(() => formatRelative(date, { now: instant })).toThrow(TypeError);
        expect(() => formatRelative(dt, { now: date })).toThrow(TypeError);
        expect(() =>
            formatRelative("2026-06-15" as unknown as Temporal.Instant)
        ).toThrow(TypeError);
        expect(() =>
            formatRelative(instant, {
                now: instant,
                style: "huge" as unknown as "long",
            })
        ).toThrow(RangeError);
        expect(() =>
            formatRelative(instant, {
                now: instant,
                numeric: "sometimes" as unknown as "auto",
            })
        ).toThrow(RangeError);
        expect(() =>
            formatRelative(instant, {
                now: instant,
                unit: "century" as unknown as "year",
            })
        ).toThrow(RangeError);
        expect(() =>
            formatRelative(instant, {
                now: instant,
                locale: 123 as unknown as string,
            })
        ).toThrow(TypeError);

        expect(() =>
            formatDuration("PT1H" as unknown as Temporal.Duration)
        ).toThrow(TypeError);
        expect(() =>
            formatDuration(dur, { style: "compact" as unknown as "short" })
        ).toThrow(RangeError);
        expect(() =>
            formatDuration(dur, { locale: 123 as unknown as string })
        ).toThrow(TypeError);

        // Non-object options & non-string enum options throw TypeError consistently
        expect(() =>
            formatRelative(instant, "bad" as unknown as { locale: string })
        ).toThrow(TypeError);
        expect(() =>
            formatDuration(dur, [] as unknown as { style: "long" })
        ).toThrow(TypeError);
        expect(() =>
            formatDuration(dur, { style: 123 as unknown as "long" })
        ).toThrow(TypeError);
        expect(() =>
            format(date, "YYYY-MM-DD", { locale: "not_a_valid_locale_tag!!" })
        ).toThrow(RangeError);
        expect(() =>
            monthGrid(Temporal.PlainYearMonth.from("2026-06"), {
                fixedWeeks: "yes" as unknown as boolean,
            })
        ).toThrow(TypeError);
        expect(() =>
            isBetween(date, date, date, 123 as unknown as "[]")
        ).toThrow(TypeError);
    });
});
