import { describe, expect, test } from "bun:test";
import {
    fromDate,
    fromUnixMilliseconds,
    fromUnixSeconds,
    toDate,
    toUnixMilliseconds,
    toUnixSeconds,
} from "../src/interop.js";

describe("interop", () => {
    test("fromDate and toDate round-trip accurately", () => {
        const date = new Date("2026-06-15T12:34:56.789Z");
        const instant = fromDate(date);
        expect(instant.toString()).toBe("2026-06-15T12:34:56.789Z");

        const back = toDate(instant);
        expect(back).toBeInstanceOf(Date);
        expect(back.getTime()).toBe(date.getTime());

        const zdt = instant.toZonedDateTimeISO("America/New_York");
        expect(toDate(zdt).getTime()).toBe(date.getTime());
    });

    test("fromUnixSeconds and toUnixSeconds handle integer, negative, and fractional seconds", () => {
        const epoch = fromUnixSeconds(0);
        expect(epoch.toString()).toBe("1970-01-01T00:00:00Z");
        expect(toUnixSeconds(epoch)).toBe(0);

        const modern = fromUnixSeconds(1700000000);
        expect(modern.toString()).toBe("2023-11-14T22:13:20Z");
        expect(toUnixSeconds(modern)).toBe(1700000000);

        const negative = fromUnixSeconds(-86400);
        expect(negative.toString()).toBe("1969-12-31T00:00:00Z");
        expect(toUnixSeconds(negative)).toBe(-86400);

        const fractional = fromUnixSeconds(1700000000.25);
        expect(fractional.toString()).toBe("2023-11-14T22:13:20.25Z");
        expect(toUnixSeconds(fractional)).toBe(1700000000.25);

        const zdt = modern.toZonedDateTimeISO("UTC");
        expect(toUnixSeconds(zdt)).toBe(1700000000);

        // Exact decimal conversion for non-dyadic fractions & scientific notation
        const exactPos = fromUnixSeconds(1700000000.123);
        expect(exactPos.toString()).toBe("2023-11-14T22:13:20.123Z");
        expect(toUnixSeconds(exactPos)).toBe(1700000000.123);

        const exact999 = fromUnixSeconds(1700000000.999);
        expect(exact999.toString()).toBe("2023-11-14T22:13:20.999Z");
        expect(toUnixSeconds(exact999)).toBe(1700000000.999);

        const exactNeg = fromUnixSeconds(-1700000000.123);
        expect(exactNeg.toString()).toBe("1916-02-18T01:46:39.877Z");
        expect(toUnixSeconds(exactNeg)).toBe(-1700000000.123);

        expect(fromUnixSeconds(-0.001).epochNanoseconds).toBe(-1_000_000n);
        expect(fromUnixSeconds(-0.5).epochNanoseconds).toBe(-500_000_000n);
        expect(fromUnixSeconds(1e-6).epochNanoseconds).toBe(1000n);
        expect(fromUnixSeconds(0.123456789).epochNanoseconds).toBe(123456789n);
        expect(fromUnixSeconds(0.1234567896).epochNanoseconds).toBe(123456790n);
        expect(fromUnixSeconds(1e-12).epochNanoseconds).toBe(0n);
    });

    test("fromUnixMilliseconds and toUnixMilliseconds round-trip accurately", () => {
        const ms = 1781526896789;
        const instant = fromUnixMilliseconds(ms);
        expect(toUnixMilliseconds(instant)).toBe(ms);

        const zdt = instant.toZonedDateTimeISO("Europe/London");
        expect(toUnixMilliseconds(zdt)).toBe(ms);
    });
});
