import { expect, test } from "bun:test";
import { format } from "../src/format.js";
import {
    parsePlainDate,
    parsePlainDateTime,
    parsePlainTime,
} from "../src/parse.js";

test("fraction tokens truncate, zero-fill and round trip at their declared widths", () => {
    for (const fraction of [
        "000000000",
        "000001009",
        "010020030",
        "123456789",
        "999999999",
    ]) {
        const dt = Temporal.PlainDateTime.from(
            `2024-02-29T23:59:59.${fraction}`
        );
        for (const width of [3, 6, 9]) {
            const token = "S".repeat(width);
            const digits = fraction.slice(0, width);
            const time = `23:59:59.${digits}`;
            const pattern = `HH:mm:ss.${token}`;
            expect(format(dt.toPlainTime(), pattern)).toBe(time);
            expect(
                format(dt.toZonedDateTime("UTC").toInstant(), token, {
                    timeZone: "UTC",
                })
            ).toBe(digits);
            expect(
                parsePlainTime(time, pattern).toString({
                    fractionalSecondDigits: 9,
                })
            ).toBe(time.padEnd(18, "0"));
            expect(
                parsePlainDateTime(
                    `2024-02-29T${time}`,
                    `YYYY-MM-DD[T]${pattern}`
                ).toString({ fractionalSecondDigits: 9 })
            ).toBe(`2024-02-29T${time.padEnd(18, "0")}`);
        }
    }
});

test("fraction tokens use longest match and agree on overlapping precision", () => {
    const time = Temporal.PlainTime.from("01:00:00.123456789");
    const pattern = "H.SSSSSSSSSSSS SSSSSS [SSSSSS]";
    const input = "1.123456789123 123456 SSSSSS";
    expect(format(time, pattern)).toBe(input);
    expect(parsePlainTime(input, pattern).equals(time)).toBe(true);
    expect(() =>
        parsePlainTime("1.123456 123457789", "H.SSSSSS SSSSSSSSS")
    ).toThrow(RangeError);
    expect(() =>
        parsePlainTime("1.123456789 123456788", "H.SSSSSSSSS SSSSSSSSS")
    ).toThrow(RangeError);
});

test("extended fractions require exact digits and time-bearing values", () => {
    for (const width of [6, 9]) {
        const token = "S".repeat(width);
        for (const n of [width - 1, width + 1]) {
            expect(() =>
                parsePlainTime(`01.${"0".repeat(n)}`, `HH.${token}`)
            ).toThrow(RangeError);
        }
        expect(() => format(new Temporal.PlainDate(2026, 1, 1), token)).toThrow(
            RangeError
        );
        expect(() =>
            parsePlainDate(`20260101${"0".repeat(width)}`, `YYYYMMDD${token}`)
        ).toThrow(RangeError);
    }
});
