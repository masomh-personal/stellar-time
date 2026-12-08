import { describe, expect, test } from "bun:test";
import { formatDuration, formatRelative } from "../src/relative.js";

describe("relative", () => {
    test("formatRelative auto-selects units deterministically with injected now", () => {
        const now = Temporal.Instant.from("2026-06-15T12:00:00Z");

        expect(
            formatRelative(Temporal.Instant.from("2026-06-15T12:00:30Z"), {
                now,
                locale: "en-US",
            })
        ).toBe("in 30 seconds");

        expect(
            formatRelative(Temporal.Instant.from("2026-06-15T11:55:00Z"), {
                now,
                locale: "en-US",
            })
        ).toBe("5 minutes ago");

        expect(
            formatRelative(Temporal.Instant.from("2026-06-15T15:00:00Z"), {
                now,
                locale: "en-US",
            })
        ).toBe("in 3 hours");

        expect(
            formatRelative(Temporal.Instant.from("2026-06-13T12:00:00Z"), {
                now,
                locale: "en-US",
            })
        ).toBe("2 days ago");

        expect(
            formatRelative(Temporal.Instant.from("2026-06-29T12:00:00Z"), {
                now,
                locale: "en-US",
            })
        ).toBe("in 2 weeks");

        expect(
            formatRelative(Temporal.Instant.from("2026-09-15T12:00:00Z"), {
                now,
                locale: "en-US",
            })
        ).toBe("in 3 months");

        expect(
            formatRelative(Temporal.Instant.from("2028-06-15T12:00:00Z"), {
                now,
                locale: "en-US",
            })
        ).toBe("in 2 years");
    });

    test("formatRelative supports PlainDate, PlainDateTime, ZonedDateTime, and explicit unit/style/numeric", () => {
        const today = Temporal.PlainDate.from("2026-06-15");
        const yesterday = Temporal.PlainDate.from("2026-06-14");
        expect(
            formatRelative(yesterday, {
                now: today,
                locale: "en-US",
                numeric: "auto",
            })
        ).toBe("yesterday");
        expect(
            formatRelative(today, {
                now: today,
                locale: "en-US",
                numeric: "auto",
            })
        ).toBe("today");
        expect(
            formatRelative(yesterday, {
                now: today,
                locale: "en-US",
                numeric: "always",
                style: "short",
            })
        ).toBe("1 day ago");

        const dtNow = Temporal.PlainDateTime.from("2026-06-15T12:00:00");
        const dtFuture = Temporal.PlainDateTime.from("2026-06-15T13:30:00");
        expect(
            formatRelative(dtFuture, {
                now: dtNow,
                locale: "en-US",
                unit: "minute",
            })
        ).toBe("in 90 minutes");

        const zNow = Temporal.ZonedDateTime.from(
            "2026-06-15T12:00[America/New_York]"
        );
        const zPast = Temporal.ZonedDateTime.from(
            "2026-06-15T10:00[America/New_York]"
        );
        expect(
            formatRelative(zPast, {
                now: zNow,
                locale: "en-US",
                style: "narrow",
            })
        ).toBe("2h ago");
    });

    test("formatDuration formats Temporal.Duration across styles", () => {
        const dur = Temporal.Duration.from({
            hours: 2,
            minutes: 30,
            seconds: 5,
        });

        expect(formatDuration(dur, { locale: "en-US", style: "long" })).toBe(
            "2 hours, 30 minutes, 5 seconds"
        );
        expect(formatDuration(dur, { locale: "en-US", style: "short" })).toBe(
            "2 hr, 30 min, 5 sec"
        );
        expect(formatDuration(dur, { locale: "en-US", style: "narrow" })).toBe(
            "2h 30m 5s"
        );
        expect(formatDuration(dur, { locale: "en-US", style: "digital" })).toBe(
            "2:30:05"
        );
    });

    test("formatDuration falls back cleanly when Intl.DurationFormat is unavailable", () => {
        const intlObj = Intl as unknown as { DurationFormat?: unknown };
        const original = intlObj.DurationFormat;
        intlObj.DurationFormat = undefined;
        try {
            const dur = Temporal.Duration.from({
                hours: 2,
                minutes: 30,
                seconds: 5,
            });
            expect(
                formatDuration(dur, { locale: "en-US", style: "long" })
            ).toBe("2 hours, 30 minutes, 5 seconds");
            expect(
                formatDuration(dur, { locale: "en-US", style: "short" })
            ).toBe("2 hr, 30 min, 5 sec");
            expect(
                formatDuration(dur, { locale: "en-US", style: "narrow" })
            ).toBe("2h 30m 5s");
            expect(
                formatDuration(dur, { locale: "en-US", style: "digital" })
            ).toBe("2:30:05");

            const neg = Temporal.Duration.from({ hours: -1, minutes: -5 });
            expect(
                formatDuration(neg, { locale: "en-US", style: "short" })
            ).toBe("-1 hr, 5 min");
            expect(
                formatDuration(neg, { locale: "en-US", style: "digital" })
            ).toBe("-1:05:00");

            const withDaysAndSubsec = Temporal.Duration.from({
                days: 2,
                hours: 3,
                minutes: 4,
                seconds: 5,
                milliseconds: 250,
            });
            expect(
                formatDuration(withDaysAndSubsec, {
                    locale: "en-US",
                    style: "digital",
                })
            ).toBe("2 days, 3:04:05.25");

            const zero = Temporal.Duration.from({ seconds: 0 });
            expect(
                formatDuration(zero, { locale: "en-US", style: "long" })
            ).toBe("0 seconds");
            expect(
                formatDuration(zero, { locale: "en-US", style: "digital" })
            ).toBe("0:00:00");
        } finally {
            intlObj.DurationFormat = original;
        }
    });
});
