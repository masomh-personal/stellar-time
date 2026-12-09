import {
    assertIterable,
    isDuration,
    isInstant,
    isPlainDate,
    isPlainDateTime,
    isPlainTime,
    isPlainYearMonth,
    isZonedDateTime,
} from "./internal/validation.js";

/**
 * Union of all `Temporal` types supported by comparison helpers.
 */
export type TemporalComparable =
    | Temporal.Instant
    | Temporal.ZonedDateTime
    | Temporal.PlainDate
    | Temporal.PlainDateTime
    | Temporal.PlainTime
    | Temporal.PlainYearMonth
    | Temporal.Duration;

/**
 * Union of `Temporal` types that carry a full calendar date (year, month, day).
 */
export type TemporalDateLike =
    | Temporal.PlainDate
    | Temporal.PlainDateTime
    | Temporal.ZonedDateTime;

/**
 * Union of `Temporal` types that carry a calendar year and month.
 */
export type TemporalMonthLike = TemporalDateLike | Temporal.PlainYearMonth;

/**
 * Interval endpoint inclusivity for {@link isBetween}.
 */
export type Inclusivity = "[]" | "[)" | "(]" | "()";

/**
 * Three-way comparison result compatible with `stellar-ds/compare`'s `Comparator<T>`.
 */
export type CompareResult = -1 | 0 | 1;

function normalizeCompare(result: number): CompareResult {
    if (result < 0) {
        return -1;
    }
    if (result > 0) {
        return 1;
    }
    return 0;
}

function getDateKind(value: unknown): string | null {
    if (isPlainDate(value)) {
        return "PlainDate";
    }
    if (isPlainDateTime(value)) {
        return "PlainDateTime";
    }
    if (isZonedDateTime(value)) {
        return "ZonedDateTime";
    }
    return null;
}

function getMonthKind(value: unknown): string | null {
    const dateKind = getDateKind(value);
    if (dateKind !== null) {
        return dateKind;
    }
    if (isPlainYearMonth(value)) {
        return "PlainYearMonth";
    }
    return null;
}

/**
 * Compares two `Temporal` values of the same type and returns `-1`, `0`, or `1`.
 *
 * Compatible with `Array.prototype.sort` and `stellar-ds/compare`'s `Comparator<T>`.
 *
 * @param a - First `Temporal` value.
 * @param b - Second `Temporal` value of the same type as `a`.
 * @returns `-1` if `a < b`, `0` if `a === b`, or `1` if `a > b`.
 * @throws {TypeError} If either argument is not a supported `Temporal` value or if `a` and `b` have different types.
 * @throws {RangeError} If comparing `Temporal.Duration` values that contain calendar units requiring a `relativeTo` reference.
 * @example
 * ```ts
 * import { compareTemporal } from "stellar-time/compare";
 *
 * const a = Temporal.PlainDate.from("2026-01-01");
 * const b = Temporal.PlainDate.from("2026-01-02");
 * compareTemporal(a, b); // -1
 * ```
 */
export function compareTemporal<T extends TemporalComparable>(
    a: T,
    b: T
): CompareResult {
    if (isInstant(a)) {
        if (!isInstant(b)) {
            throw new TypeError(
                "Cannot compare Temporal.Instant with a different type."
            );
        }
        return normalizeCompare(Temporal.Instant.compare(a, b));
    }
    if (isZonedDateTime(a)) {
        if (!isZonedDateTime(b)) {
            throw new TypeError(
                "Cannot compare Temporal.ZonedDateTime with a different type."
            );
        }
        return normalizeCompare(Temporal.ZonedDateTime.compare(a, b));
    }
    if (isPlainDate(a)) {
        if (!isPlainDate(b)) {
            throw new TypeError(
                "Cannot compare Temporal.PlainDate with a different type."
            );
        }
        return normalizeCompare(Temporal.PlainDate.compare(a, b));
    }
    if (isPlainDateTime(a)) {
        if (!isPlainDateTime(b)) {
            throw new TypeError(
                "Cannot compare Temporal.PlainDateTime with a different type."
            );
        }
        return normalizeCompare(Temporal.PlainDateTime.compare(a, b));
    }
    if (isPlainTime(a)) {
        if (!isPlainTime(b)) {
            throw new TypeError(
                "Cannot compare Temporal.PlainTime with a different type."
            );
        }
        return normalizeCompare(Temporal.PlainTime.compare(a, b));
    }
    if (isPlainYearMonth(a)) {
        if (!isPlainYearMonth(b)) {
            throw new TypeError(
                "Cannot compare Temporal.PlainYearMonth with a different type."
            );
        }
        return normalizeCompare(Temporal.PlainYearMonth.compare(a, b));
    }
    if (isDuration(a)) {
        if (!isDuration(b)) {
            throw new TypeError(
                "Cannot compare Temporal.Duration with a different type."
            );
        }
        return normalizeCompare(Temporal.Duration.compare(a, b));
    }
    throw new TypeError(
        "Expected comparable Temporal values (Instant, ZonedDateTime, PlainDate, PlainDateTime, PlainTime, PlainYearMonth, or Duration)."
    );
}

/**
 * Returns `true` if `a` is strictly before `b`.
 *
 * @param a - First `Temporal` value.
 * @param b - Second `Temporal` value of the same type.
 * @returns `true` when `compareTemporal(a, b) < 0`.
 * @throws {TypeError} If arguments are not matching supported `Temporal` values.
 * @example
 * ```ts
 * import { isBefore } from "stellar-time/compare";
 *
 * isBefore(
 *     Temporal.PlainDate.from("2026-01-01"),
 *     Temporal.PlainDate.from("2026-01-02")
 * ); // true
 * ```
 */
export function isBefore<T extends TemporalComparable>(a: T, b: T): boolean {
    return compareTemporal(a, b) < 0;
}

/**
 * Returns `true` if `a` is strictly after `b`.
 *
 * @param a - First `Temporal` value.
 * @param b - Second `Temporal` value of the same type.
 * @returns `true` when `compareTemporal(a, b) > 0`.
 * @throws {TypeError} If arguments are not matching supported `Temporal` values.
 * @example
 * ```ts
 * import { isAfter } from "stellar-time/compare";
 *
 * isAfter(
 *     Temporal.PlainDate.from("2026-01-02"),
 *     Temporal.PlainDate.from("2026-01-01")
 * ); // true
 * ```
 */
export function isAfter<T extends TemporalComparable>(a: T, b: T): boolean {
    return compareTemporal(a, b) > 0;
}

/**
 * Returns `true` if `a` and `b` are equal according to `compareTemporal`.
 *
 * @param a - First `Temporal` value.
 * @param b - Second `Temporal` value of the same type.
 * @returns `true` when `compareTemporal(a, b) === 0`.
 * @throws {TypeError} If arguments are not matching supported `Temporal` values.
 * @example
 * ```ts
 * import { isEqual } from "stellar-time/compare";
 *
 * isEqual(
 *     Temporal.PlainTime.from("09:30:00"),
 *     Temporal.PlainTime.from("09:30")
 * ); // true
 * ```
 */
export function isEqual<T extends TemporalComparable>(a: T, b: T): boolean {
    return compareTemporal(a, b) === 0;
}

/**
 * Returns `true` if `a` and `b` fall on the same calendar year, month, and day.
 *
 * @param a - First date-bearing `Temporal` value.
 * @param b - Second date-bearing `Temporal` value of the same type.
 * @returns `true` if `a` and `b` have the same `year`, `month`, and `day`.
 * @throws {TypeError} If arguments are not matching `PlainDate`, `PlainDateTime`, or `ZonedDateTime` instances.
 * @example
 * ```ts
 * import { isSameDay } from "stellar-time/compare";
 *
 * isSameDay(
 *     Temporal.PlainDateTime.from("2026-06-15T08:00"),
 *     Temporal.PlainDateTime.from("2026-06-15T23:59")
 * ); // true
 * ```
 */
export function isSameDay<T extends TemporalDateLike>(a: T, b: T): boolean {
    const kindA = getDateKind(a);
    const kindB = getDateKind(b);
    if (kindA === null || kindB === null) {
        throw new TypeError(
            "Expected PlainDate, PlainDateTime, or ZonedDateTime values."
        );
    }
    if (kindA !== kindB) {
        throw new TypeError(
            `Cannot compare Temporal.${kindA} with Temporal.${kindB}.`
        );
    }
    return (
        a.calendarId === b.calendarId &&
        a.year === b.year &&
        a.month === b.month &&
        a.day === b.day
    );
}

/**
 * Returns `true` if `a` and `b` fall in the same calendar year and month.
 *
 * @param a - First month-bearing `Temporal` value.
 * @param b - Second month-bearing `Temporal` value of the same type.
 * @returns `true` if `a` and `b` have the same `year` and `month`.
 * @throws {TypeError} If arguments are not matching `PlainDate`, `PlainDateTime`, `ZonedDateTime`, or `PlainYearMonth` instances.
 * @example
 * ```ts
 * import { isSameMonth } from "stellar-time/compare";
 *
 * isSameMonth(
 *     Temporal.PlainDate.from("2026-06-01"),
 *     Temporal.PlainDate.from("2026-06-30")
 * ); // true
 * ```
 */
export function isSameMonth<T extends TemporalMonthLike>(a: T, b: T): boolean {
    const kindA = getMonthKind(a);
    const kindB = getMonthKind(b);
    if (kindA === null || kindB === null) {
        throw new TypeError(
            "Expected PlainDate, PlainDateTime, ZonedDateTime, or PlainYearMonth values."
        );
    }
    if (kindA !== kindB) {
        throw new TypeError(
            `Cannot compare Temporal.${kindA} with Temporal.${kindB}.`
        );
    }
    return (
        a.calendarId === b.calendarId &&
        a.year === b.year &&
        a.month === b.month
    );
}

/**
 * Returns `true` if `a` and `b` fall in the same calendar year.
 *
 * @param a - First year-bearing `Temporal` value.
 * @param b - Second year-bearing `Temporal` value of the same type.
 * @returns `true` if `a.year === b.year`.
 * @throws {TypeError} If arguments are not matching `PlainDate`, `PlainDateTime`, `ZonedDateTime`, or `PlainYearMonth` instances.
 * @example
 * ```ts
 * import { isSameYear } from "stellar-time/compare";
 *
 * isSameYear(
 *     Temporal.PlainDate.from("2026-01-01"),
 *     Temporal.PlainDate.from("2026-12-31")
 * ); // true
 * ```
 */
export function isSameYear<T extends TemporalMonthLike>(a: T, b: T): boolean {
    const kindA = getMonthKind(a);
    const kindB = getMonthKind(b);
    if (kindA === null || kindB === null) {
        throw new TypeError(
            "Expected PlainDate, PlainDateTime, ZonedDateTime, or PlainYearMonth values."
        );
    }
    if (kindA !== kindB) {
        throw new TypeError(
            `Cannot compare Temporal.${kindA} with Temporal.${kindB}.`
        );
    }
    return a.calendarId === b.calendarId && a.year === b.year;
}

/**
 * Returns `true` if `value` lies between `start` and `end` according to `inclusivity`.
 *
 * @param value - The value to test.
 * @param start - Lower bound of the range.
 * @param end - Upper bound of the range.
 * @param inclusivity - Boundary inclusivity (`"[]"`, `"[)"`, `"(]"`, or `"()"`). Defaults to `"[]"`.
 * @returns `true` if `value` falls within the specified bounds.
 * @throws {TypeError} If arguments are not matching supported `Temporal` values.
 * @throws {RangeError} If `start > end` or `inclusivity` is not one of `"[]"`, `"[)"`, `"(]"`, `"()"`.
 * @example
 * ```ts
 * import { isBetween } from "stellar-time/compare";
 *
 * const d = Temporal.PlainDate.from("2026-06-15");
 * isBetween(
 *     d,
 *     Temporal.PlainDate.from("2026-06-01"),
 *     Temporal.PlainDate.from("2026-06-30"),
 *     "[)"
 * ); // true
 * ```
 */
export function isBetween<T extends TemporalComparable>(
    value: T,
    start: T,
    end: T,
    inclusivity: Inclusivity = "[]"
): boolean {
    if (typeof inclusivity !== "string") {
        throw new TypeError("Expected inclusivity to be a string.");
    }
    if (
        inclusivity !== "[]" &&
        inclusivity !== "[)" &&
        inclusivity !== "(]" &&
        inclusivity !== "()"
    ) {
        throw new RangeError(
            `Invalid inclusivity "${String(inclusivity)}". Expected "[]", "[)", "(]", or "()".`
        );
    }
    if (compareTemporal(start, end) > 0) {
        throw new RangeError("Expected start to be less than or equal to end.");
    }
    const cmpStart = compareTemporal(value, start);
    const cmpEnd = compareTemporal(value, end);
    const lowerOk = inclusivity[0] === "[" ? cmpStart >= 0 : cmpStart > 0;
    const upperOk = inclusivity[1] === "]" ? cmpEnd <= 0 : cmpEnd < 0;
    return lowerOk && upperOk;
}

/**
 * Returns the minimum value from a non-empty iterable of `Temporal` values.
 *
 * Time complexity: O(n).
 *
 * @param values - Non-empty iterable of comparable `Temporal` values of the same type.
 * @returns The smallest value.
 * @throws {TypeError} If `values` is not iterable or contains invalid/mismatched `Temporal` values.
 * @throws {RangeError} If `values` is empty.
 * @example
 * ```ts
 * import { min } from "stellar-time/compare";
 *
 * const earliest = min([
 *     Temporal.PlainDate.from("2026-06-15"),
 *     Temporal.PlainDate.from("2026-01-01"),
 * ]);
 * ```
 */
export function min<T extends TemporalComparable>(values: Iterable<T>): T {
    assertIterable<T>(values, "values");
    let best: T | undefined;
    let hasValue = false;
    for (const item of values) {
        if (!hasValue) {
            compareTemporal(item, item);
            best = item;
            hasValue = true;
        } else if (compareTemporal(item, best as T) < 0) {
            best = item;
        }
    }
    if (!hasValue) {
        throw new RangeError("Expected values to be non-empty.");
    }
    return best as T;
}

/**
 * Returns the maximum value from a non-empty iterable of `Temporal` values.
 *
 * Time complexity: O(n).
 *
 * @param values - Non-empty iterable of comparable `Temporal` values of the same type.
 * @returns The largest value.
 * @throws {TypeError} If `values` is not iterable or contains invalid/mismatched `Temporal` values.
 * @throws {RangeError} If `values` is empty.
 * @example
 * ```ts
 * import { max } from "stellar-time/compare";
 *
 * const latest = max([
 *     Temporal.PlainDate.from("2026-06-15"),
 *     Temporal.PlainDate.from("2026-01-01"),
 * ]);
 * ```
 */
export function max<T extends TemporalComparable>(values: Iterable<T>): T {
    assertIterable<T>(values, "values");
    let best: T | undefined;
    let hasValue = false;
    for (const item of values) {
        if (!hasValue) {
            compareTemporal(item, item);
            best = item;
            hasValue = true;
        } else if (compareTemporal(item, best as T) > 0) {
            best = item;
        }
    }
    if (!hasValue) {
        throw new RangeError("Expected values to be non-empty.");
    }
    return best as T;
}

/**
 * Clamps `value` to the inclusive range `[minValue, maxValue]`.
 *
 * @param value - Value to clamp.
 * @param minValue - Lower bound.
 * @param maxValue - Upper bound.
 * @returns `minValue` if `value < minValue`, `maxValue` if `value > maxValue`, otherwise `value`.
 * @throws {TypeError} If arguments are not matching supported `Temporal` values.
 * @throws {RangeError} If `minValue > maxValue`.
 * @example
 * ```ts
 * import { clamp } from "stellar-time/compare";
 *
 * const clamped = clamp(
 *     Temporal.PlainDate.from("2026-01-01"),
 *     Temporal.PlainDate.from("2026-03-01"),
 *     Temporal.PlainDate.from("2026-06-01")
 * );
 * ```
 */
export function clamp<T extends TemporalComparable>(
    value: T,
    minValue: T,
    maxValue: T
): T {
    if (compareTemporal(minValue, maxValue) > 0) {
        throw new RangeError(
            "Expected minValue to be less than or equal to maxValue."
        );
    }
    if (compareTemporal(value, minValue) < 0) {
        return minValue;
    }
    if (compareTemporal(value, maxValue) > 0) {
        return maxValue;
    }
    return value;
}

interface TypedSorter<T> {
    readonly guard: (value: unknown) => boolean;
    readonly compare: (a: T, b: T) => number;
    readonly typeName: string;
}

function resolveSorter<T extends TemporalComparable>(
    first: unknown
): TypedSorter<T> {
    if (isInstant(first)) {
        return {
            guard: isInstant,
            compare: Temporal.Instant.compare as (a: T, b: T) => number,
            typeName: "Instant",
        };
    }
    if (isZonedDateTime(first)) {
        return {
            guard: isZonedDateTime,
            compare: Temporal.ZonedDateTime.compare as (a: T, b: T) => number,
            typeName: "ZonedDateTime",
        };
    }
    if (isPlainDate(first)) {
        return {
            guard: isPlainDate,
            compare: Temporal.PlainDate.compare as (a: T, b: T) => number,
            typeName: "PlainDate",
        };
    }
    if (isPlainDateTime(first)) {
        return {
            guard: isPlainDateTime,
            compare: Temporal.PlainDateTime.compare as (a: T, b: T) => number,
            typeName: "PlainDateTime",
        };
    }
    if (isPlainTime(first)) {
        return {
            guard: isPlainTime,
            compare: Temporal.PlainTime.compare as (a: T, b: T) => number,
            typeName: "PlainTime",
        };
    }
    if (isPlainYearMonth(first)) {
        return {
            guard: isPlainYearMonth,
            compare: Temporal.PlainYearMonth.compare as (a: T, b: T) => number,
            typeName: "PlainYearMonth",
        };
    }
    if (isDuration(first)) {
        return {
            guard: isDuration,
            compare: Temporal.Duration.compare as (a: T, b: T) => number,
            typeName: "Duration",
        };
    }
    throw new TypeError(
        "Expected comparable Temporal values (Instant, ZonedDateTime, PlainDate, PlainDateTime, PlainTime, PlainYearMonth, or Duration)."
    );
}

function sortTemporal<T extends TemporalComparable>(
    values: Iterable<T>,
    descending: boolean
): T[] {
    assertIterable<T>(values, "values");
    const copy = Array.from(values);
    if (copy.length === 0) {
        return copy;
    }
    const sorter = resolveSorter<T>(copy[0]);
    for (let i = 1; i < copy.length; i += 1) {
        if (!sorter.guard(copy[i])) {
            throw new TypeError(
                `Cannot compare Temporal.${sorter.typeName} with a different type.`
            );
        }
    }
    if (copy.length === 1) {
        sorter.compare(copy[0] as T, copy[0] as T);
        return copy;
    }
    return descending
        ? copy.sort((a, b) => sorter.compare(b, a))
        : copy.sort(sorter.compare);
}

/**
 * Returns a new array containing `values` sorted in ascending order without
 * mutating the input.
 *
 * Time complexity: O(n log n).
 *
 * @param values - Iterable of comparable `Temporal` values of the same type.
 * @returns A new array sorted in ascending order.
 * @throws {TypeError} If `values` is not iterable or contains invalid/mismatched `Temporal` values.
 * @example
 * ```ts
 * import { sortAsc } from "stellar-time/compare";
 *
 * const sorted = sortAsc([
 *     Temporal.PlainDate.from("2026-06-15"),
 *     Temporal.PlainDate.from("2026-01-01"),
 * ]);
 * ```
 */
export function sortAsc<T extends TemporalComparable>(
    values: Iterable<T>
): T[] {
    return sortTemporal(values, false);
}

/**
 * Returns a new array containing `values` sorted in descending order without
 * mutating the input.
 *
 * Time complexity: O(n log n).
 *
 * @param values - Iterable of comparable `Temporal` values of the same type.
 * @returns A new array sorted in descending order.
 * @throws {TypeError} If `values` is not iterable or contains invalid/mismatched `Temporal` values.
 * @example
 * ```ts
 * import { sortDesc } from "stellar-time/compare";
 *
 * const sorted = sortDesc([
 *     Temporal.PlainDate.from("2026-01-01"),
 *     Temporal.PlainDate.from("2026-06-15"),
 * ]);
 * ```
 */
export function sortDesc<T extends TemporalComparable>(
    values: Iterable<T>
): T[] {
    return sortTemporal(values, true);
}
