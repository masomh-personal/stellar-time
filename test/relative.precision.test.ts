import { expect, test } from "bun:test";
import { formatDuration, formatRelative } from "../src/relative.js";

const now = Temporal.Instant.fromEpochMilliseconds(0);
const formatter = new Intl.RelativeTimeFormat("en-US", { numeric: "always" });

test("subsecond ties and their neighbors preserve direction except at rounded zero", () => {
    for (const sign of [-1, 1]) {
        for (const ns of [1, 499999999, 500000000, 500000001]) {
            const target = now.add({ nanoseconds: sign * ns });
            expect(formatRelative(target, { now, numeric: "always" })).toBe(
                formatter.format(ns < 500000000 ? 0 : sign, "second")
            );
        }
    }
});

for (const seed of [71, 20261212]) {
    test(`elapsed midpoint neighbors, both signs (seed ${seed})`, () => {
        let state = seed;
        for (const [unit, seconds] of [
            ["second", 1],
            ["minute", 60],
            ["hour", 3600],
            ["day", 86400],
            ["week", 604800],
            ["month", 2592000],
            ["quarter", 7862400],
            ["year", 31536000],
        ] as const) {
            state = (state * 48271) % 2147483647;
            const whole = Math.floor((state * 1000) / seconds);
            const midpoint =
                BigInt(2 * whole + 1) * BigInt(seconds) * 500000000n;
            for (const sign of [-1, 1]) {
                for (const offset of [-1n, 0n, 1n]) {
                    const ns = BigInt(sign) * (midpoint + offset);
                    const target = Temporal.Instant.fromEpochNanoseconds(ns);
                    const expected = formatter.format(
                        sign * (whole + Number(offset >= 0n)),
                        unit
                    );
                    expect(
                        formatRelative(target, {
                            now,
                            unit,
                            numeric: "always",
                        }),
                        `${unit} ${ns}`
                    ).toBe(expected);
                }
            }
        }
    });
}

test("auto promotion at 345 days is exact to one ns", () => {
    const cutoff = now.add({ hours: 345 * 24 });
    expect(formatRelative(cutoff.subtract({ nanoseconds: 1 }), { now })).toBe(
        "in 11 months"
    );
    expect(formatRelative(cutoff, { now })).toBe("next year");
});

test("plain elapsed time compares ISO coordinates across calendars", () => {
    const date = Temporal.PlainDate.from("2024-02-28");
    const target = date.add({ days: 1 }).withCalendar("hebrew");
    expect(formatRelative(target, { now: date })).toBe("tomorrow");
    expect(
        formatRelative(target.toPlainDateTime(), {
            now: date.toPlainDateTime("12:00"),
        })
    ).toBe("in 12 hours");
    const ref = date.toPlainDateTime();
    const distant = ref
        .add({
            days: 1000,
            milliseconds: 499,
            microseconds: 999,
            nanoseconds: 999,
        })
        .withCalendar("japanese");
    expect(formatRelative(distant, { now: ref, unit: "second" })).toBe(
        "in 86,400,000 seconds"
    );
});

test("null options are invalid and unit is read once", () => {
    for (const key of ["locale", "style", "numeric", "unit", "now"]) {
        expect(() => formatRelative(now, { now, [key]: null })).toThrow(
            TypeError
        );
    }
    for (const key of ["locale", "style"]) {
        expect(() =>
            formatDuration(Temporal.Duration.from("PT1S"), { [key]: null })
        ).toThrow(TypeError);
    }
    let reads = 0;
    formatRelative(now, {
        now,
        get unit() {
            reads++;
            return "hour" as const;
        },
    });
    expect(reads).toBe(1);
});

test("digital fallback localizes separators, signed zero hours and fractional digits", () => {
    const intl = Intl as unknown as { DurationFormat?: unknown };
    const original = intl.DurationFormat;
    const duration = Temporal.Duration.from("-PT1.000000001S");
    for (const locale of ["fi-FI", "ar-EG-u-nu-arab", "fr-FR"]) {
        const options = { locale, style: "digital" } as const;
        const native = formatDuration(duration, options);
        try {
            intl.DurationFormat = undefined;
            const fallback = formatDuration(duration, options);
            expect(fallback).toBe(native);
            if (locale === "fr-FR") expect(fallback).toBe("-0:00:01,000000001");
        } finally {
            intl.DurationFormat = original;
        }
    }
});
