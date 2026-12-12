import {
    assertFiniteNumber,
    assertInstantOrZoned,
} from "./internal/validation.js";

const NANOSECONDS_PER_SECOND = 1_000_000_000n;

/**
 * Converts a legacy JavaScript `Date` into a `Temporal.Instant`.
 *
 * Uses `Temporal.Instant.fromEpochMilliseconds(date.getTime())` directly with
 * zero reliance on `Date.prototype.toTemporalInstant`.
 *
 * @param date - A valid JavaScript `Date` instance.
 * @returns The corresponding `Temporal.Instant`.
 * @throws {TypeError} If `date` is not a `Date` instance.
 * @throws {RangeError} If `date` represents an invalid (`NaN`) timestamp.
 * @example
 * ```ts
 * import { fromDate } from "stellar-time/interop";
 *
 * const instant = fromDate(new Date("2026-06-15T12:00:00.000Z"));
 * ```
 */
export function fromDate(date: Date): Temporal.Instant {
    if (!(date instanceof Date)) {
        throw new TypeError("Expected date to be an instance of Date.");
    }
    const ms = Date.prototype.getTime.call(date);
    if (!Number.isFinite(ms)) {
        throw new RangeError("Expected date to represent a valid timestamp.");
    }
    return Temporal.Instant.fromEpochMilliseconds(ms);
}

/**
 * Converts a `Temporal.Instant` or `Temporal.ZonedDateTime` into a legacy
 * JavaScript `Date`.
 *
 * Sub-millisecond precision (microseconds and nanoseconds) is floored toward
 * `-∞` (matching `epochMilliseconds` / `Date` resolution).
 *
 * @param value - A `Temporal.Instant` or `Temporal.ZonedDateTime`.
 * @returns A `Date` representing the same epoch millisecond.
 * @throws {TypeError} If `value` is not a `Temporal.Instant` or `Temporal.ZonedDateTime`.
 * @example
 * ```ts
 * import { toDate } from "stellar-time/interop";
 *
 * const date = toDate(Temporal.Instant.from("2026-06-15T12:00:00Z"));
 * ```
 */
export function toDate(value: Temporal.Instant | Temporal.ZonedDateTime): Date {
    assertInstantOrZoned(value, "value");
    return new Date(value.epochMilliseconds);
}

function decimalSecondsToNanoseconds(seconds: number): bigint {
    const str = String(seconds);
    const negative = str.startsWith("-");
    const unsigned = negative ? str.slice(1) : str;

    const eIndex = unsigned.search(/[eE]/);
    const mantissa = eIndex === -1 ? unsigned : unsigned.slice(0, eIndex);
    const exponent =
        eIndex === -1 ? 0 : Number.parseInt(unsigned.slice(eIndex + 1), 10);

    const dotIndex = mantissa.indexOf(".");
    const digits =
        dotIndex === -1
            ? mantissa
            : mantissa.slice(0, dotIndex) + mantissa.slice(dotIndex + 1);
    const fracLen = dotIndex === -1 ? 0 : mantissa.length - dotIndex - 1;

    // Value in nanoseconds is digits * 10^(exponent - fracLen + 9).
    const shift = exponent - fracLen + 9;
    let absNs: bigint;
    if (shift >= 0) {
        absNs = BigInt(digits) * 10n ** BigInt(shift);
    } else {
        const trim = -shift;
        if (trim > digits.length) {
            absNs = 0n;
        } else {
            const intPart = digits.slice(0, digits.length - trim) || "0";
            const roundDigit = Number(digits[digits.length - trim] ?? "0");
            absNs = BigInt(intPart) + (roundDigit >= 5 ? 1n : 0n);
        }
    }
    return negative ? -absNs : absNs;
}

/**
 * Converts Unix epoch seconds (integer or fractional) into a `Temporal.Instant`.
 *
 * Fractional values are converted from their exact shortest ECMAScript decimal
 * representation to nanosecond `BigInt` precision to avoid IEEE-754 scaling
 * drift on non-dyadic decimals (e.g., `1700000000.123`). Rounds to the nearest
 * nanosecond, ties away from zero. Digits already lost when constructing the
 * number cannot be recovered.
 *
 * @param seconds - Finite Unix timestamp in seconds.
 * @returns The corresponding `Temporal.Instant`.
 * @throws {TypeError} If `seconds` is not a number.
 * @throws {RangeError} If `seconds` is not finite or exceeds `Temporal.Instant` bounds.
 * @example
 * ```ts
 * import { fromUnixSeconds } from "stellar-time/interop";
 *
 * const instant = fromUnixSeconds(1700000000);
 * ```
 */
export function fromUnixSeconds(seconds: number): Temporal.Instant {
    assertFiniteNumber(seconds, "seconds");
    if (Number.isInteger(seconds)) {
        return Temporal.Instant.fromEpochNanoseconds(
            BigInt(seconds) * NANOSECONDS_PER_SECOND
        );
    }
    return Temporal.Instant.fromEpochNanoseconds(
        decimalSecondsToNanoseconds(seconds)
    );
}

/**
 * Converts a `Temporal.Instant` or `Temporal.ZonedDateTime` into Unix epoch
 * seconds. Converts the full nanosecond timestamp to a number in one rounding
 * step. Distinct instants can map to the same number, especially far from the
 * epoch. Use `value.epochNanoseconds` for lossless interchange.
 *
 * @param value - A `Temporal.Instant` or `Temporal.ZonedDateTime`.
 * @returns Unix timestamp in seconds, including representable fractions.
 * @throws {TypeError} If `value` is not a `Temporal.Instant` or `Temporal.ZonedDateTime`.
 * @example
 * ```ts
 * import { toUnixSeconds } from "stellar-time/interop";
 *
 * const seconds = toUnixSeconds(Temporal.Instant.from("2026-01-01T00:00:00Z"));
 * ```
 */
export function toUnixSeconds(
    value: Temporal.Instant | Temporal.ZonedDateTime
): number {
    assertInstantOrZoned(value, "value");
    return Number(`${value.epochNanoseconds}e-9`);
}

/**
 * Converts Unix epoch milliseconds into a `Temporal.Instant`.
 *
 * @param ms - Finite integer Unix timestamp in milliseconds.
 * @returns The corresponding `Temporal.Instant`.
 * @throws {TypeError} If `ms` is not a number.
 * @throws {RangeError} If `ms` is not a finite integer or exceeds `Temporal.Instant` bounds.
 * @example
 * ```ts
 * import { fromUnixMilliseconds } from "stellar-time/interop";
 *
 * const instant = fromUnixMilliseconds(1700000000000);
 * ```
 */
export function fromUnixMilliseconds(ms: number): Temporal.Instant {
    assertFiniteNumber(ms, "ms");
    if (!Number.isInteger(ms)) {
        throw new RangeError(
            `Expected ms to be an integer, received ${String(ms)}.`
        );
    }
    return Temporal.Instant.fromEpochMilliseconds(ms);
}

/**
 * Converts a `Temporal.Instant` or `Temporal.ZonedDateTime` into Unix epoch
 * milliseconds.
 *
 * @param value - A `Temporal.Instant` or `Temporal.ZonedDateTime`.
 * @returns Integral Unix milliseconds, floored toward negative infinity
 * even before the epoch (e.g., −1 ns becomes −1 ms).
 * @throws {TypeError} If `value` is not a `Temporal.Instant` or `Temporal.ZonedDateTime`.
 * @example
 * ```ts
 * import { toUnixMilliseconds } from "stellar-time/interop";
 *
 * const ms = toUnixMilliseconds(Temporal.Instant.from("2026-01-01T00:00:00Z"));
 * ```
 */
export function toUnixMilliseconds(
    value: Temporal.Instant | Temporal.ZonedDateTime
): number {
    assertInstantOrZoned(value, "value");
    return value.epochMilliseconds;
}
