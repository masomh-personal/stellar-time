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
    });

    test("fromUnixMilliseconds and toUnixMilliseconds round-trip accurately", () => {
        const ms = 1781526896789;
        const instant = fromUnixMilliseconds(ms);
        expect(toUnixMilliseconds(instant)).toBe(ms);

        const zdt = instant.toZonedDateTimeISO("Europe/London");
        expect(toUnixMilliseconds(zdt)).toBe(ms);
    });
});
