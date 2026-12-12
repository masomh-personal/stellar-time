import {
    assertBoolean,
    assertDayOfWeek,
    assertOptionsObject,
    assertPlainDate,
    assertPlainYearMonth,
    assertString,
    isPlainDate,
    isPlainDateTime,
    isPlainYearMonth,
    isZonedDateTime,
} from "./internal/validation.js";

/**
 * ISO-8601 day of week (`1` = Monday through `7` = Sunday).
 */
export type DayOfWeek = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/**
 * Date-bearing `Temporal` types accepted by calendar boundary helpers.
 */
export type CalendarDateInput =
    | Temporal.PlainDate
    | Temporal.PlainDateTime
    | Temporal.ZonedDateTime;

/**
 * Month- or year-bearing `Temporal` types accepted by quarter and leap-year helpers.
 */
export type CalendarMonthInput = CalendarDateInput | Temporal.PlainYearMonth;

/**
 * Options for week boundary calculations.
 */
export interface WeekOptions {
    /**
     * First day of the week (`1` = Monday through `7` = Sunday). Defaults to `1` (ISO Monday).
     */
    readonly weekStartsOn?: DayOfWeek;
}

/**
 * Options for {@link isWeekend}.
 */
export interface WeekendOptions {
    /**
     * Days of the week considered weekend days. Defaults to `[6, 7]` (Saturday and Sunday).
     */
    readonly weekendDays?: readonly DayOfWeek[];
}

/**
 * Options for {@link monthGrid}.
 */
export interface MonthGridOptions {
    /**
     * First day of each week row (`1` = Monday through `7` = Sunday). Defaults to `1`.
     */
    readonly weekStartsOn?: DayOfWeek;
    /**
     * When `true`, always returns 6 rows (42 days) for stable calendar picker layouts. Defaults to `false`.
     */
    readonly fixedWeeks?: boolean;
}

/**
 * Options for fiscal calendar calculations. Only calendars with twelve
 * months every year are supported. Hebrew, Chinese and Dangi are excluded
 * even in common years because a fiscal period can span a leap month.
 */
export interface FiscalOptions {
    /**
     * 1-based calendar month (`1` = January through `12` = December) on which the fiscal year begins.
     * Defaults to `1` (January).
     */
    readonly startMonth?: number;
}

const DEFAULT_WEEKEND_DAYS: readonly DayOfWeek[] = [6, 7];

function extractPlainDate(value: CalendarDateInput): Temporal.PlainDate {
    if (isPlainDate(value)) {
        return value;
    }
    if (isPlainDateTime(value) || isZonedDateTime(value)) {
        return value.toPlainDate();
    }
    throw new TypeError(
        "Expected value to be a Temporal.PlainDate, Temporal.PlainDateTime, or Temporal.ZonedDateTime."
    );
}

type Boundary<T extends CalendarDateInput> = T extends Temporal.PlainDate
    ? Temporal.PlainDate
    : T extends Temporal.PlainDateTime
      ? Temporal.PlainDateTime
      : Temporal.ZonedDateTime;

const DAY_NS = 86_400_000_000_000n;
const INSTANT_LIMIT = 100_000_000n * DAY_NS;

// Every legal offset has magnitude < 24 hours. Inspect each constant-offset
// segment around the wall boundary: the next midnight can precede a second
// visit to the date (Goose Bay), or a whole boundary date can be skipped.
function zonedBoundary(
    original: Temporal.ZonedDateTime,
    epochDay: number,
    end: boolean
): Temporal.ZonedDateTime {
    const wall = BigInt(epochDay) * DAY_NS + (end ? DAY_NS - 1n : 0n);
    const low = wall - DAY_NS;
    const high = wall + DAY_NS;
    const at = (ns: bigint) =>
        new Temporal.ZonedDateTime(
            ns,
            original.timeZoneId,
            original.calendarId
        );
    if (low >= INSTANT_LIMIT) return at(INSTANT_LIMIT);
    if (high <= -INSTANT_LIMIT) return at(-INSTANT_LIMIT);

    let cursor = at(low < -INSTANT_LIMIT ? -INSTANT_LIMIT : low);
    let latest: bigint | undefined;
    while (true) {
        const first = cursor.epochNanoseconds;
        const next = cursor.getTimeZoneTransition("next");
        const last = next ? next.epochNanoseconds - 1n : INSTANT_LIMIT;
        const candidate = wall - BigInt(cursor.offsetNanoseconds);
        if (end) {
            if (candidate >= first)
                latest = candidate < last ? candidate : last;
        } else if (candidate <= last) {
            return at(candidate > first ? candidate : first);
        }
        if (!next || last >= high) break;
        cursor = next;
    }
    if (latest !== undefined) return at(latest);
    throw new RangeError(
        "No representable instant for this calendar boundary."
    );
}

function boundary<T extends CalendarDateInput>(
    original: T,
    date: Temporal.PlainDate,
    days: number,
    end: boolean
): Boundary<T> {
    if (isZonedDateTime(original)) {
        const epochDay = new Temporal.PlainDate(1970, 1, 1).until(
            date.withCalendar("iso8601")
        ).days;
        return zonedBoundary(original, epochDay + days, end) as Boundary<T>;
    }
    const target = days === 0 ? date : date.add({ days });
    if (isPlainDate(original)) return target as Boundary<T>;
    return target.toPlainDateTime(
        end
            ? {
                  hour: 23,
                  minute: 59,
                  second: 59,
                  millisecond: 999,
                  microsecond: 999,
                  nanosecond: 999,
              }
            : undefined
    ) as Boundary<T>;
}

function monthBoundary<T extends CalendarDateInput>(
    original: T,
    date: Temporal.PlainDate,
    months: number,
    end: boolean
): Boundary<T> {
    if (months !== 0 && isZonedDateTime(original)) {
        const limit = end ? INSTANT_LIMIT : -INSTANT_LIMIT;
        // A twelve-month period fits within 400 days, including offset
        // changes. Check the edge month before attempting a date outside it.
        const remaining =
            INSTANT_LIMIT -
            (end ? original.epochNanoseconds : -original.epochNanoseconds);
        if (remaining < 400n * DAY_NS) {
            const edge = new Temporal.ZonedDateTime(
                limit,
                original.timeZoneId,
                original.calendarId
            );
            const distance =
                (edge.year - date.year) * 12 + edge.month - date.month;
            if (end ? months >= distance : months <= distance)
                return edge as Boundary<T>;
        }
    }
    const shifted = months === 0 ? date : date.add({ months });
    return boundary(
        original,
        shifted,
        (end ? shifted.daysInMonth : 1) - shifted.day,
        end
    );
}

function resolveWeekStartsOn(options?: WeekOptions): DayOfWeek {
    assertOptionsObject(options);
    const { weekStartsOn = 1 } = options ?? {};
    assertDayOfWeek(weekStartsOn, "options.weekStartsOn");
    return weekStartsOn;
}

function resolveFiscalStartMonth(options?: FiscalOptions): number {
    assertOptionsObject(options);
    const { startMonth = 1 } = options ?? {};
    if (typeof startMonth !== "number") {
        throw new TypeError(
            "Expected options.startMonth to be a number between 1 and 12."
        );
    }
    if (!Number.isInteger(startMonth) || startMonth < 1 || startMonth > 12) {
        throw new RangeError(
            `Expected options.startMonth to be an integer between 1 and 12, received ${String(startMonth)}.`
        );
    }
    return startMonth;
}

/**
 * Returns the start of the calendar day containing `value`, preserving its
 * `Temporal` type.
 *
 * All zoned start/end helpers select the first/last representable instant
 * in the civil period, even if visits to the period are discontinuous.
 * Time is O(1 + k) for k transitions within 24 hours of the wall boundary.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @returns The start of the day in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value.
 * @example
 * ```ts
 * import { startOfDay } from "stellar-time/calendar";
 *
 * startOfDay(Temporal.PlainDateTime.from("2026-06-17T14:35:00"));
 * // 2026-06-17T00:00:00
 * ```
 */
export function startOfDay<T extends CalendarDateInput>(value: T): Boundary<T> {
    const date = extractPlainDate(value);
    return boundary(value, date, 0, false);
}

/**
 * Returns the last representable nanosecond of the calendar day containing
 * `value`, preserving its `Temporal` type.
 *
 * For `Temporal.ZonedDateTime`, this includes the final visit to the date
 * even if another date occurred between visits.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @returns The end of the day in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value.
 * @example
 * ```ts
 * import { endOfDay } from "stellar-time/calendar";
 *
 * endOfDay(Temporal.PlainDateTime.from("2026-06-17T14:35:00"));
 * // 2026-06-17T23:59:59.999999999
 * ```
 */
export function endOfDay<T extends CalendarDateInput>(value: T): Boundary<T> {
    const date = extractPlainDate(value);
    return boundary(value, date, 0, true);
}

/**
 * Returns the start of the week containing `value`, preserving its `Temporal` type.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @param options - Optional week configuration (`weekStartsOn`, default `1` = Monday).
 * @returns The start of the week in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value or `weekStartsOn` is not a number.
 * @throws {RangeError} If `weekStartsOn` is outside `1..7` or the plain boundary is out of range.
 * @example
 * ```ts
 * import { startOfWeek } from "stellar-time/calendar";
 *
 * startOfWeek(Temporal.PlainDate.from("2026-06-17")); // 2026-06-15 (Monday)
 * ```
 */
export function startOfWeek<T extends CalendarDateInput>(
    value: T,
    options?: WeekOptions
): Boundary<T> {
    const date = extractPlainDate(value);
    const weekStartsOn = resolveWeekStartsOn(options);
    const offset = (date.dayOfWeek - weekStartsOn + 7) % 7;
    return boundary(value, date, -offset, false);
}

/**
 * Returns the end of the week containing `value`, preserving its `Temporal` type.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @param options - Optional week configuration (`weekStartsOn`, default `1` = Monday).
 * @returns The end of the week in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value or `weekStartsOn` is not a number.
 * @throws {RangeError} If `weekStartsOn` is outside `1..7` or the plain boundary is out of range.
 * @example
 * ```ts
 * import { endOfWeek } from "stellar-time/calendar";
 *
 * endOfWeek(Temporal.PlainDate.from("2026-06-17")); // 2026-06-21 (Sunday)
 * ```
 */
export function endOfWeek<T extends CalendarDateInput>(
    value: T,
    options?: WeekOptions
): Boundary<T> {
    const date = extractPlainDate(value);
    const weekStartsOn = resolveWeekStartsOn(options);
    const offset = (date.dayOfWeek - weekStartsOn + 7) % 7;
    return boundary(value, date, 6 - offset, true);
}

/**
 * Returns the first day (and start of day for time-bearing types) of the month containing `value`.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @returns The start of the month in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value.
 * @throws {RangeError} If the plain boundary is outside Temporal's range.
 * @example
 * ```ts
 * import { startOfMonth } from "stellar-time/calendar";
 *
 * startOfMonth(Temporal.PlainDate.from("2026-06-17")); // 2026-06-01
 * ```
 */
export function startOfMonth<T extends CalendarDateInput>(
    value: T
): Boundary<T> {
    const date = extractPlainDate(value);
    return monthBoundary(value, date, 0, false);
}

/**
 * Returns the last day (and end of day for time-bearing types) of the month containing `value`.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @returns The end of the month in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value.
 * @throws {RangeError} If the plain boundary is outside Temporal's range.
 * @example
 * ```ts
 * import { endOfMonth } from "stellar-time/calendar";
 *
 * endOfMonth(Temporal.PlainDate.from("2024-02-10")); // 2024-02-29
 * ```
 */
export function endOfMonth<T extends CalendarDateInput>(value: T): Boundary<T> {
    const date = extractPlainDate(value);
    return monthBoundary(value, date, 0, true);
}

function assertTwelveMonthCalendar(value: CalendarMonthInput): void {
    if (value.monthsInYear !== 12 || value.month > 12) {
        throw new RangeError(
            `Quarter calculations require a 12-month calendar year (received calendar "${value.calendarId}" with ${String(value.monthsInYear)} months in year ${String(value.year)}).`
        );
    }
}

/**
 * Returns the start of the calendar quarter containing `value`.
 *
 * Requires a 12-month calendar year (e.g., ISO 8601 / Gregorian).
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @returns The start of the quarter in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value.
 * @throws {RangeError} If the year does not have 12 months or the plain boundary is out of range.
 * @example
 * ```ts
 * import { startOfQuarter } from "stellar-time/calendar";
 *
 * startOfQuarter(Temporal.PlainDate.from("2026-05-15")); // 2026-04-01
 * ```
 */
export function startOfQuarter<T extends CalendarDateInput>(
    value: T
): Boundary<T> {
    const date = extractPlainDate(value);
    assertTwelveMonthCalendar(date);
    return monthBoundary(value, date, -((date.month - 1) % 3), false);
}

/**
 * Returns the end of the calendar quarter containing `value`.
 *
 * Requires a 12-month calendar year (e.g., ISO 8601 / Gregorian).
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @returns The end of the quarter in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value.
 * @throws {RangeError} If the year does not have 12 months or the plain boundary is out of range.
 * @example
 * ```ts
 * import { endOfQuarter } from "stellar-time/calendar";
 *
 * endOfQuarter(Temporal.PlainDate.from("2026-05-15")); // 2026-06-30
 * ```
 */
export function endOfQuarter<T extends CalendarDateInput>(
    value: T
): Boundary<T> {
    const date = extractPlainDate(value);
    assertTwelveMonthCalendar(date);
    return monthBoundary(value, date, 2 - ((date.month - 1) % 3), true);
}

/**
 * Returns the start of the calendar year containing `value`.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @returns The start of the year in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value.
 * @throws {RangeError} If the plain boundary is outside Temporal's range.
 * @example
 * ```ts
 * import { startOfYear } from "stellar-time/calendar";
 *
 * startOfYear(Temporal.PlainDate.from("2026-08-19")); // 2026-01-01
 * ```
 */
export function startOfYear<T extends CalendarDateInput>(
    value: T
): Boundary<T> {
    const date = extractPlainDate(value);
    return boundary(value, date, 1 - date.dayOfYear, false);
}

/**
 * Returns the end of the calendar year containing `value`.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @returns The end of the year in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value.
 * @throws {RangeError} If the plain boundary is outside Temporal's range.
 * @example
 * ```ts
 * import { endOfYear } from "stellar-time/calendar";
 *
 * endOfYear(Temporal.PlainDate.from("2026-08-19")); // 2026-12-31
 * ```
 */
export function endOfYear<T extends CalendarDateInput>(value: T): Boundary<T> {
    const date = extractPlainDate(value);
    return boundary(value, date, date.daysInYear - date.dayOfYear, true);
}

/**
 * Returns the 1-based calendar quarter (`1`, `2`, `3`, or `4`) for `value`.
 *
 * Requires a 12-month calendar year (e.g., ISO 8601 / Gregorian).
 *
 * @param value - A `PlainDate`, `PlainDateTime`, `ZonedDateTime`, or `PlainYearMonth`.
 * @returns `1`, `2`, `3`, or `4`.
 * @throws {TypeError} If `value` is not a supported month-bearing `Temporal` value.
 * @throws {RangeError} If `value`'s calendar year does not have 12 months (e.g., a 13-month Hebrew leap year).
 * @example
 * ```ts
 * import { quarterOfYear } from "stellar-time/calendar";
 *
 * quarterOfYear(Temporal.PlainDate.from("2026-10-01")); // 4
 * ```
 */
export function quarterOfYear(value: CalendarMonthInput): 1 | 2 | 3 | 4 {
    assertCalendarMonthInput(value);
    assertTwelveMonthCalendar(value);
    return (Math.floor((value.month - 1) / 3) + 1) as 1 | 2 | 3 | 4;
}

function assertFiscalCalendar(value: CalendarMonthInput): void {
    // A common lunisolar year does not rule out a leap month in the
    // adjacent year spanned by the fiscal period.
    if (
        ["chinese", "dangi", "hebrew"].includes(value.calendarId) ||
        value.monthsInYear !== 12
    ) {
        throw new RangeError(
            `Fiscal calculations require a consistently 12-month calendar; received "${value.calendarId}".`
        );
    }
}

function assertCalendarMonthInput(
    value: unknown
): asserts value is CalendarMonthInput {
    if (
        !isPlainDate(value) &&
        !isPlainDateTime(value) &&
        !isZonedDateTime(value) &&
        !isPlainYearMonth(value)
    ) {
        throw new TypeError(
            "Expected value to be a Temporal.PlainDate, Temporal.PlainDateTime, Temporal.ZonedDateTime, or Temporal.PlainYearMonth."
        );
    }
}

/**
 * Returns the fiscal year number containing `value`.
 *
 * When `startMonth` is `1` (January), the fiscal year equals `value.year`.
 * When `startMonth > 1` (e.g., `10` for October), the fiscal year is named
 * after the calendar year in which it ends (e.g., `2026-10-01` is in FY `2027`).
 *
 * @param value - A `PlainDate`, `PlainDateTime`, `ZonedDateTime`, or `PlainYearMonth`.
 * @param options - Optional fiscal configuration (`startMonth`, default `1`).
 * @returns The fiscal year number.
 * @throws {TypeError} If `value` is not a supported month-bearing `Temporal` value or `options` is invalid.
 * @throws {RangeError} If `startMonth` is outside `1..12` or the calendar does not always have 12 months.
 * @example
 * ```ts
 * import { fiscalYear } from "stellar-time/calendar";
 *
 * fiscalYear(Temporal.PlainDate.from("2026-10-01"), { startMonth: 10 }); // 2027
 * fiscalYear(Temporal.PlainDate.from("2026-09-30"), { startMonth: 10 }); // 2026
 * ```
 */
export function fiscalYear(
    value: CalendarMonthInput,
    options?: FiscalOptions
): number {
    assertCalendarMonthInput(value);
    assertFiscalCalendar(value);
    const startMonth = resolveFiscalStartMonth(options);
    if (startMonth === 1) {
        return value.year;
    }
    return value.month >= startMonth ? value.year + 1 : value.year;
}

/**
 * Returns the 1-based fiscal quarter (`1`, `2`, `3`, or `4`) containing `value`.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, `ZonedDateTime`, or `PlainYearMonth`.
 * @param options - Optional fiscal configuration (`startMonth`, default `1`).
 * @returns `1`, `2`, `3`, or `4`.
 * @throws {TypeError} If `value` is not a supported month-bearing `Temporal` value or `options` is invalid.
 * @throws {RangeError} If `startMonth` is outside `1..12` or the calendar does not always have 12 months.
 * @example
 * ```ts
 * import { fiscalQuarter } from "stellar-time/calendar";
 *
 * fiscalQuarter(Temporal.PlainDate.from("2026-10-01"), { startMonth: 10 }); // 1
 * fiscalQuarter(Temporal.PlainDate.from("2026-09-30"), { startMonth: 10 }); // 4
 * ```
 */
export function fiscalQuarter(
    value: CalendarMonthInput,
    options?: FiscalOptions
): 1 | 2 | 3 | 4 {
    assertCalendarMonthInput(value);
    assertFiscalCalendar(value);
    const startMonth = resolveFiscalStartMonth(options);
    const offsetMonths = (value.month - startMonth + 12) % 12;
    return (Math.floor(offsetMonths / 3) + 1) as 1 | 2 | 3 | 4;
}

/**
 * Returns the start of the fiscal year containing `value`, preserving its
 * `Temporal` type.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @param options - Optional fiscal configuration (`startMonth`, default `1`).
 * @returns The start of the fiscal year in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value or `options` is invalid.
 * @throws {RangeError} If `startMonth` is outside `1..12`, the calendar does not always have 12 months, or the plain boundary is out of range.
 * @example
 * ```ts
 * import { startOfFiscalYear } from "stellar-time/calendar";
 *
 * startOfFiscalYear(Temporal.PlainDate.from("2026-08-19"), { startMonth: 10 });
 * // 2025-10-01
 * ```
 */
export function startOfFiscalYear<T extends CalendarDateInput>(
    value: T,
    options?: FiscalOptions
): Boundary<T> {
    const date = extractPlainDate(value);
    assertFiscalCalendar(date);
    const startMonth = resolveFiscalStartMonth(options);
    return monthBoundary(
        value,
        date,
        -((date.month - startMonth + 12) % 12),
        false
    );
}

/**
 * Returns the end of the fiscal year containing `value`, preserving its
 * `Temporal` type.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @param options - Optional fiscal configuration (`startMonth`, default `1`).
 * @returns The end of the fiscal year in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value or `options` is invalid.
 * @throws {RangeError} If `startMonth` is outside `1..12`, the calendar does not always have 12 months, or the plain boundary is out of range.
 * @example
 * ```ts
 * import { endOfFiscalYear } from "stellar-time/calendar";
 *
 * endOfFiscalYear(Temporal.PlainDate.from("2026-08-19"), { startMonth: 10 });
 * // 2026-09-30
 * ```
 */
export function endOfFiscalYear<T extends CalendarDateInput>(
    value: T,
    options?: FiscalOptions
): Boundary<T> {
    const date = extractPlainDate(value);
    assertFiscalCalendar(date);
    const startMonth = resolveFiscalStartMonth(options);
    return monthBoundary(
        value,
        date,
        11 - ((date.month - startMonth + 12) % 12),
        true
    );
}

/**
 * Returns the start of the fiscal quarter containing `value`, preserving its
 * `Temporal` type.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @param options - Optional fiscal configuration (`startMonth`, default `1`).
 * @returns The start of the fiscal quarter in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value or `options` is invalid.
 * @throws {RangeError} If `startMonth` is outside `1..12`, the calendar does not always have 12 months, or the plain boundary is out of range.
 * @example
 * ```ts
 * import { startOfFiscalQuarter } from "stellar-time/calendar";
 *
 * startOfFiscalQuarter(Temporal.PlainDate.from("2026-11-15"), { startMonth: 10 });
 * // 2026-10-01
 * ```
 */
export function startOfFiscalQuarter<T extends CalendarDateInput>(
    value: T,
    options?: FiscalOptions
): Boundary<T> {
    const date = extractPlainDate(value);
    assertFiscalCalendar(date);
    const startMonth = resolveFiscalStartMonth(options);
    return monthBoundary(
        value,
        date,
        -((date.month - startMonth + 12) % 3),
        false
    );
}

/**
 * Returns the end of the fiscal quarter containing `value`, preserving its
 * `Temporal` type.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @param options - Optional fiscal configuration (`startMonth`, default `1`).
 * @returns The end of the fiscal quarter in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value or `options` is invalid.
 * @throws {RangeError} If `startMonth` is outside `1..12`, the calendar does not always have 12 months, or the plain boundary is out of range.
 * @example
 * ```ts
 * import { endOfFiscalQuarter } from "stellar-time/calendar";
 *
 * endOfFiscalQuarter(Temporal.PlainDate.from("2026-11-15"), { startMonth: 10 });
 * // 2026-12-31
 * ```
 */
export function endOfFiscalQuarter<T extends CalendarDateInput>(
    value: T,
    options?: FiscalOptions
): Boundary<T> {
    const date = extractPlainDate(value);
    assertFiscalCalendar(date);
    const startMonth = resolveFiscalStartMonth(options);
    return monthBoundary(
        value,
        date,
        2 - ((date.month - startMonth + 12) % 3),
        true
    );
}

/**
 * Returns `true` if `value` falls on a configured weekend day.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @param options - Optional weekend day configuration (defaults to `[6, 7]` for Saturday and Sunday).
 * @returns `true` if `value.dayOfWeek` is in `weekendDays`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value or `weekendDays` is not an array of numbers.
 * @throws {RangeError} If any entry in `weekendDays` is outside `1..7`.
 * @example
 * ```ts
 * import { isWeekend } from "stellar-time/calendar";
 *
 * isWeekend(Temporal.PlainDate.from("2026-06-13")); // true (Saturday)
 * ```
 */
export function isWeekend(
    value: CalendarDateInput,
    options?: WeekendOptions
): boolean {
    const date = extractPlainDate(value);
    assertOptionsObject(options);
    const { weekendDays = DEFAULT_WEEKEND_DAYS } = options ?? {};
    if (!Array.isArray(weekendDays)) {
        throw new TypeError("Expected options.weekendDays to be an array.");
    }
    for (const day of weekendDays) {
        assertDayOfWeek(day, "options.weekendDays[]");
    }
    return weekendDays.includes(date.dayOfWeek as DayOfWeek);
}

/**
 * Week conventions of a locale, as reported by `Intl.Locale` week info.
 */
export interface LocaleWeekSettings {
    /** First day of the week, usable as `weekStartsOn`. */
    readonly firstDay: DayOfWeek;
    /** Ascending weekend days, usable as `weekendDays`. */
    readonly weekend: readonly DayOfWeek[];
}

interface WeekInfoLocale {
    getWeekInfo?: () => unknown;
    weekInfo?: unknown;
}

/**
 * Reads a locale's first day of week and weekend days from the runtime's
 * CLDR data. ECMA-402 does not expose minimum days in the first week, so
 * none is returned. Results can change with runtime ICU updates. O(1).
 *
 * @param locale - BCP 47 locale tag. A `-u-fw-` extension overrides `firstDay`.
 * @returns Frozen settings with a frozen `weekend` array.
 * @throws {TypeError} If `locale` is not a string or week days are not numbers.
 * @throws {RangeError} If `locale` is not a valid locale tag or week days are
 * outside `1..7`.
 * @throws {Error} If the runtime lacks `Intl.Locale` week info.
 * @example
 * ```ts
 * import { localeWeekSettings, startOfWeek } from "stellar-time/calendar";
 *
 * const { firstDay } = localeWeekSettings("en-US"); // 7 (Sunday)
 * startOfWeek(Temporal.PlainDate.from("2026-06-17"), { weekStartsOn: firstDay }).toString(); // "2026-06-14"
 * ```
 */
export function localeWeekSettings(locale: string): LocaleWeekSettings {
    assertString(locale, "locale");
    const tag = new Intl.Locale(locale) as Intl.Locale & WeekInfoLocale;
    const info =
        typeof tag.getWeekInfo === "function"
            ? tag.getWeekInfo()
            : tag.weekInfo;
    if (typeof info !== "object" || info === null) {
        throw new Error(
            "Intl.Locale week info is unavailable in this runtime; pass weekStartsOn and weekendDays explicitly."
        );
    }
    const { firstDay, weekend } = info as {
        firstDay?: unknown;
        weekend?: unknown;
    };
    assertDayOfWeek(firstDay, "weekInfo.firstDay");
    if (!Array.isArray(weekend)) {
        throw new RangeError("Expected weekInfo.weekend to be an array.");
    }
    const days: DayOfWeek[] = [];
    for (const day of weekend as unknown[]) {
        assertDayOfWeek(day, "weekInfo.weekend[]");
        days.push(day);
    }
    return Object.freeze({
        firstDay,
        weekend: Object.freeze(days.sort((a, b) => a - b)),
    });
}

/**
 * Returns `true` if `value` represents a leap year.
 *
 * Accepts an integer ISO Gregorian year or any year-bearing `Temporal` value
 * (`PlainDate`, `PlainDateTime`, `ZonedDateTime`, `PlainYearMonth`).
 *
 * @param value - An integer year or a year-bearing `Temporal` value.
 * @returns `true` if the year is a leap year.
 * @throws {TypeError} If `value` is neither a number nor a supported `Temporal` value.
 * @throws {RangeError} If a numeric year is not a safe integer.
 * @example
 * ```ts
 * import { isLeapYear } from "stellar-time/calendar";
 *
 * isLeapYear(2024); // true
 * isLeapYear(2026); // false
 * ```
 */
export function isLeapYear(value: number | CalendarMonthInput): boolean {
    if (typeof value === "number") {
        if (!Number.isSafeInteger(value)) {
            throw new RangeError(
                `Expected year to be a safe integer, received ${String(value)}.`
            );
        }
        return (value % 4 === 0 && value % 100 !== 0) || value % 400 === 0;
    }
    if (
        isPlainDate(value) ||
        isPlainDateTime(value) ||
        isZonedDateTime(value) ||
        isPlainYearMonth(value)
    ) {
        return value.inLeapYear;
    }
    throw new TypeError(
        "Expected value to be an integer year or a Temporal.PlainDate, Temporal.PlainDateTime, Temporal.ZonedDateTime, or Temporal.PlainYearMonth."
    );
}

/**
 * Lazily yields every `Temporal.PlainDate` from `start` through `end` inclusive.
 *
 * Time complexity: O(1) per step, O(1) space.
 *
 * @param start - Inclusive start date.
 * @param end - Inclusive end date.
 * @returns A generator yielding each `Temporal.PlainDate` in `[start, end]`.
 * @throws {TypeError} If `start` or `end` is not a `Temporal.PlainDate`.
 * @throws {RangeError} If calendars differ or `start` is after `end`.
 * @example
 * ```ts
 * import { eachDayOfInterval } from "stellar-time/calendar";
 *
 * const days = Array.from(
 *     eachDayOfInterval(
 *         Temporal.PlainDate.from("2026-06-01"),
 *         Temporal.PlainDate.from("2026-06-03")
 *     )
 * );
 * ```
 */
export function eachDayOfInterval(
    start: Temporal.PlainDate,
    end: Temporal.PlainDate
): Generator<Temporal.PlainDate, void, undefined> {
    assertPlainDate(start, "start");
    assertPlainDate(end, "end");
    if (start.calendarId !== end.calendarId) {
        throw new RangeError(
            "Expected start and end to use the same calendar."
        );
    }
    if (Temporal.PlainDate.compare(start, end) > 0) {
        throw new RangeError("Expected start to be on or before end.");
    }
    return (function* iterateDays(): Generator<
        Temporal.PlainDate,
        void,
        undefined
    > {
        let current = start;
        while (true) {
            yield current;
            if (Temporal.PlainDate.compare(current, end) === 0) return;
            current = current.add({ days: 1 });
        }
    })();
}

/**
 * Lazily yields every `Temporal.PlainDate` in `yearMonth` from day 1 through the last day of the month.
 *
 * Time complexity: O(1) per step, O(1) space.
 *
 * @param yearMonth - Target `Temporal.PlainYearMonth`.
 * @returns A generator yielding each `Temporal.PlainDate` of the month.
 * @throws {TypeError} If `yearMonth` is not a `Temporal.PlainYearMonth`.
 * @throws {RangeError} If the full month is outside Temporal's date range.
 * @example
 * ```ts
 * import { eachDayOfMonth } from "stellar-time/calendar";
 *
 * const days = Array.from(eachDayOfMonth(Temporal.PlainYearMonth.from("2026-02")));
 * ```
 */
export function eachDayOfMonth(
    yearMonth: Temporal.PlainYearMonth
): Generator<Temporal.PlainDate, void, undefined> {
    assertPlainYearMonth(yearMonth, "yearMonth");
    const firstDay = yearMonth.toPlainDate({ day: 1 });
    const lastDay = yearMonth.toPlainDate({ day: yearMonth.daysInMonth });
    return eachDayOfInterval(firstDay, lastDay);
}

/**
 * Builds a 2D calendar grid (array of 7-day week rows) for `yearMonth`,
 * including leading and trailing dates from adjacent months for date-picker UIs.
 *
 * Time complexity: O(rows * 7).
 *
 * @param yearMonth - Target `Temporal.PlainYearMonth`.
 * @param options - Optional `weekStartsOn` (default `1` = Monday) and `fixedWeeks` (default `false`; `true` always produces 6 rows).
 * @returns An array of week rows, each containing 7 `Temporal.PlainDate` entries.
 * @throws {TypeError} If `yearMonth`, `options`, `weekStartsOn` or `fixedWeeks` has the wrong type.
 * @throws {RangeError} If `weekStartsOn` is outside `1..7` or the grid is outside Temporal's date range.
 * @example
 * ```ts
 * import { monthGrid } from "stellar-time/calendar";
 *
 * const weeks = monthGrid(Temporal.PlainYearMonth.from("2026-06"), {
 *     weekStartsOn: 7,
 *     fixedWeeks: true,
 * });
 * ```
 */
export function monthGrid(
    yearMonth: Temporal.PlainYearMonth,
    options?: MonthGridOptions
): Temporal.PlainDate[][] {
    assertPlainYearMonth(yearMonth, "yearMonth");
    const weekStartsOn = resolveWeekStartsOn(options);
    const { fixedWeeks = false } = options ?? {};
    assertBoolean(fixedWeeks, "options.fixedWeeks");

    const firstOfMonth = yearMonth.toPlainDate({ day: 1 });
    const lastOfMonth = yearMonth.toPlainDate({ day: yearMonth.daysInMonth });

    const gridStart = startOfWeek(firstOfMonth, { weekStartsOn });
    const naturalEnd = endOfWeek(lastOfMonth, { weekStartsOn });

    const totalNaturalDays = gridStart.until(naturalEnd).days + 1;
    const rowCount = fixedWeeks ? 6 : totalNaturalDays / 7;

    const rows: Temporal.PlainDate[][] = [];
    let cursor = gridStart;
    for (let r = 0; r < rowCount; r += 1) {
        const week: Temporal.PlainDate[] = [];
        for (let d = 0; d < 7; d += 1) {
            week.push(cursor);
            if (d < 6 || r + 1 < rowCount) cursor = cursor.add({ days: 1 });
        }
        rows.push(week);
    }
    return rows;
}
