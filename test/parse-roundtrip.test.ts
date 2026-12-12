import { expect, test } from "bun:test";
import { format } from "../src/format.js";
import {
    parsePlainDate,
    parsePlainDateTime,
    parsePlainTime,
    parseZonedDateTime,
} from "../src/parse.js";

test("all dates of a leap and common year round trip through unambiguous layouts", () => {
    for (const year of [2024, 2026]) {
        for (let day = 1; day <= (year === 2024 ? 366 : 365); day++) {
            const iso = new Date(Date.UTC(year, 0, day))
                .toISOString()
                .slice(0, 10);
            const date = Temporal.PlainDate.from(iso);
            const compact = format(date, "YYYYMD");
            expect(() => parsePlainDate(compact, "YYYYMD"), iso).toThrow(
                RangeError
            );
            for (const pattern of [
                "YYYYMMDD",
                "YYYYMDD",
                "DMMYYYY",
                "M/D/YY",
                "YYYY-M[/]D",
            ]) {
                const input = format(date, pattern);
                expect(
                    parsePlainDate(input, pattern).toString(),
                    `${pattern}: ${input}`
                ).toBe(iso);
            }
        }
    }
});

test("every minute round trips with fixed, mixed, separated and meridiem fields", () => {
    for (let minute = 0; minute < 1440; minute++) {
        const iso = new Date(minute * 60000).toISOString().slice(11, 19);
        const time = Temporal.PlainTime.from(iso);
        const compact = format(time, "Hm");
        expect(() => parsePlainTime(compact, "Hm"), iso).toThrow(RangeError);
        for (const pattern of ["HHmm", "Hmm", "HHm", "H:m", "hAm", "hmma"]) {
            const input = format(time, pattern);
            expect(
                parsePlainTime(input, pattern).toString(),
                `${pattern}: ${input}`
            ).toBe(iso);
        }
    }
});

test("rejects ambiguous layouts even when one particular input has a unique split", () => {
    for (const parse of [
        () => parsePlainDate("2026111", "YYYYMD"),
        () => parsePlainDate("20261231", "YYYYMD"),
        () => parsePlainTime("111", "Hm"),
        () => parsePlainTime("111", "H[]m"),
        () => parsePlainTime("11111", "Hmms"),
        () => parsePlainTime("1111", "H[1]m"),
        () => parsePlainTime("1111", "H1m"),
        () => parsePlainTime("111 PM", "hm A"),
        () => parsePlainDateTime("2026-01-111", "YYYY-MM-DH"),
    ]) {
        expect(parse).toThrow(/ambiguous.*separator/i);
    }
});

test("parse option defaults exclude null", () => {
    const dateOptions = { twoDigitYearBase: null as never };
    expect(() => parsePlainDate("260101", "YYMMDD", dateOptions)).toThrow(
        TypeError
    );
    expect(() =>
        parsePlainDateTime("26010100", "YYMMDDHH", dateOptions)
    ).toThrow(TypeError);
    for (const key of ["offset", "disambiguation"]) {
        expect(() =>
            parseZonedDateTime("2026-01-01T00:00[UTC]", { [key]: null })
        ).toThrow(TypeError);
    }
});
