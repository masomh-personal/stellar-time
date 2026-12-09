import {
    assertBoolean,
    assertDayOfWeek,
    assertOptionsObject,
    assertPlainDate,
    assertPlainYearMonth,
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
 * Options for fiscal calendar calculations.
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

function toBoundaryStart<T extends CalendarDateInput>(
    original: T,
    targetDate: Temporal.PlainDate
): T {
    if (isPlainDate(original)) {
        return targetDate as T;
    }
    if (isPlainDateTime(original)) {
        return targetDate.toPlainDateTime({
            hour: 0,
            minute: 0,
            second: 0,
            millisecond: 0,
            microsecond: 0,
            nanosecond: 0,
        }) as T;
    }
    return targetDate.toZonedDateTime({ timeZone: original.timeZoneId }) as T;
}

function toBoundaryEnd<T extends CalendarDateInput>(
    original: T,
    targetDate: Temporal.PlainDate
): T {
    if (isPlainDate(original)) {
        return targetDate as T;
    }
    if (isPlainDateTime(original)) {
        return targetDate.toPlainDateTime({
            hour: 23,
            minute: 59,
            second: 59,
            millisecond: 999,
            microsecond: 999,
            nanosecond: 999,
        }) as T;
    }
    const nextDayStart = targetDate
        .add({ days: 1 })
        .toZonedDateTime({ timeZone: original.timeZoneId });
    return nextDayStart.subtract({ nanoseconds: 1 }) as T;
}

function resolveWeekStartsOn(options?: WeekOptions): DayOfWeek {
    assertOptionsObject(options);
    const weekStartsOn = options?.weekStartsOn ?? 1;
    assertDayOfWeek(weekStartsOn, "options.weekStartsOn");
    return weekStartsOn;
}

function resolveFiscalStartMonth(options?: FiscalOptions): number {
    assertOptionsObject(options);
    const startMonth = options?.startMonth ?? 1;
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
 * For `Temporal.ZonedDateTime`, this is DST-safe even when `00:00` is skipped
 * due to a midnight spring-forward transition.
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
export function startOfDay<T extends CalendarDateInput>(value: T): T {
    const date = extractPlainDate(value);
    return toBoundaryStart(value, date);
}

/**
 * Returns the last representable nanosecond of the calendar day containing
 * `value`, preserving its `Temporal` type.
 *
 * For `Temporal.ZonedDateTime`, this computes the exact nanosecond before the
 * next day's `startOfDay()`, guaranteeing exactness on 23-hour, 25-hour, and
 * midnight-transition DST days.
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
export function endOfDay<T extends CalendarDateInput>(value: T): T {
    const date = extractPlainDate(value);
    return toBoundaryEnd(value, date);
}

/**
 * Returns the start of the week containing `value`, preserving its `Temporal` type.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @param options - Optional week configuration (`weekStartsOn`, default `1` = Monday).
 * @returns The start of the week in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value or `weekStartsOn` is not a number.
 * @throws {RangeError} If `weekStartsOn` is outside `1..7`.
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
): T {
    const date = extractPlainDate(value);
    const weekStartsOn = resolveWeekStartsOn(options);
    const offset = (date.dayOfWeek - weekStartsOn + 7) % 7;
    const target = date.subtract({ days: offset });
    return toBoundaryStart(value, target);
}

/**
 * Returns the end of the week containing `value`, preserving its `Temporal` type.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @param options - Optional week configuration (`weekStartsOn`, default `1` = Monday).
 * @returns The end of the week in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value or `weekStartsOn` is not a number.
 * @throws {RangeError} If `weekStartsOn` is outside `1..7`.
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
): T {
    const date = extractPlainDate(value);
    const weekStartsOn = resolveWeekStartsOn(options);
    const offset = (date.dayOfWeek - weekStartsOn + 7) % 7;
    const target = date.add({ days: 6 - offset });
    return toBoundaryEnd(value, target);
}

/**
 * Returns the first day (and start of day for time-bearing types) of the month containing `value`.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @returns The start of the month in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value.
 * @example
 * ```ts
 * import { startOfMonth } from "stellar-time/calendar";
 *
 * startOfMonth(Temporal.PlainDate.from("2026-06-17")); // 2026-06-01
 * ```
 */
export function startOfMonth<T extends CalendarDateInput>(value: T): T {
    const date = extractPlainDate(value);
    const target = date.with({ day: 1 });
    return toBoundaryStart(value, target);
}

/**
 * Returns the last day (and end of day for time-bearing types) of the month containing `value`.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @returns The end of the month in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value.
 * @example
 * ```ts
 * import { endOfMonth } from "stellar-time/calendar";
 *
 * endOfMonth(Temporal.PlainDate.from("2024-02-10")); // 2024-02-29
 * ```
 */
export function endOfMonth<T extends CalendarDateInput>(value: T): T {
    const date = extractPlainDate(value);
    const target = date.with({ day: date.daysInMonth });
    return toBoundaryEnd(value, target);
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
 * @throws {RangeError} If `value`'s calendar year does not have 12 months (e.g., a 13-month Hebrew leap year).
 * @example
 * ```ts
 * import { startOfQuarter } from "stellar-time/calendar";
 *
 * startOfQuarter(Temporal.PlainDate.from("2026-05-15")); // 2026-04-01
 * ```
 */
export function startOfQuarter<T extends CalendarDateInput>(value: T): T {
    const date = extractPlainDate(value);
    assertTwelveMonthCalendar(date);
    const firstMonth = Math.floor((date.month - 1) / 3) * 3 + 1;
    const target = date.with({ month: firstMonth, day: 1 });
    return toBoundaryStart(value, target);
}

/**
 * Returns the end of the calendar quarter containing `value`.
 *
 * Requires a 12-month calendar year (e.g., ISO 8601 / Gregorian).
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @returns The end of the quarter in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value.
 * @throws {RangeError} If `value`'s calendar year does not have 12 months (e.g., a 13-month Hebrew leap year).
 * @example
 * ```ts
 * import { endOfQuarter } from "stellar-time/calendar";
 *
 * endOfQuarter(Temporal.PlainDate.from("2026-05-15")); // 2026-06-30
 * ```
 */
export function endOfQuarter<T extends CalendarDateInput>(value: T): T {
    const date = extractPlainDate(value);
    assertTwelveMonthCalendar(date);
    const lastMonth = Math.floor((date.month - 1) / 3) * 3 + 3;
    const monthStart = date.with({ month: lastMonth, day: 1 });
    const target = monthStart.with({ day: monthStart.daysInMonth });
    return toBoundaryEnd(value, target);
}

/**
 * Returns the start of the calendar year containing `value`.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @returns The start of the year in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value.
 * @example
 * ```ts
 * import { startOfYear } from "stellar-time/calendar";
 *
 * startOfYear(Temporal.PlainDate.from("2026-08-19")); // 2026-01-01
 * ```
 */
export function startOfYear<T extends CalendarDateInput>(value: T): T {
    const date = extractPlainDate(value);
    const target = date.with({ month: 1, day: 1 });
    return toBoundaryStart(value, target);
}

/**
 * Returns the end of the calendar year containing `value`.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @returns The end of the year in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value.
 * @example
 * ```ts
 * import { endOfYear } from "stellar-time/calendar";
 *
 * endOfYear(Temporal.PlainDate.from("2026-08-19")); // 2026-12-31
 * ```
 */
export function endOfYear<T extends CalendarDateInput>(value: T): T {
    const date = extractPlainDate(value);
    const lastMonth = date.with({ month: date.monthsInYear, day: 1 });
    const target = lastMonth.with({ day: lastMonth.daysInMonth });
    return toBoundaryEnd(value, target);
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
    assertTwelveMonthCalendar(value);
    return (Math.floor((value.month - 1) / 3) + 1) as 1 | 2 | 3 | 4;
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
 * @throws {RangeError} If `startMonth` is outside `1..12` or `value`'s calendar year does not have 12 months.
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
    assertTwelveMonthCalendar(value);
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
 * @throws {RangeError} If `startMonth` is outside `1..12` or `value`'s calendar year does not have 12 months.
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
    assertTwelveMonthCalendar(value);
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
 * @throws {RangeError} If `startMonth` is outside `1..12` or `value`'s calendar year does not have 12 months.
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
): T {
    const date = extractPlainDate(value);
    assertTwelveMonthCalendar(date);
    const startMonth = resolveFiscalStartMonth(options);
    const fyStartYear = date.month >= startMonth ? date.year : date.year - 1;
    const target = date.with({ year: fyStartYear, month: startMonth, day: 1 });
    return toBoundaryStart(value, target);
}

/**
 * Returns the end of the fiscal year containing `value`, preserving its
 * `Temporal` type.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @param options - Optional fiscal configuration (`startMonth`, default `1`).
 * @returns The end of the fiscal year in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value or `options` is invalid.
 * @throws {RangeError} If `startMonth` is outside `1..12` or `value`'s calendar year does not have 12 months.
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
): T {
    const date = extractPlainDate(value);
    assertTwelveMonthCalendar(date);
    const startMonth = resolveFiscalStartMonth(options);
    const fyStartYear = date.month >= startMonth ? date.year : date.year - 1;
    const fyStart = date.with({ year: fyStartYear, month: startMonth, day: 1 });
    const target = fyStart.add({ years: 1 }).subtract({ days: 1 });
    return toBoundaryEnd(value, target);
}

/**
 * Returns the start of the fiscal quarter containing `value`, preserving its
 * `Temporal` type.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @param options - Optional fiscal configuration (`startMonth`, default `1`).
 * @returns The start of the fiscal quarter in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value or `options` is invalid.
 * @throws {RangeError} If `startMonth` is outside `1..12` or `value`'s calendar year does not have 12 months.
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
): T {
    const date = extractPlainDate(value);
    assertTwelveMonthCalendar(date);
    const startMonth = resolveFiscalStartMonth(options);
    const fyStartYear = date.month >= startMonth ? date.year : date.year - 1;
    const fyStart = date.with({ year: fyStartYear, month: startMonth, day: 1 });
    const offsetMonths = (date.month - startMonth + 12) % 12;
    const qStartMonths = Math.floor(offsetMonths / 3) * 3;
    const target = fyStart.add({ months: qStartMonths });
    return toBoundaryStart(value, target);
}

/**
 * Returns the end of the fiscal quarter containing `value`, preserving its
 * `Temporal` type.
 *
 * @param value - A `PlainDate`, `PlainDateTime`, or `ZonedDateTime`.
 * @param options - Optional fiscal configuration (`startMonth`, default `1`).
 * @returns The end of the fiscal quarter in the same `Temporal` type as `value`.
 * @throws {TypeError} If `value` is not a date-bearing `Temporal` value or `options` is invalid.
 * @throws {RangeError} If `startMonth` is outside `1..12` or `value`'s calendar year does not have 12 months.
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
): T {
    const date = extractPlainDate(value);
    assertTwelveMonthCalendar(date);
    const startMonth = resolveFiscalStartMonth(options);
    const fyStartYear = date.month >= startMonth ? date.year : date.year - 1;
    const fyStart = date.with({ year: fyStartYear, month: startMonth, day: 1 });
    const offsetMonths = (date.month - startMonth + 12) % 12;
    const qStartMonths = Math.floor(offsetMonths / 3) * 3;
    const target = fyStart
        .add({ months: qStartMonths + 3 })
        .subtract({ days: 1 });
    return toBoundaryEnd(value, target);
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
    const weekendDays = options?.weekendDays ?? DEFAULT_WEEKEND_DAYS;
    if (!Array.isArray(weekendDays)) {
        throw new TypeError("Expected options.weekendDays to be an array.");
    }
    for (const day of weekendDays) {
        assertDayOfWeek(day, "options.weekendDays[]");
    }
    return weekendDays.includes(date.dayOfWeek as DayOfWeek);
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
 * @throws {RangeError} If `value` is a non-integer or non-finite number.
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
 * @throws {RangeError} If `start` is after `end`.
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
    if (Temporal.PlainDate.compare(start, end) > 0) {
        throw new RangeError("Expected start to be on or before end.");
    }
    return (function* iterateDays(): Generator<
        Temporal.PlainDate,
        void,
        undefined
    > {
        let current = start;
        while (Temporal.PlainDate.compare(current, end) <= 0) {
            yield current;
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
 * @throws {TypeError} If `yearMonth` is not a `Temporal.PlainYearMonth` or `weekStartsOn` is not a number.
 * @throws {RangeError} If `weekStartsOn` is outside `1..7`.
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
    const fixedWeeks = options?.fixedWeeks ?? false;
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
            cursor = cursor.add({ days: 1 });
        }
        rows.push(week);
    }
    return rows;
}
