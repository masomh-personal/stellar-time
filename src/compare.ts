import { pairWithNow, type NowPair } from "./internal/now.js";
import {
    assertIterable,
    assertNotAfter,
    assertOptionsObject,
    assertSameDateKind,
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
 * Three-way comparison result for use as a sort comparator.
 */
export type CompareResult = -1 | 0 | 1;

function sign(result: number): CompareResult {
    return Math.sign(result) as CompareResult;
}

type Comparer = (a: TemporalComparable, b: TemporalComparable) => number;

// Name, guard and class. Classes are read lazily, so a polyfill loaded later
// still works.
type Kind = readonly [
    name: string,
    is: (value: unknown) => boolean,
    type: () => object,
];

const KINDS: readonly Kind[] = [
    ["Instant", isInstant, () => Temporal.Instant],
    ["ZonedDateTime", isZonedDateTime, () => Temporal.ZonedDateTime],
    ["PlainDate", isPlainDate, () => Temporal.PlainDate],
    ["PlainDateTime", isPlainDateTime, () => Temporal.PlainDateTime],
    ["PlainTime", isPlainTime, () => Temporal.PlainTime],
    ["PlainYearMonth", isPlainYearMonth, () => Temporal.PlainYearMonth],
    ["Duration", isDuration, () => Temporal.Duration],
];

// Every listed class has a static `compare` for two of its own instances.
function comparer([, , type]: Kind): Comparer {
    return (type() as { compare: Comparer }).compare;
}

function kindOf(value: unknown): Kind {
    const found = KINDS.find(([, is]) => is(value));
    if (!found) {
        throw new TypeError(
            "Expected comparable Temporal values (Instant, ZonedDateTime, PlainDate, PlainDateTime, PlainTime, PlainYearMonth, or Duration)."
        );
    }
    return found;
}

function assertKind(value: unknown, [name, is]: Kind): void {
    if (!is(value)) {
        throw new TypeError(
            `Cannot compare Temporal.${name} with a different type.`
        );
    }
}

/**
 * Compares two `Temporal` values of the same type and returns `-1`, `0`, or `1`.
 *
 * Compatible with `Array.prototype.sort`.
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
    const found = kindOf(a);
    assertKind(b, found);
    return sign(comparer(found)(a, b));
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
    assertSameDateKind(a, b);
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
    assertSameDateKind(a, b, true);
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
    assertSameDateKind(a, b, true);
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
    assertNotAfter(compareTemporal(start, end) > 0);
    const cmpStart = compareTemporal(value, start);
    const cmpEnd = compareTemporal(value, end);
    const lowerOk = inclusivity[0] === "[" ? cmpStart >= 0 : cmpStart > 0;
    const upperOk = inclusivity[1] === "]" ? cmpEnd <= 0 : cmpEnd < 0;
    return lowerOk && upperOk;
}

function extreme<T extends TemporalComparable>(
    values: Iterable<T>,
    sign: -1 | 1
): T {
    assertIterable<T>(values, "values");
    let best: T | undefined;
    for (const item of values) {
        // The first item is compared with itself to reject unsupported values.
        const order = compareTemporal(item, best ?? item);
        if (best === undefined || order === sign) best = item;
    }
    if (best === undefined) {
        throw new RangeError("Expected values to be non-empty.");
    }
    return best;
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
    return extreme(values, -1);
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
    return extreme(values, 1);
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

function sortTemporal<T extends TemporalComparable>(
    values: Iterable<T>,
    descending: boolean
): T[] {
    assertIterable<T>(values, "values");
    const copy = Array.from(values);
    if (copy.length === 0) {
        return copy;
    }
    // A leading `undefined` is rejected by kindOf.
    const first = copy[0] as T;
    const found = kindOf(first);
    for (let i = 1; i < copy.length; i += 1) {
        assertKind(copy[i], found);
    }
    const compare = comparer(found);
    if (copy.length === 1) {
        compare(first, first);
        return copy;
    }
    return descending ? copy.sort((a, b) => compare(b, a)) : copy.sort(compare);
}

/**
 * Returns a new array containing `values` sorted in ascending order without
 * mutating the input.
 *
 * Time complexity: O(n log n). Space complexity: O(n).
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
 * Time complexity: O(n log n). Space complexity: O(n).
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

/** Options for {@link isToday}, {@link isPast} and {@link isFuture}. */
export interface CurrentTimeOptions {
    /**
     * Reference "now". Defaults to the system clock. Must pair with the value:
     * an `Instant` or `ZonedDateTime` for either of those, otherwise the same
     * plain class.
     */
    readonly now?:
        | Temporal.Instant
        | Temporal.ZonedDateTime
        | Temporal.PlainDate
        | Temporal.PlainDateTime;
}

function currentPair(value: unknown, options?: CurrentTimeOptions): NowPair {
    assertOptionsObject(options);
    return pairWithNow(value, options?.now, "value");
}

// Negative when the value is before now. Plain values compare ISO fields.
function compareWithNow(pair: NowPair): number {
    if (pair.kind === "date") {
        return Temporal.PlainDate.compare(pair.value, pair.now);
    }
    if (pair.kind === "dateTime") {
        return Temporal.PlainDateTime.compare(pair.value, pair.now);
    }
    return sign(
        Number(pair.value.epochNanoseconds - pair.now.epochNanoseconds)
    );
}

/**
 * Returns `true` if `value` falls on the current calendar day. Dates compare in
 * the ISO calendar; for a `ZonedDateTime`, `now` is viewed in the value's zone.
 *
 * @param value - A `PlainDate`, `PlainDateTime` or `ZonedDateTime`.
 * @param options - Optional `now`.
 * @returns Whether both fall on the same day.
 * @throws {TypeError} For an `Instant` (it has no calendar date), other unsupported values, or a mismatched `now`.
 * @example
 * ```ts
 * import { isToday } from "stellar-time/compare";
 *
 * const now = Temporal.PlainDate.from("2026-06-15");
 * isToday(now, { now }); // true
 * ```
 */
export function isToday(
    value: TemporalDateLike,
    options?: CurrentTimeOptions
): boolean {
    if (isInstant(value)) {
        throw new TypeError(
            "Expected value to be a Temporal.PlainDate, Temporal.PlainDateTime, or Temporal.ZonedDateTime."
        );
    }
    const pair = currentPair(value, options);
    let now:
        | Temporal.PlainDate
        | Temporal.PlainDateTime
        | Temporal.ZonedDateTime;
    if (pair.kind !== "exact") {
        now = pair.now;
    } else {
        // Only a ZonedDateTime reaches here: Instants were rejected above.
        const zone = (pair.value as Temporal.ZonedDateTime).timeZoneId;
        const instant = isInstant(pair.now) ? pair.now : pair.now.toInstant();
        now = instant.toZonedDateTimeISO(zone);
    }
    // PlainDate.compare ignores calendars, comparing the ISO date.
    return Temporal.PlainDate.compare(value, now) === 0;
}

/**
 * Returns `true` if `value` is strictly before now. A value equal to now, such
 * as today's `PlainDate`, is neither past nor future.
 *
 * @param value - An `Instant`, `ZonedDateTime`, `PlainDate` or `PlainDateTime`.
 * @param options - Optional `now`.
 * @returns Whether `value` is earlier than now.
 * @throws {TypeError} For unsupported values or a mismatched `now`.
 * @example
 * ```ts
 * import { isPast } from "stellar-time/compare";
 *
 * const now = Temporal.PlainDate.from("2026-06-15");
 * isPast(now.subtract({ days: 1 }), { now }); // true
 * ```
 */
export function isPast(
    value: Temporal.Instant | TemporalDateLike,
    options?: CurrentTimeOptions
): boolean {
    return compareWithNow(currentPair(value, options)) < 0;
}

/**
 * Returns `true` if `value` is strictly after now.
 *
 * @param value - An `Instant`, `ZonedDateTime`, `PlainDate` or `PlainDateTime`.
 * @param options - Optional `now`.
 * @returns Whether `value` is later than now.
 * @throws {TypeError} For unsupported values or a mismatched `now`.
 * @example
 * ```ts
 * import { isFuture } from "stellar-time/compare";
 *
 * const now = Temporal.PlainDate.from("2026-06-15");
 * isFuture(now.add({ days: 1 }), { now }); // true
 * ```
 */
export function isFuture(
    value: Temporal.Instant | TemporalDateLike,
    options?: CurrentTimeOptions
): boolean {
    return compareWithNow(currentPair(value, options)) > 0;
}
