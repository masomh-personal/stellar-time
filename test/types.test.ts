import { describe, expect, test } from "bun:test";
import {
    clamp,
    compareTemporal,
    createBusinessCalendar,
    createRecurrenceRule,
    dateRange,
    eachBusinessDay,
    eachDay,
    eachHour,
    endOfMonth,
    format,
    formatDuration,
    formatRelative,
    fromDate,
    hasTemporalSupport,
    inTimeZone,
    instantInterval,
    monthGrid,
    occurrences,
    occurrencesBetween,
    parsePlainDate,
    sortAsc,
    startOfWeek,
    zonedInterval,
    type BusinessCalendar,
    type CompareResult,
    type DateRange,
    type DayOfWeek,
    type InstantInterval,
    type RecurrenceRule,
    type ZonedInterval,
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

        // Tier 2: interval, business, recurrence + strict Generator<T, void, undefined>
        const dr: DateRange = dateRange(d, d);
        const ii: InstantInterval = instantInterval(inst, inst);
        const zi: ZonedInterval = zonedInterval(zdt, zdt);
        assertType<Generator<Temporal.PlainDate, void, undefined>>(eachDay(dr));
        assertType<Generator<Temporal.Instant, void, undefined>>(eachHour(ii));
        assertType<Generator<Temporal.ZonedDateTime, void, undefined>>(
            eachHour(zi)
        );

        const cal: BusinessCalendar = createBusinessCalendar({
            weekendDays: [6, 7],
        });
        assertType<ReadonlySet<DayOfWeek>>(cal.weekendDays);
        assertType<Generator<Temporal.PlainDate, void, undefined>>(
            eachBusinessDay(d, d, cal)
        );

        const rule: RecurrenceRule = createRecurrenceRule({
            dtstart: zdt,
            frequency: "daily",
            count: 1,
        });
        assertType<Generator<Temporal.ZonedDateTime, void, undefined>>(
            occurrences(rule)
        );
        assertType<Generator<Temporal.ZonedDateTime, void, undefined>>(
            occurrencesBetween(rule, zdt, zdt)
        );

        expect(hasTemporalSupport()).toBe(true);
    });
});
