import { describe, expect, test } from "bun:test";
import {
    classifyWallTime,
    compareTimeZones,
    formatTimeZoneName,
    getTimeZoneOffset,
    inTimeZone,
    isDST,
    isValidTimeZone,
    nextDSTTransition,
    previousDSTTransition,
} from "../src/timezone.js";

describe("timezone", () => {
    test("isValidTimeZone validates IANA identifiers", () => {
        expect(isValidTimeZone("UTC")).toBe(true);
        expect(isValidTimeZone("America/New_York")).toBe(true);
        expect(isValidTimeZone("Australia/Lord_Howe")).toBe(true);
        expect(isValidTimeZone("Pacific/Apia")).toBe(true);
        expect(isValidTimeZone("Mars/Phobos")).toBe(false);
        expect(isValidTimeZone("")).toBe(false);
        expect(isValidTimeZone(123 as unknown as string)).toBe(false);
    });

    test("inTimeZone converts Instant and ZonedDateTime", () => {
        const instant = Temporal.Instant.from("2026-06-15T16:00:00Z");
        const ny = inTimeZone(instant, "America/New_York");
        expect(ny.toString()).toBe(
            "2026-06-15T12:00:00-04:00[America/New_York]"
        );

        const tokyo = inTimeZone(ny, "Asia/Tokyo");
        expect(tokyo.toString()).toBe("2026-06-16T01:00:00+09:00[Asia/Tokyo]");
    });

    test("getTimeZoneOffset returns exact offset at instant", () => {
        const winter = Temporal.Instant.from("2026-01-15T12:00:00Z");
        const summer = Temporal.Instant.from("2026-07-15T12:00:00Z");

        expect(getTimeZoneOffset("America/New_York", winter)).toBe("-05:00");
        expect(getTimeZoneOffset("America/New_York", summer)).toBe("-04:00");
        expect(getTimeZoneOffset("Asia/Kolkata", winter)).toBe("+05:30");
        expect(getTimeZoneOffset("UTC", winter)).toBe("+00:00");
    });

    test("isDST recognizes historical schedules with one missing neighbor", () => {
        const at = (s: string) => isDST(Temporal.ZonedDateTime.from(s));
        // São Paulo abolished DST after February 2019: no next transition.
        expect(at("2019-01-10T12:00[America/Sao_Paulo]")).toBe(true);
        expect(at("2019-06-01T12:00[America/Sao_Paulo]")).toBe(false);
        // Buenos Aires resumed DST in December 2007 after 14 years without it.
        expect(at("2007-06-01T12:00[America/Argentina/Buenos_Aires]")).toBe(
            false
        );
        expect(at("2007-12-31T12:00[America/Argentina/Buenos_Aires]")).toBe(
            true
        );
    });

    test("isDST accepts the maximum instant", () => {
        const max = 8_640_000_000_000_000_000_000n;
        expect(isDST(new Temporal.ZonedDateTime(max, "America/New_York"))).toBe(
            true
        );
        expect(isDST(new Temporal.ZonedDateTime(max, "Australia/Sydney"))).toBe(
            false
        );
    });

    test("instant and option defaults apply when omitted", () => {
        // Zones whose offsets have been constant since 1945 keep this deterministic.
        expect(getTimeZoneOffset("UTC")).toBe("+00:00");
        expect(compareTimeZones("Asia/Kolkata", "UTC")).toBe(19_800);
        expect(
            formatTimeZoneName(
                Temporal.ZonedDateTime.from(
                    "2026-07-15T12:00[America/New_York]"
                )
            )
        ).toBe("EDT");
    });

    test("isDST is false for UTC and fixed-offset zones", () => {
        for (const zone of ["UTC", "+05:30", "-10:00", "Etc/GMT+5"]) {
            const zdt = Temporal.ZonedDateTime.from(
                "2026-07-15T12:00:00+00:00[UTC]"
            ).withTimeZone(zone);
            expect(isDST(zdt)).toBe(false);
        }
    });

    test("isDST detects DST across northern, southern, 30-min, and non-DST zones", () => {
        expect(
            isDST(
                Temporal.ZonedDateTime.from(
                    "2026-01-15T12:00[America/New_York]"
                )
            )
        ).toBe(false);
        expect(
            isDST(
                Temporal.ZonedDateTime.from(
                    "2026-07-15T12:00[America/New_York]"
                )
            )
        ).toBe(true);

        // Southern hemisphere 30-min DST
        expect(
            isDST(
                Temporal.ZonedDateTime.from(
                    "2026-01-15T12:00[Australia/Lord_Howe]"
                )
            )
        ).toBe(true);
        expect(
            isDST(
                Temporal.ZonedDateTime.from(
                    "2026-07-15T12:00[Australia/Lord_Howe]"
                )
            )
        ).toBe(false);

        // Non-DST zones
        expect(
            isDST(Temporal.ZonedDateTime.from("2026-07-15T12:00[UTC]"))
        ).toBe(false);
        expect(
            isDST(Temporal.ZonedDateTime.from("2026-07-15T12:00[Asia/Tokyo]"))
        ).toBe(false);
    });

    test("nextDSTTransition and previousDSTTransition", () => {
        const nyJan = Temporal.ZonedDateTime.from(
            "2026-01-15T12:00[America/New_York]"
        );
        const next = nextDSTTransition(nyJan);
        expect(next).not.toBeNull();
        expect(next?.toString()).toBe(
            "2026-03-08T03:00:00-04:00[America/New_York]"
        );

        const prev = previousDSTTransition(nyJan);
        expect(prev).not.toBeNull();
        expect(prev?.toString()).toBe(
            "2025-11-02T01:00:00-05:00[America/New_York]"
        );

        const utc = Temporal.ZonedDateTime.from("2026-01-15T12:00[UTC]");
        expect(nextDSTTransition(utc)).toBeNull();
        expect(previousDSTTransition(utc)).toBeNull();
    });

    test("formatTimeZoneName returns localized zone names", () => {
        const nySummer = Temporal.ZonedDateTime.from(
            "2026-07-15T12:00[America/New_York]"
        );
        expect(
            formatTimeZoneName(nySummer, { locale: "en-US", style: "short" })
        ).toBe("EDT");
        expect(
            formatTimeZoneName(nySummer, { locale: "en-US", style: "long" })
        ).toBe("Eastern Daylight Time");
        expect(
            formatTimeZoneName(nySummer, {
                locale: "en-US",
                style: "shortOffset",
            })
        ).toBe("GMT-4");
        expect(
            formatTimeZoneName(nySummer, {
                locale: "en-US",
                style: "longOffset",
            })
        ).toBe("GMT-04:00");
    });

    test("compareTimeZones returns offset difference in seconds", () => {
        const winter = Temporal.Instant.from("2026-01-15T12:00:00Z");
        expect(
            compareTimeZones("Europe/London", "America/New_York", winter)
        ).toBe(18000);
        expect(
            compareTimeZones("America/New_York", "Europe/London", winter)
        ).toBe(-18000);
        expect(compareTimeZones("UTC", "Europe/London", winter)).toBe(0);

        const summer = Temporal.Instant.from("2026-07-15T12:00:00Z");
        expect(compareTimeZones("Europe/London", "UTC", summer)).toBe(3600);
    });

    test("isValidTimeZone rejects ISO timestamps, bracketed annotations, and whitespace", () => {
        expect(isValidTimeZone("2026-06-15T12:00:00Z")).toBe(false);
        expect(
            isValidTimeZone("2026-06-15T12:00:00+02:00[America/New_York]")
        ).toBe(false);
        expect(isValidTimeZone("[America/New_York]")).toBe(false);
        expect(isValidTimeZone(" America/New_York")).toBe(false);
        expect(isValidTimeZone("America/New_York ")).toBe(false);
        expect(isValidTimeZone("+05:30")).toBe(true);
        expect(isValidTimeZone("+0530")).toBe(true);
        expect(isValidTimeZone("-00:00")).toBe(true);
        expect(isValidTimeZone("Etc/GMT+5")).toBe(true);
        expect(isValidTimeZone("UTC")).toBe(true);
    });

    test("isDST handles non-ISO calendars, permanent offset shifts, Ramadan, and fixed offsets", () => {
        // Non-ISO calendar in Europe/London (year 1447/1448 in islamic-civil must not check Gregorian 1448 LMT)
        const londonJanIslamic = Temporal.ZonedDateTime.from(
            "2026-01-15T12:00[Europe/London]"
        ).withCalendar("islamic-civil");
        const londonJulIslamic = Temporal.ZonedDateTime.from(
            "2026-07-15T12:00[Europe/London]"
        ).withCalendar("islamic-civil");
        expect(isDST(londonJanIslamic)).toBe(false);
        expect(isDST(londonJulIslamic)).toBe(true);

        // One-way permanent standard-offset reduction (Asia/Almaty 2024-03-01: +06 -> +05)
        expect(
            isDST(Temporal.ZonedDateTime.from("2024-01-15T12:00[Asia/Almaty]"))
        ).toBe(false);
        expect(
            isDST(Temporal.ZonedDateTime.from("2024-06-15T12:00[Asia/Almaty]"))
        ).toBe(false);

        // Asia/Qostanay permanent shift in 2024 (+06 -> +05)
        expect(
            isDST(
                Temporal.ZonedDateTime.from("2024-01-15T12:00[Asia/Qostanay]")
            )
        ).toBe(false);

        // Africa/Casablanca Ramadan pause (drops from +01:00 to +00:00 during Ramadan 2026)
        expect(
            isDST(
                Temporal.ZonedDateTime.from(
                    "2026-03-01T12:00[Africa/Casablanca]"
                )
            )
        ).toBe(false);
        expect(
            isDST(
                Temporal.ZonedDateTime.from(
                    "2026-07-01T12:00[Africa/Casablanca]"
                )
            )
        ).toBe(true);

        // Fixed offset time zone
        expect(
            isDST(Temporal.ZonedDateTime.from("2026-07-01T12:00+05:30[+05:30]"))
        ).toBe(false);
    });

    test("classifyWallTime distinguishes unique, ambiguous, and skipped wall times", () => {
        // Unique wall time
        const unique = classifyWallTime(
            Temporal.PlainDateTime.from("2026-06-15T12:00:00"),
            "America/New_York"
        );
        expect(unique.status).toBe("unique");
        expect(unique.earlier.epochNanoseconds).toBe(
            unique.later.epochNanoseconds
        );
        expect(Object.isFrozen(unique)).toBe(true);

        // Skipped wall time (spring-forward gap: 2026-03-08 02:00 -> 03:00)
        const skipped = classifyWallTime(
            Temporal.PlainDateTime.from("2026-03-08T02:30:00"),
            "America/New_York"
        );
        expect(skipped.status).toBe("skipped");
        expect(skipped.earlier.toString()).toBe(
            "2026-03-08T01:30:00-05:00[America/New_York]"
        );
        expect(skipped.later.toString()).toBe(
            "2026-03-08T03:30:00-04:00[America/New_York]"
        );

        // Ambiguous wall time (fall-back fold: 2026-11-01 01:00..01:59 occurs twice)
        const ambiguous = classifyWallTime(
            Temporal.PlainDateTime.from("2026-11-01T01:30:00"),
            "America/New_York"
        );
        expect(ambiguous.status).toBe("ambiguous");
        expect(ambiguous.earlier.toString()).toBe(
            "2026-11-01T01:30:00-04:00[America/New_York]"
        );
        expect(ambiguous.later.toString()).toBe(
            "2026-11-01T01:30:00-05:00[America/New_York]"
        );

        // Fixed UTC zone is always unique
        const utc = classifyWallTime(
            Temporal.PlainDateTime.from("2026-03-08T02:30:00"),
            "UTC"
        );
        expect(utc.status).toBe("unique");

        // Boundary validation
        expect(() =>
            classifyWallTime(
                Temporal.PlainDate.from(
                    "2026-03-08"
                ) as unknown as Temporal.PlainDateTime,
                "America/New_York"
            )
        ).toThrow(TypeError);
        expect(() =>
            classifyWallTime(
                Temporal.PlainDateTime.from("2026-03-08T02:30:00"),
                "Invalid/Zone"
            )
        ).toThrow(RangeError);
    });
});
