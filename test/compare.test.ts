import { describe, expect, test } from "bun:test";
import {
    clamp,
    compareTemporal,
    isAfter,
    isBefore,
    isBetween,
    isEqual,
    isSameDay,
    isSameMonth,
    isSameYear,
    max,
    min,
    sortAsc,
    sortDesc,
} from "../src/compare.js";

describe("compare", () => {
    test("compareTemporal works across all 7 supported Temporal types", () => {
        // Instant
        const i1 = Temporal.Instant.from("2026-01-01T00:00:00Z");
        const i2 = Temporal.Instant.from("2026-01-02T00:00:00Z");
        expect(compareTemporal(i1, i2)).toBe(-1);
        expect(compareTemporal(i2, i1)).toBe(1);
        expect(compareTemporal(i1, i1)).toBe(0);

        // ZonedDateTime
        const z1 = Temporal.ZonedDateTime.from("2026-06-15T12:00[UTC]");
        const z2 = Temporal.ZonedDateTime.from(
            "2026-06-15T08:00[America/New_York]"
        );
        const z3 = Temporal.ZonedDateTime.from("2026-06-15T13:00[UTC]");
        expect(compareTemporal(z1, z2)).toBe(0);
        expect(compareTemporal(z1, z3)).toBe(-1);
        expect(compareTemporal(z3, z1)).toBe(1);

        // PlainDate
        const d1 = Temporal.PlainDate.from("2026-06-01");
        const d2 = Temporal.PlainDate.from("2026-06-15");
        expect(compareTemporal(d1, d2)).toBe(-1);
        expect(compareTemporal(d2, d1)).toBe(1);
        expect(compareTemporal(d1, d1)).toBe(0);

        // PlainDateTime
        const dt1 = Temporal.PlainDateTime.from("2026-06-15T09:00");
        const dt2 = Temporal.PlainDateTime.from("2026-06-15T10:00");
        expect(compareTemporal(dt1, dt2)).toBe(-1);
        expect(compareTemporal(dt2, dt1)).toBe(1);
        expect(compareTemporal(dt1, dt1)).toBe(0);

        // PlainTime
        const t1 = Temporal.PlainTime.from("08:30:00");
        const t2 = Temporal.PlainTime.from("08:30:01");
        expect(compareTemporal(t1, t2)).toBe(-1);
        expect(compareTemporal(t2, t1)).toBe(1);
        expect(compareTemporal(t1, Temporal.PlainTime.from("08:30"))).toBe(0);

        // PlainYearMonth
        const ym1 = Temporal.PlainYearMonth.from("2026-01");
        const ym2 = Temporal.PlainYearMonth.from("2026-02");
        expect(compareTemporal(ym1, ym2)).toBe(-1);
        expect(compareTemporal(ym2, ym1)).toBe(1);
        expect(compareTemporal(ym1, ym1)).toBe(0);

        // Duration
        const dur1 = Temporal.Duration.from({ hours: 1 });
        const dur2 = Temporal.Duration.from({ minutes: 90 });
        expect(compareTemporal(dur1, dur2)).toBe(-1);
        expect(compareTemporal(dur2, dur1)).toBe(1);
        expect(
            compareTemporal(dur1, Temporal.Duration.from({ minutes: 60 }))
        ).toBe(0);
    });

    test("isBefore, isAfter, isEqual", () => {
        const d1 = Temporal.PlainDate.from("2026-01-01");
        const d2 = Temporal.PlainDate.from("2026-01-02");
        expect(isBefore(d1, d2)).toBe(true);
        expect(isBefore(d2, d1)).toBe(false);
        expect(isBefore(d1, d1)).toBe(false);

        expect(isAfter(d2, d1)).toBe(true);
        expect(isAfter(d1, d2)).toBe(false);
        expect(isAfter(d1, d1)).toBe(false);

        expect(isEqual(d1, Temporal.PlainDate.from("2026-01-01"))).toBe(true);
        expect(isEqual(d1, d2)).toBe(false);
    });

    test("isSameDay, isSameMonth, isSameYear", () => {
        const dt1 = Temporal.PlainDateTime.from("2026-06-15T00:00");
        const dt2 = Temporal.PlainDateTime.from("2026-06-15T23:59:59");
        const dt3 = Temporal.PlainDateTime.from("2026-06-20T12:00");
        const dt4 = Temporal.PlainDateTime.from("2026-07-01T12:00");
        const dt5 = Temporal.PlainDateTime.from("2027-06-15T12:00");

        expect(isSameDay(dt1, dt2)).toBe(true);
        expect(isSameDay(dt1, dt3)).toBe(false);

        expect(isSameMonth(dt1, dt3)).toBe(true);
        expect(isSameMonth(dt1, dt4)).toBe(false);

        expect(isSameYear(dt1, dt4)).toBe(true);
        expect(isSameYear(dt1, dt5)).toBe(false);

        // PlainYearMonth
        const ym1 = Temporal.PlainYearMonth.from("2026-06");
        const ym2 = Temporal.PlainYearMonth.from("2026-06");
        const ym3 = Temporal.PlainYearMonth.from("2026-07");
        expect(isSameMonth(ym1, ym2)).toBe(true);
        expect(isSameMonth(ym1, ym3)).toBe(false);
        expect(isSameYear(ym1, ym3)).toBe(true);

        // ZonedDateTime uses calendar date in each operand's zone
        const z1 = Temporal.ZonedDateTime.from("2026-06-15T23:00[UTC]");
        const z2 = Temporal.ZonedDateTime.from(
            "2026-06-15T01:00[America/New_York]"
        );
        expect(isSameDay(z1, z2)).toBe(true);
    });

    test("isBetween respects all four inclusivity modes", () => {
        const start = Temporal.PlainDate.from("2026-06-01");
        const mid = Temporal.PlainDate.from("2026-06-15");
        const end = Temporal.PlainDate.from("2026-06-30");
        const before = Temporal.PlainDate.from("2026-05-31");
        const after = Temporal.PlainDate.from("2026-07-01");

        expect(isBetween(mid, start, end)).toBe(true);
        expect(isBetween(start, start, end, "[]")).toBe(true);
        expect(isBetween(end, start, end, "[]")).toBe(true);

        expect(isBetween(start, start, end, "[)")).toBe(true);
        expect(isBetween(end, start, end, "[)")).toBe(false);

        expect(isBetween(start, start, end, "(]")).toBe(false);
        expect(isBetween(end, start, end, "(]")).toBe(true);

        expect(isBetween(start, start, end, "()")).toBe(false);
        expect(isBetween(end, start, end, "()")).toBe(false);
        expect(isBetween(mid, start, end, "()")).toBe(true);

        expect(isBetween(before, start, end)).toBe(false);
        expect(isBetween(after, start, end)).toBe(false);
    });

    test("min, max, clamp", () => {
        const d1 = Temporal.PlainDate.from("2026-01-01");
        const d2 = Temporal.PlainDate.from("2026-06-15");
        const d3 = Temporal.PlainDate.from("2026-12-31");

        expect(min([d2, d3, d1])).toBe(d1);
        expect(max([d2, d1, d3])).toBe(d3);
        expect(min(new Set([d2]))).toBe(d2);
        expect(max(new Set([d2]))).toBe(d2);

        expect(clamp(d1, d2, d3)).toBe(d2);
        expect(clamp(d3, d1, d2)).toBe(d2);
        expect(clamp(d2, d1, d3)).toBe(d2);
    });

    test("sortAsc and sortDesc do not mutate input", () => {
        const d1 = Temporal.PlainDate.from("2026-01-01");
        const d2 = Temporal.PlainDate.from("2026-06-15");
        const d3 = Temporal.PlainDate.from("2026-12-31");
        const input = [d2, d3, d1];

        const asc = sortAsc(input);
        const desc = sortDesc(input);

        expect(asc).toEqual([d1, d2, d3]);
        expect(desc).toEqual([d3, d2, d1]);
        expect(input).toEqual([d2, d3, d1]);

        expect(sortAsc([])).toEqual([]);
        expect(sortAsc([d1])).toEqual([d1]);
        expect(sortDesc([d1])).toEqual([d1]);

        // Exercise specialized sorters across all 7 Temporal types
        expect(
            sortAsc([
                Temporal.Instant.from("2026-06-02T00:00:00Z"),
                Temporal.Instant.from("2026-06-01T00:00:00Z"),
            ]).map((x) => x.toString())
        ).toEqual(["2026-06-01T00:00:00Z", "2026-06-02T00:00:00Z"]);
        expect(
            sortDesc([
                Temporal.ZonedDateTime.from("2026-06-01T00:00[UTC]"),
                Temporal.ZonedDateTime.from("2026-06-02T00:00[UTC]"),
            ]).map((x) => x.toString())
        ).toEqual([
            "2026-06-02T00:00:00+00:00[UTC]",
            "2026-06-01T00:00:00+00:00[UTC]",
        ]);
        expect(
            sortAsc([
                Temporal.PlainDateTime.from("2026-06-02T00:00"),
                Temporal.PlainDateTime.from("2026-06-01T00:00"),
            ]).map((x) => x.toString())
        ).toEqual(["2026-06-01T00:00:00", "2026-06-02T00:00:00"]);
        expect(
            sortAsc([
                Temporal.PlainTime.from("12:00"),
                Temporal.PlainTime.from("08:00"),
            ]).map((x) => x.toString())
        ).toEqual(["08:00:00", "12:00:00"]);
        expect(
            sortAsc([
                Temporal.PlainYearMonth.from("2026-12"),
                Temporal.PlainYearMonth.from("2026-01"),
            ]).map((x) => x.toString())
        ).toEqual(["2026-01", "2026-12"]);
        expect(
            sortAsc([
                Temporal.Duration.from({ hours: 2 }),
                Temporal.Duration.from({ hours: 1 }),
            ]).map((x) => x.toString())
        ).toEqual(["PT1H", "PT2H"]);
    });

    test("sortAsc and sortDesc reject undefined, sparse arrays, and mismatched types", () => {
        const d1 = Temporal.PlainDate.from("2026-01-01");
        expect(() =>
            sortAsc([d1, undefined as unknown as Temporal.PlainDate])
        ).toThrow(TypeError);
        expect(() =>
            sortDesc([undefined as unknown as Temporal.PlainDate, d1])
        ).toThrow(TypeError);
        expect(() =>
            sortAsc([undefined as unknown as Temporal.PlainDate])
        ).toThrow(TypeError);
        expect(() =>
            sortDesc([
                undefined as unknown as Temporal.PlainDate,
                undefined as unknown as Temporal.PlainDate,
            ])
        ).toThrow(TypeError);
        const sparse = new Array<Temporal.PlainDate>(2);
        sparse[0] = d1;
        expect(() => sortAsc(sparse)).toThrow(TypeError);
        expect(() =>
            sortAsc([
                Temporal.Duration.from({ months: 1 }),
                Temporal.Duration.from({ months: 2 }),
            ])
        ).toThrow(RangeError);
    });

    test("isSameDay, isSameMonth, and isSameYear distinguish different calendars", () => {
        const iso = Temporal.PlainDate.from("2026-06-15");
        const islamic = Temporal.PlainDate.from({
            calendar: "islamic-civil",
            year: 2026,
            month: 6,
            day: 15,
        });
        expect(isSameDay(iso, islamic)).toBe(false);
        expect(isSameMonth(iso, islamic)).toBe(false);
        expect(isSameYear(iso, islamic)).toBe(false);

        const islamicSame = Temporal.PlainDate.from({
            calendar: "islamic-civil",
            year: 2026,
            month: 6,
            day: 15,
        });
        expect(isSameDay(islamic, islamicSame)).toBe(true);
    });
});
