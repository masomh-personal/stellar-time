import { expect, test } from "bun:test";
import {
    parseIsoDate,
    parseRfc3339Instant,
    parseRfc9557ZonedDateTime,
} from "../src/parse.js";

test("strict ISO date requires an entire real four-digit calendar date", () => {
    for (const input of ["0000-02-29", "2000-02-29", "9999-12-31"]) {
        expect(parseIsoDate(input).toString()).toBe(input);
    }
    for (const input of [
        "1900-02-29",
        "2026-04-31",
        "20260101",
        "+002026-01-01",
        "2026-1-01",
        "2026-01-01T00:00",
        "2026-01-01[u-ca=iso8601]",
        "2026-01-01\n",
    ]) {
        expect(() => parseIsoDate(input), input).toThrow(RangeError);
    }
});

test("strict profiles reject non-string input without coercion", () => {
    for (const parse of [
        parseIsoDate,
        parseRfc3339Instant,
        parseRfc9557ZonedDateTime,
    ]) {
        expect(() => parse(null as never)).toThrow(TypeError);
    }
});

test("strict instants preserve fractional digits and signed offsets across the epoch", () => {
    expect(
        parseRfc3339Instant("1969-12-31T23:59:59.999999999Z").epochNanoseconds
    ).toBe(-1n);
    expect(
        parseRfc3339Instant("1969-12-31T20:30:00-03:30").epochNanoseconds
    ).toBe(0n);
    for (let width = 1; width <= 9; width++) {
        const fraction = "123456789".slice(0, width);
        expect(
            parseRfc3339Instant(`1970-01-01T05:45:00.${fraction}+05:45`)
                .epochNanoseconds
        ).toBe(BigInt(fraction.padEnd(9, "0")));
    }
});

test("both RFC profiles reject malformed, ambiguous and out-of-domain timestamps", () => {
    for (const input of [
        "2026-02-29T00:00:00Z",
        "+002026-01-01T00:00:00Z",
        "20260101T00:00:00Z",
        "2026-01-01t00:00:00Z",
        "2026-01-01 00:00:00Z",
        "2026-01-01T00:00Z",
        "2026-01-01T000000Z",
        "2026-01-01T24:00:00Z",
        "2016-12-31T23:59:60Z",
        "2026-01-01T00:00:00.Z",
        "2026-01-01T00:00:00,1Z",
        "2026-01-01T00:00:00.1234567890Z",
        "2026-01-01T00:00:00",
        "2026-01-01T00:00:00z",
        "2026-01-01T00:00:00-00:00",
        "2026-01-01T00:00:00+00",
        "2026-01-01T00:00:00+0000",
        "2026-01-01T00:00:00+00:00:00",
        "2026-01-01T00:00:00+24:00",
        "2026-01-01T00:00:00Z[UTC]",
        "2026-01-01T00:00:00Z\n",
    ]) {
        expect(() => parseRfc3339Instant(input), input).toThrow(RangeError);
        expect(() => parseRfc9557ZonedDateTime(`${input}[UTC]`), input).toThrow(
            RangeError
        );
    }
});

test("named zones require an exact offset, including Z and historical seconds", () => {
    expect(
        parseRfc9557ZonedDateTime("2026-01-01T00:00:00Z[Europe/London]").offset
    ).toBe("+00:00");
    expect(
        parseRfc9557ZonedDateTime("1970-01-01T00:00:00.000000001+00:00[UTC]")
            .epochNanoseconds
    ).toBe(1n);
    const first = parseRfc9557ZonedDateTime(
        "2026-11-01T01:30:00-04:00[America/New_York]"
    );
    const second = parseRfc9557ZonedDateTime(
        "2026-11-01T01:30:00-05:00[America/New_York]"
    );
    expect(first.timeZoneId).toBe("America/New_York");
    expect(second.epochNanoseconds - first.epochNanoseconds).toBe(
        3600_000_000_000n
    );
    for (const input of [
        "2026-01-01T00:00:00Z",
        "2026-01-01T00:00:00Z[+00:00]",
        "2026-01-01T00:00:00Z[+00]",
        "2026-01-01T00:00:00Z[UTC][u-ca=iso8601]",
        "2026-01-01T00:00:00Z[UTC]\n",
        "2026-01-01T00:00:00Z[Unknown/Zone]",
        "2026-07-01T00:00:00Z[Europe/London]",
        "2026-03-08T02:30:00-05:00[America/New_York]",
        "1900-01-01T00:00:00+00:09[Europe/Paris]",
    ]) {
        expect(() => parseRfc9557ZonedDateTime(input), input).toThrow(
            RangeError
        );
    }
});
