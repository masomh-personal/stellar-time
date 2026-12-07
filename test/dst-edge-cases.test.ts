import { describe, expect, test } from "bun:test";
import {
    endOfMonth,
    endOfWeek,
    isLeapYear,
    startOfMonth,
    startOfWeek,
} from "../src/calendar.js";
import { format } from "../src/format.js";
import { parseZonedDateTime } from "../src/parse.js";
import {
    compareTimeZones,
    getTimeZoneOffset,
    isDST,
    nextDSTTransition,
    previousDSTTransition,
} from "../src/timezone.js";

describe("DST & calendar edge cases", () => {
    test("America/New_York spring-forward gap (23-hour day: 2026-03-08)", () => {
        const beforeGap = Temporal.ZonedDateTime.from(
            "2026-03-08T01:30:00-05:00[America/New_York]"
        );
        expect(isDST(beforeGap)).toBe(false);

        const transition = nextDSTTransition(beforeGap);
        expect(transition?.toString()).toBe(
            "2026-03-08T03:00:00-04:00[America/New_York]"
        );
        expect(isDST(transition as Temporal.ZonedDateTime)).toBe(true);

        // 23-hour day duration
        const dayStart = beforeGap.startOfDay();
        const nextDayStart = beforeGap.add({ days: 1 }).startOfDay();
        expect(dayStart.until(nextDayStart).hours).toBe(23);

        // Disambiguation on nonexistent 02:30 local time
        expect(() =>
            parseZonedDateTime("2026-03-08T02:30:00[America/New_York]", {
                disambiguation: "reject",
            })
        ).toThrow(RangeError);

        const compatible = parseZonedDateTime(
            "2026-03-08T02:30:00[America/New_York]",
            { disambiguation: "compatible" }
        );
        expect(compatible.hour).toBe(3);
        expect(compatible.offset).toBe("-04:00");
    });

    test("America/New_York fall-back repeated hour (25-hour day: 2026-11-01)", () => {
        const earlier = parseZonedDateTime(
            "2026-11-01T01:30:00[America/New_York]",
            { disambiguation: "earlier" }
        );
        const later = parseZonedDateTime(
            "2026-11-01T01:30:00[America/New_York]",
            { disambiguation: "later" }
        );

        expect(earlier.offset).toBe("-04:00");
        expect(later.offset).toBe("-05:00");
        expect(isDST(earlier)).toBe(true);
        expect(isDST(later)).toBe(false);
        expect(earlier.until(later).hours).toBe(1);

        // 25-hour day duration
        const dayStart = earlier.startOfDay();
        const nextDayStart = earlier.add({ days: 1 }).startOfDay();
        expect(dayStart.until(nextDayStart).hours).toBe(25);

        // endOfWeek on Sunday 2026-11-01 ends at 23:59:59.999999999-05:00
        const weekEnd = endOfWeek(earlier);
        expect(weekEnd.toString()).toBe(
            "2026-11-01T23:59:59.999999999-05:00[America/New_York]"
        );
    });

    test("Europe/London spring-forward and fall-back transitions", () => {
        const winter = Temporal.ZonedDateTime.from(
            "2026-01-15T12:00[Europe/London]"
        );
        const spring = nextDSTTransition(winter);
        expect(spring?.toString()).toBe(
            "2026-03-29T02:00:00+01:00[Europe/London]"
        );
        expect(isDST(winter)).toBe(false);
        expect(isDST(spring as Temporal.ZonedDateTime)).toBe(true);

        const autumn = nextDSTTransition(spring as Temporal.ZonedDateTime);
        expect(autumn?.toString()).toBe(
            "2026-10-25T01:00:00+00:00[Europe/London]"
        );
        expect(isDST(autumn as Temporal.ZonedDateTime)).toBe(false);
    });

    test("Australia/Lord_Howe 30-minute DST shift", () => {
        const summer = Temporal.ZonedDateTime.from(
            "2026-01-15T12:00[Australia/Lord_Howe]"
        );
        const winter = Temporal.ZonedDateTime.from(
            "2026-07-15T12:00[Australia/Lord_Howe]"
        );

        expect(summer.offset).toBe("+11:00");
        expect(winter.offset).toBe("+10:30");
        expect(isDST(summer)).toBe(true);
        expect(isDST(winter)).toBe(false);

        const diffSummer = compareTimeZones(
            "Australia/Lord_Howe",
            "UTC",
            summer.toInstant()
        );
        const diffWinter = compareTimeZones(
            "Australia/Lord_Howe",
            "UTC",
            winter.toInstant()
        );
        expect(diffSummer - diffWinter).toBe(1800); // 30 minutes
    });

    test("Pacific/Apia skipped calendar day (2011-12-30)", () => {
        // Samoa skipped 2011-12-30 completely when crossing the International Date Line
        const beforeSkip = Temporal.ZonedDateTime.from(
            "2011-12-29T23:30:00-10:00[Pacific/Apia]"
        );
        const transition = nextDSTTransition(beforeSkip);
        expect(transition?.toPlainDate().toString()).toBe("2011-12-31");
        expect(transition?.offset).toBe("+14:00");

        const afterSkip = beforeSkip.add({ hours: 1 });
        expect(afterSkip.toPlainDate().toString()).toBe("2011-12-31");
        expect(format(afterSkip, "YYYY-MM-DD HH:mm Z")).toBe(
            "2011-12-31 00:30 +14:00"
        );

        // Month boundaries around the skipped day stay valid and exact
        expect(startOfMonth(beforeSkip).toPlainDate().toString()).toBe(
            "2011-12-01"
        );
        expect(endOfMonth(beforeSkip).toPlainDate().toString()).toBe(
            "2011-12-31"
        );
    });

    test("UTC has no DST transitions and fixed +00:00 offset", () => {
        const utc = Temporal.ZonedDateTime.from("2026-06-15T12:00[UTC]");
        expect(isDST(utc)).toBe(false);
        expect(nextDSTTransition(utc)).toBeNull();
        expect(previousDSTTransition(utc)).toBeNull();
        expect(getTimeZoneOffset("UTC", utc.toInstant())).toBe("+00:00");
        expect(startOfWeek(utc).offset).toBe("+00:00");
    });

    test("Leap day 2024-02-29 handling", () => {
        const leapDay = Temporal.PlainDate.from("2024-02-29");
        expect(isLeapYear(leapDay)).toBe(true);
        expect(
            endOfMonth(Temporal.PlainDate.from("2024-02-01")).toString()
        ).toBe("2024-02-29");
        expect(format(leapDay, "YYYY-MM-DD")).toBe("2024-02-29");
    });
});
