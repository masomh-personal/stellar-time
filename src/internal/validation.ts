import type { DayOfWeek } from "../calendar.js";

const hasGlobalTemporal = (): boolean =>
    typeof globalThis.Temporal === "object" && globalThis.Temporal !== null;

export function isInstant(value: unknown): value is Temporal.Instant {
    return hasGlobalTemporal() && value instanceof Temporal.Instant;
}

export function isZonedDateTime(
    value: unknown
): value is Temporal.ZonedDateTime {
    return hasGlobalTemporal() && value instanceof Temporal.ZonedDateTime;
}

export function isPlainDate(value: unknown): value is Temporal.PlainDate {
    return hasGlobalTemporal() && value instanceof Temporal.PlainDate;
}

export function isPlainDateTime(
    value: unknown
): value is Temporal.PlainDateTime {
    return hasGlobalTemporal() && value instanceof Temporal.PlainDateTime;
}

export function isPlainTime(value: unknown): value is Temporal.PlainTime {
    return hasGlobalTemporal() && value instanceof Temporal.PlainTime;
}

export function isPlainYearMonth(
    value: unknown
): value is Temporal.PlainYearMonth {
    return hasGlobalTemporal() && value instanceof Temporal.PlainYearMonth;
}

export function isDuration(value: unknown): value is Temporal.Duration {
    return hasGlobalTemporal() && value instanceof Temporal.Duration;
}

export function assertString(
    value: unknown,
    name: string
): asserts value is string {
    if (typeof value !== "string") {
        throw new TypeError(`Expected ${name} to be a string.`);
    }
}

export function assertBoolean(
    value: unknown,
    name: string
): asserts value is boolean {
    if (typeof value !== "boolean") {
        throw new TypeError(`Expected ${name} to be a boolean.`);
    }
}

export function assertOptionsObject(options: unknown, name = "options"): void {
    if (
        options !== undefined &&
        (typeof options !== "object" ||
            options === null ||
            Array.isArray(options))
    ) {
        throw new TypeError(`Expected ${name} to be an object when provided.`);
    }
}

export function assertNumber(
    value: unknown,
    name: string
): asserts value is number {
    if (typeof value !== "number") {
        throw new TypeError(`Expected ${name} to be a number.`);
    }
}

/** TypeError for a non-array, RangeError for an empty one. */
export function assertNonEmptyArray(
    value: unknown,
    name: string,
    items: string
): asserts value is readonly unknown[] {
    if (!Array.isArray(value)) {
        throw new TypeError(`Expected ${name} to be an array of ${items}.`);
    }
    if (value.length === 0) {
        throw new RangeError(
            `Expected ${name} to be a non-empty array of ${items}.`
        );
    }
}

export function assertFiniteNumber(
    value: unknown,
    name: string
): asserts value is number {
    if (typeof value !== "number") {
        throw new TypeError(`Expected ${name} to be a number.`);
    }
    if (!Number.isFinite(value)) {
        throw new RangeError(`Expected ${name} to be a finite number.`);
    }
}

export function assertInstant(
    value: unknown,
    name: string
): asserts value is Temporal.Instant {
    if (!isInstant(value)) {
        throw new TypeError(`Expected ${name} to be a Temporal.Instant.`);
    }
}

export function assertZonedDateTime(
    value: unknown,
    name: string
): asserts value is Temporal.ZonedDateTime {
    if (!isZonedDateTime(value)) {
        throw new TypeError(`Expected ${name} to be a Temporal.ZonedDateTime.`);
    }
}

export function assertInstantOrZoned(
    value: unknown,
    name: string
): asserts value is Temporal.Instant | Temporal.ZonedDateTime {
    if (!isInstant(value) && !isZonedDateTime(value)) {
        throw new TypeError(
            `Expected ${name} to be a Temporal.Instant or Temporal.ZonedDateTime.`
        );
    }
}

export function assertPlainDate(
    value: unknown,
    name: string
): asserts value is Temporal.PlainDate {
    if (!isPlainDate(value)) {
        throw new TypeError(`Expected ${name} to be a Temporal.PlainDate.`);
    }
}

export function assertPlainDateTime(
    value: unknown,
    name: string
): asserts value is Temporal.PlainDateTime {
    if (!isPlainDateTime(value)) {
        throw new TypeError(`Expected ${name} to be a Temporal.PlainDateTime.`);
    }
}

export function assertPlainYearMonth(
    value: unknown,
    name: string
): asserts value is Temporal.PlainYearMonth {
    if (!isPlainYearMonth(value)) {
        throw new TypeError(
            `Expected ${name} to be a Temporal.PlainYearMonth.`
        );
    }
}

export function assertDuration(
    value: unknown,
    name: string
): asserts value is Temporal.Duration {
    if (!isDuration(value)) {
        throw new TypeError(`Expected ${name} to be a Temporal.Duration.`);
    }
}

export function assertDayOfWeek(
    value: unknown,
    name: string
): asserts value is DayOfWeek {
    if (typeof value !== "number") {
        throw new TypeError(`Expected ${name} to be a number between 1 and 7.`);
    }
    if (!Number.isInteger(value) || value < 1 || value > 7) {
        throw new RangeError(
            `Expected ${name} to be an integer between 1 (Monday) and 7 (Sunday), received ${String(value)}.`
        );
    }
}

const TIME_ZONE_ID_REGEX =
    /^(?:[+-]\d{2}(?::?\d{2})?|[A-Za-z_][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*)$/;

export function checkValidTimeZone(id: unknown): id is string {
    if (
        typeof id !== "string" ||
        id.length === 0 ||
        !TIME_ZONE_ID_REGEX.test(id)
    ) {
        return false;
    }
    try {
        Temporal.Instant.fromEpochNanoseconds(0n).toZonedDateTimeISO(id);
        return true;
    } catch {
        return false;
    }
}

export function assertValidTimeZone(
    id: unknown,
    name: string
): asserts id is string {
    assertString(id, name);
    if (!checkValidTimeZone(id)) {
        throw new RangeError(`Invalid time zone identifier: "${id}".`);
    }
}

export function assertIterable<T>(
    value: unknown,
    name: string
): asserts value is Iterable<T> {
    if (
        value === null ||
        value === undefined ||
        typeof (value as Iterable<T>)[Symbol.iterator] !== "function"
    ) {
        throw new TypeError(`Expected ${name} to be an iterable.`);
    }
}

export function assertIntegerInRange(
    value: unknown,
    min: number,
    max: number,
    name: string
): asserts value is number {
    assertNumber(value, name);
    if (!Number.isInteger(value) || value < min || value > max) {
        throw new RangeError(
            `Expected ${name} to be an integer between ${min} and ${max}, received ${String(value)}.`
        );
    }
}

const VALID_DISAMBIGUATIONS = new Set([
    "compatible",
    "earlier",
    "later",
    "reject",
]);

export function assertDisambiguation(
    value: unknown,
    label = "disambiguation"
): asserts value is "compatible" | "earlier" | "later" | "reject" {
    assertString(value, "options.disambiguation");
    if (!VALID_DISAMBIGUATIONS.has(value)) {
        throw new RangeError(
            `Invalid ${label} "${value}". Expected "compatible", "earlier", "later", or "reject".`
        );
    }
}

export function assertOnOrBefore(reversed: boolean): void {
    if (reversed) {
        throw new RangeError("Expected start to be on or before end.");
    }
}

export function assertNotAfter(reversed: boolean): void {
    if (reversed) {
        throw new RangeError("Expected start to be less than or equal to end.");
    }
}

function dateKind(value: unknown, yearMonth: boolean): string | null {
    if (isPlainDate(value)) return "PlainDate";
    if (isPlainDateTime(value)) return "PlainDateTime";
    if (isZonedDateTime(value)) return "ZonedDateTime";
    return yearMonth && isPlainYearMonth(value) ? "PlainYearMonth" : null;
}

/**
 * Requires two date-bearing values (or `PlainYearMonth` when `yearMonth` is
 * true) of the same Temporal class.
 */
export function assertSameDateKind(
    a: unknown,
    b: unknown,
    yearMonth = false
): void {
    const kindA = dateKind(a, yearMonth);
    const kindB = dateKind(b, yearMonth);
    if (kindA === null || kindB === null) {
        throw new TypeError(
            yearMonth
                ? "Expected PlainDate, PlainDateTime, ZonedDateTime, or PlainYearMonth values."
                : "Expected PlainDate, PlainDateTime, or ZonedDateTime values."
        );
    }
    if (kindA !== kindB) {
        throw new TypeError(
            `Cannot compare Temporal.${kindA} with Temporal.${kindB}.`
        );
    }
}
