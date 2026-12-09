import { describe, expect, test } from "bun:test";
import { format } from "../src/format.js";
import { getOrCreateCached } from "../src/internal/cache.js";

describe("format", () => {
    test("formats PlainDate with numeric, localized, and escaped tokens", () => {
        const date = Temporal.PlainDate.from("2026-06-05");
        expect(format(date, "YYYY-MM-DD")).toBe("2026-06-05");
        expect(format(date, "YY/M/D")).toBe("26/6/5");
        expect(format(date, "dddd, MMMM D, YYYY", { locale: "en-US" })).toBe(
            "Friday, June 5, 2026"
        );
        expect(format(date, "ddd, MMM DD (dd)", { locale: "en-US" })).toBe(
            "Fri, Jun 05 (F)"
        );
        expect(format(date, "[Date:] YYYY-MM-DD [UTC]")).toBe(
            "Date: 2026-06-05 UTC"
        );
    });

    test("formats negative years cleanly", () => {
        const bce = Temporal.PlainDate.from("-000044-03-15");
        expect(format(bce, "YYYY-MM-DD")).toBe("-0044-03-15");
        expect(format(bce, "YY")).toBe("44");
    });

    test("formats PlainTime with 24h, 12h, meridiem, and milliseconds", () => {
        const midnight = Temporal.PlainTime.from("00:05:09.007");
        expect(format(midnight, "HH:mm:ss.SSS")).toBe("00:05:09.007");
        expect(format(midnight, "H:m:s")).toBe("0:5:9");
        expect(format(midnight, "hh:mm A")).toBe("12:05 AM");
        expect(format(midnight, "h:mm a")).toBe("12:05 am");

        const noon = Temporal.PlainTime.from("12:00:00");
        expect(format(noon, "hh:mm A")).toBe("12:00 PM");

        const evening = Temporal.PlainTime.from("19:45:03.123");
        expect(format(evening, "HH:mm:ss.SSS | hh:mm a")).toBe(
            "19:45:03.123 | 07:45 pm"
        );
    });

    test("formats PlainDateTime", () => {
        const dt = Temporal.PlainDateTime.from("2026-11-09T08:04:02.500");
        expect(format(dt, "YYYY-MM-DD HH:mm:ss.SSS")).toBe(
            "2026-11-09 08:04:02.500"
        );
    });

    test("formats ZonedDateTime and Instant with Z, ZZ, and zzz", () => {
        const zdt = Temporal.ZonedDateTime.from(
            "2026-07-15T14:30:00[America/New_York]"
        );
        expect(format(zdt, "YYYY-MM-DD HH:mm Z (ZZ) zzz")).toBe(
            "2026-07-15 14:30 -04:00 (-0400) EDT"
        );

        // Re-zoning a ZonedDateTime via options.timeZone
        expect(
            format(zdt, "YYYY-MM-DD HH:mm Z", { timeZone: "Asia/Tokyo" })
        ).toBe("2026-07-16 03:30 +09:00");

        // Formatting Instant with timeZone
        const instant = Temporal.Instant.from("2026-01-15T17:00:00Z");
        expect(
            format(instant, "YYYY-MM-DD HH:mm Z zzz", {
                timeZone: "America/New_York",
                locale: "en-US",
            })
        ).toBe("2026-01-15 12:00 -05:00 EST");
    });

    test("supports non-English locales and exercises bounded cache eviction", () => {
        const date = Temporal.PlainDate.from("2026-01-15");
        expect(format(date, "MMMM", { locale: "fr-FR" }).toLowerCase()).toBe(
            "janvier"
        );

        // Exercise > 64 distinct cache keys to verify bounded eviction path
        const zones = Intl.supportedValuesOf("timeZone").slice(0, 70);
        const instant = Temporal.Instant.from("2026-06-15T12:00:00Z");
        for (const tz of zones) {
            expect(
                format(instant, "YYYY-MM-DD zzz", {
                    locale: "en-US",
                    timeZone: tz,
                })
            ).toBeTruthy();
        }
    });

    test("formats extreme ISO dates and non-ISO calendars accurately", () => {
        const minIso = Temporal.PlainDate.from("-271821-04-19");
        expect(format(minIso, "dddd, MMMM D, YYYY")).toBe(
            "Monday, April 19, -271821"
        );

        const hebrew =
            Temporal.PlainDate.from("2026-06-15").withCalendar("hebrew");
        expect(format(hebrew, "dddd, MMMM D, YYYY")).toBe(
            "Monday, Sivan 30, 5786"
        );

        const hebrewDt =
            Temporal.PlainDateTime.from("2026-06-15T12:00").withCalendar(
                "hebrew"
            );
        expect(format(hebrewDt, "ddd, MMM D")).toBe("Mon, Sivan 30");
    });

    test("internal LRU cache preserves recency and does not evict on throwing create()", () => {
        const cache = new Map<string, number>();
        expect(getOrCreateCached(cache, "a", () => 1, 2)).toBe(1);
        expect(getOrCreateCached(cache, "b", () => 2, 2)).toBe(2);
        // Touch "a" so "b" becomes least-recently-used
        expect(getOrCreateCached(cache, "a", () => 99, 2)).toBe(1);
        // Throwing create() must not evict "b"
        expect(() =>
            getOrCreateCached(
                cache,
                "bad",
                () => {
                    throw new Error("boom");
                },
                2
            )
        ).toThrow("boom");
        expect(cache.has("a")).toBe(true);
        expect(cache.has("b")).toBe(true);
        // Inserting "c" evicts LRU "b", keeping "a"
        expect(getOrCreateCached(cache, "c", () => 3, 2)).toBe(3);
        expect(cache.has("a")).toBe(true);
        expect(cache.has("b")).toBe(false);
        expect(cache.has("c")).toBe(true);
    });
});
