import { describe, expect, test } from "bun:test";
import {
    clamp,
    compareTemporal,
    endOfMonth,
    format,
    formatDuration,
    formatRelative,
    fromDate,
    hasTemporalSupport,
    inTimeZone,
    monthGrid,
    parsePlainDate,
    sortAsc,
    startOfWeek,
    type CompareResult,
    type DayOfWeek,
} from "../src/index.js";

function assertType<T>(_value: T): void {
    // Compile-time type assertion helper.
}

describe("TypeScript inference & public API types", () => {
    test("preserves exact Temporal subtypes across generic helpers", () => {
        const d = Temporal.PlainDate.from("2026-06-15");
        const dt = Temporal.PlainDateTime.from("2026-06-15T12:00");
        const zdt = Temporal.ZonedDateTime.from("2026-06-15T12:00[UTC]");
        const inst = fromDate(new Date("2026-06-15T12:00:00Z"));

        const cmp: CompareResult = compareTemporal(d, d);
        assertType<CompareResult>(cmp);

        const clampedDate = clamp(d, d, d);
        assertType<Temporal.PlainDate>(clampedDate);

        const sortedInstants = sortAsc([inst]);
        assertType<Temporal.Instant[]>(sortedInstants);

        const weekStartDate = startOfWeek(d);
        assertType<Temporal.PlainDate>(weekStartDate);

        const weekStartDt = startOfWeek(dt);
        assertType<Temporal.PlainDateTime>(weekStartDt);

        const monthEndZdt = endOfMonth(zdt);
        assertType<Temporal.ZonedDateTime>(monthEndZdt);

        const dayOfWeek: DayOfWeek = 1;
        const grid = monthGrid(Temporal.PlainYearMonth.from("2026-06"), {
            weekStartsOn: dayOfWeek,
        });
        assertType<Temporal.PlainDate[][]>(grid);

        const zoned = inTimeZone(inst, "UTC");
        assertType<Temporal.ZonedDateTime>(zoned);

        const formatted = format(zoned, "YYYY-MM-DD");
        assertType<string>(formatted);

        const parsed = parsePlainDate("2026-06-15", "YYYY-MM-DD");
        assertType<Temporal.PlainDate>(parsed);

        const rel = formatRelative(inst, { now: inst });
        assertType<string>(rel);

        const dur = formatDuration(Temporal.Duration.from({ minutes: 5 }));
        assertType<string>(dur);

        expect(hasTemporalSupport()).toBe(true);
    });
});
