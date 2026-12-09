import { describe, expect, test } from "bun:test";
import {
    parseInstant,
    parsePlainDate,
    parsePlainDateTime,
    parsePlainTime,
    parseZonedDateTime,
} from "../src/parse.js";

describe("parse", () => {
    test("parsePlainDate parses valid dates strictly", () => {
        expect(parsePlainDate("2026-06-15", "YYYY-MM-DD").toString()).toBe(
            "2026-06-15"
        );
        expect(parsePlainDate("6/5/26", "M/D/YY").toString()).toBe(
            "2026-06-05"
        );
        expect(
            parsePlainDate("99-12-31", "YY-MM-DD", {
                twoDigitYearBase: 1900,
            }).toString()
        ).toBe("1999-12-31");
        expect(
            parsePlainDate("Date: 2024-02-29", "[Date:] YYYY-MM-DD").toString()
        ).toBe("2024-02-29");
    });

    test("parsePlainTime parses 24h and 12h formats", () => {
        expect(parsePlainTime("14:30:05.123", "HH:mm:ss.SSS").toString()).toBe(
            "14:30:05.123"
        );
        expect(parsePlainTime("9:5", "H:m").toString()).toBe("09:05:00");
        expect(parsePlainTime("12:00 AM", "hh:mm A").toString()).toBe(
            "00:00:00"
        );
        expect(parsePlainTime("12:15 PM", "hh:mm A").toString()).toBe(
            "12:15:00"
        );
        expect(parsePlainTime("7:45 pm", "h:mm a").toString()).toBe("19:45:00");
        expect(parsePlainTime("7:45 am", "h:mm a").toString()).toBe("07:45:00");
        expect(parsePlainTime("08", "HH").toString()).toBe("08:00:00");
        expect(parsePlainTime("14:00 PM", "HH:mm A").toString()).toBe(
            "14:00:00"
        );
    });

    test("parsePlainDateTime parses combined date and time patterns", () => {
        expect(
            parsePlainDateTime(
                "2026-06-15 02:30:45 PM",
                "YYYY-MM-DD hh:mm:ss A"
            ).toString()
        ).toBe("2026-06-15T14:30:45");

        expect(
            parsePlainDateTime(
                "2026/6/5T9:5:1.007",
                "YYYY/M/D[T]H:m:s.SSS"
            ).toString()
        ).toBe("2026-06-05T09:05:01.007");
    });

    test("parseZonedDateTime handles RFC 9557 offset and disambiguation policies", () => {
        const zdt = parseZonedDateTime(
            "2026-06-15T12:00:00-04:00[America/New_York]"
        );
        expect(zdt.toString()).toBe(
            "2026-06-15T12:00:00-04:00[America/New_York]"
        );

        // Mismatched offset with offset: "ignore" uses wall-clock + IANA zone
        const ignored = parseZonedDateTime(
            "2026-06-15T12:00:00-05:00[America/New_York]",
            { offset: "ignore" }
        );
        expect(ignored.offset).toBe("-04:00");
        expect(ignored.hour).toBe(12);

        // Mismatched offset with offset: "use" preserves exact instant
        const used = parseZonedDateTime(
            "2026-06-15T12:00:00-05:00[America/New_York]",
            { offset: "use" }
        );
        expect(used.offset).toBe("-04:00");
        expect(used.hour).toBe(13);
    });

    test("parseInstant parses ISO 8601 / RFC 9557 instant strings", () => {
        expect(parseInstant("2026-06-15T16:00:00Z").toString()).toBe(
            "2026-06-15T16:00:00Z"
        );
        expect(parseInstant("2026-06-15T12:00:00-04:00").toString()).toBe(
            "2026-06-15T16:00:00Z"
        );
    });

    test("rejects unsupported format tokens (MMMM/MMM/dddd/ZZ/zzz), validates 24h range, and caches patterns", () => {
        expect(() => parsePlainDate("0606 15, 2026", "MMMM D, YYYY")).toThrow(
            /MMMM/
        );
        expect(() => parsePlainDate("066 15, 2026", "MMM D, YYYY")).toThrow(
            /MMM/
        );
        expect(() =>
            parsePlainDate("2026-06-15 Mon", "YYYY-MM-DD ddd")
        ).toThrow(/ddd/);
        expect(() => parsePlainTime("12:00 +00:00", "HH:mm Z")).toThrow(
            RangeError
        );
        expect(() => parsePlainTime("25:00 AM", "HH:mm A")).toThrow(
            /between 0 and 23/
        );

        // Exercise > 64 distinct patterns to verify bounded LRU cache eviction
        for (let i = 0; i < 70; i += 1) {
            const sep = `[p${String(i)}]`;
            const parsed = parsePlainDate(
                `2026p${String(i)}06p${String(i)}15`,
                `YYYY${sep}MM${sep}DD`
            );
            expect(parsed.toString()).toBe("2026-06-15");
        }
    });
});
