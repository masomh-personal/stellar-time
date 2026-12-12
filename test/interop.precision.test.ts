import { expect, test } from "bun:test";
import {
    fromDate,
    fromUnixMilliseconds,
    fromUnixSeconds,
    toDate,
    toUnixMilliseconds,
    toUnixSeconds,
} from "../src/interop.js";

for (const seed of [17, 20261212]) {
    test(`decimal picoseconds round to nearest ns, ties outward (seed ${seed})`, () => {
        let state = seed;
        for (let i = 0; i < 64; i++) {
            state = (state * 48271) % 2147483647;
            for (const offset of [499, 500, 501]) {
                for (const sign of [-1, 1]) {
                    const seconds = (sign * (state * 1000 + offset)) / 1e12;
                    const expected = BigInt(
                        sign * (state + Number(offset >= 500))
                    );
                    expect(
                        fromUnixSeconds(seconds).epochNanoseconds,
                        String(seconds)
                    ).toBe(expected);
                }
            }
        }
    });
}

test("seconds retain representable fractions while Date and milliseconds floor", () => {
    for (const [ns, seconds, ms] of [
        [1n, 1e-9, 0],
        [-1n, -1e-9, -1],
        [-1000001n, -0.001000001, -2],
        [1700000000123456789n, 1700000000.1234567, 1700000000123],
    ] as const) {
        const instant = Temporal.Instant.fromEpochNanoseconds(ns);
        for (const value of [
            instant,
            instant.toZonedDateTimeISO("Asia/Kathmandu"),
        ]) {
            expect(toDate(value).getTime()).toBe(ms);
            expect(toUnixMilliseconds(value)).toBe(ms);
            expect(toUnixSeconds(value)).toBe(seconds);
        }
    }
});

test("extrema round-trip in milliseconds but adjacent ns collapse in number seconds", () => {
    for (const sign of [-1, 1]) {
        const ms = sign * 8640000000000000;
        const ns = BigInt(ms) * 1000000n;
        expect(fromUnixMilliseconds(ms).epochNanoseconds).toBe(ns);
        expect(fromDate(new Date(ms)).epochNanoseconds).toBe(ns);
        expect(fromUnixSeconds(ms / 1000).epochNanoseconds).toBe(ns);
        expect(
            toUnixSeconds(
                Temporal.Instant.fromEpochNanoseconds(ns - BigInt(sign))
            )
        ).toBe(ms / 1000);
        expect(() => fromUnixSeconds(ms / 1000 + sign)).toThrow(RangeError);
        expect(() => fromUnixMilliseconds(ms + sign)).toThrow(RangeError);
        expect(() => fromUnixMilliseconds(sign * 0.5)).toThrow(RangeError);
    }
});

test("invalid Date cannot mask its timestamp with an overridden getter", () => {
    const invalid = new Date(NaN);
    invalid.getTime = () => 0;
    expect(() => fromDate(invalid)).toThrow(RangeError);
});

test("scientific notation and subnormal seconds obey the same tie rule", () => {
    for (const sign of [-1, 1]) {
        expect(fromUnixSeconds(sign * 5e-10).epochNanoseconds).toBe(
            BigInt(sign)
        );
        expect(fromUnixSeconds(sign * Number.MIN_VALUE).epochNanoseconds).toBe(
            0n
        );
        expect(() => fromUnixSeconds(sign * Infinity)).toThrow(RangeError);
    }
});
