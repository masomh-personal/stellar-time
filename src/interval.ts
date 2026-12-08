import {
    assertInstant,
    assertIterable,
    assertPlainDate,
    assertZonedDateTime,
    isDuration,
    isInstant,
    isPlainDate,
    isZonedDateTime,
} from "./internal/validation.js";

/**
 * Interval endpoint semantics:
 * - `"[)"` — half-open: includes `start`, excludes `end`.
 * - `"[]"` — closed: includes both `start` and `end`.
 */
export type IntervalBounds = "[)" | "[]";

/**
 * Discriminant tag for `stellar-time/interval` value objects.
 */
export type IntervalKind = "date" | "instant" | "zoned";

/**
 * Immutable calendar date range backed by `Temporal.PlainDate`.
 */
export interface DateRange {
    readonly kind: "date";
    readonly start: Temporal.PlainDate;
    readonly end: Temporal.PlainDate;
    readonly bounds: IntervalBounds;
}

/**
 * Immutable exact-time interval backed by `Temporal.Instant`.
 */
export interface InstantInterval {
    readonly kind: "instant";
    readonly start: Temporal.Instant;
    readonly end: Temporal.Instant;
    readonly bounds: IntervalBounds;
}

/**
 * Immutable time-zone-aware interval backed by `Temporal.ZonedDateTime`.
 * Both `start` and `end` share the same IANA `timeZoneId`.
 */
export interface ZonedInterval {
    readonly kind: "zoned";
    readonly start: Temporal.ZonedDateTime;
    readonly end: Temporal.ZonedDateTime;
    readonly bounds: IntervalBounds;
}

/**
 * Union of all supported interval value objects.
 */
export type AnyInterval = DateRange | InstantInterval | ZonedInterval;

/**
 * Endpoint value type corresponding to a given interval type `I`.
 */
export type IntervalEndpoint<I extends AnyInterval> = I extends DateRange
    ? Temporal.PlainDate
    : I extends InstantInterval
      ? Temporal.Instant
      : Temporal.ZonedDateTime;

function assertBounds(bounds: unknown): asserts bounds is IntervalBounds {
    if (bounds !== "[)" && bounds !== "[]") {
        throw new RangeError(
            `Invalid interval bounds "${String(bounds)}". Expected "[)" or "[]".`
        );
    }
}

function isAnyInterval(value: unknown): value is AnyInterval {
    if (typeof value !== "object" || value === null) {
        return false;
    }
    const candidate = value as Record<string, unknown>;
    const kind = candidate["kind"];
    const bounds = candidate["bounds"];
    if (bounds !== "[)" && bounds !== "[]") {
        return false;
    }
    if (kind === "date") {
        return isPlainDate(candidate["start"]) && isPlainDate(candidate["end"]);
    }
    if (kind === "instant") {
        return isInstant(candidate["start"]) && isInstant(candidate["end"]);
    }
    if (kind === "zoned") {
        return (
            isZonedDateTime(candidate["start"]) &&
            isZonedDateTime(candidate["end"])
        );
    }
    return false;
}

function assertInterval(
    value: unknown,
    name: string
): asserts value is AnyInterval {
    if (!isAnyInterval(value)) {
        throw new TypeError(
            `Expected ${name} to be a DateRange, InstantInterval, or ZonedInterval.`
        );
    }
    if (value.kind === "date") {
        if (Temporal.PlainDate.compare(value.start, value.end) > 0) {
            throw new RangeError(
                `Expected ${name}.start to be less than or equal to ${name}.end.`
            );
        }
    } else if (value.kind === "instant") {
        if (Temporal.Instant.compare(value.start, value.end) > 0) {
            throw new RangeError(
                `Expected ${name}.start to be less than or equal to ${name}.end.`
            );
        }
    } else {
        if (value.start.timeZoneId !== value.end.timeZoneId) {
            throw new RangeError(
                `Expected ${name}.start and ${name}.end to share the same timeZoneId.`
            );
        }
        if (Temporal.ZonedDateTime.compare(value.start, value.end) > 0) {
            throw new RangeError(
                `Expected ${name}.start to be less than or equal to ${name}.end.`
            );
        }
    }
}

function assertSameKind<I extends AnyInterval>(
    a: I,
    b: unknown,
    nameA = "a",
    nameB = "b"
): asserts b is I {
    assertInterval(a, nameA);
    assertInterval(b, nameB);
    if (a.kind !== b.kind) {
        throw new TypeError(
            `Cannot combine intervals of different kinds ("${a.kind}" and "${b.kind}").`
        );
    }
}

/**
 * Creates a validated, immutable {@link DateRange}.
 *
 * @param start - Lower `Temporal.PlainDate` bound.
 * @param end - Upper `Temporal.PlainDate` bound (`start <= end`).
 * @param bounds - Endpoint semantics (`"[]"` or `"[)"`). Defaults to `"[]"`.
 * @returns A frozen `DateRange`.
 * @throws {TypeError} If `start` or `end` is not a `Temporal.PlainDate`.
 * @throws {RangeError} If `start > end` or `bounds` is invalid.
 * @example
 * ```ts
 * import { dateRange } from "stellar-time/interval";
 *
 * const q1 = dateRange(
 *     Temporal.PlainDate.from("2026-01-01"),
 *     Temporal.PlainDate.from("2026-03-31")
 * );
 * ```
 */
export function dateRange(
    start: Temporal.PlainDate,
    end: Temporal.PlainDate,
    bounds: IntervalBounds = "[]"
): DateRange {
    assertPlainDate(start, "start");
    assertPlainDate(end, "end");
    assertBounds(bounds);
    if (Temporal.PlainDate.compare(start, end) > 0) {
        throw new RangeError("Expected start to be less than or equal to end.");
    }
    return Object.freeze({ kind: "date", start, end, bounds });
}

/**
 * Creates a validated, immutable {@link InstantInterval}.
 *
 * @param start - Lower `Temporal.Instant` bound.
 * @param end - Upper `Temporal.Instant` bound (`start <= end`).
 * @param bounds - Endpoint semantics (`"[)"` or `"[]"`). Defaults to `"[)"`.
 * @returns A frozen `InstantInterval`.
 * @throws {TypeError} If `start` or `end` is not a `Temporal.Instant`.
 * @throws {RangeError} If `start > end` or `bounds` is invalid.
 * @example
 * ```ts
 * import { instantInterval } from "stellar-time/interval";
 *
 * const slot = instantInterval(
 *     Temporal.Instant.from("2026-06-15T09:00:00Z"),
 *     Temporal.Instant.from("2026-06-15T10:00:00Z")
 * );
 * ```
 */
export function instantInterval(
    start: Temporal.Instant,
    end: Temporal.Instant,
    bounds: IntervalBounds = "[)"
): InstantInterval {
    assertInstant(start, "start");
    assertInstant(end, "end");
    assertBounds(bounds);
    if (Temporal.Instant.compare(start, end) > 0) {
        throw new RangeError("Expected start to be less than or equal to end.");
    }
    return Object.freeze({ kind: "instant", start, end, bounds });
}

/**
 * Creates a validated, immutable {@link ZonedInterval}.
 * Both `start` and `end` must share the same IANA `timeZoneId`.
 *
 * @param start - Lower `Temporal.ZonedDateTime` bound.
 * @param end - Upper `Temporal.ZonedDateTime` bound (`start <= end`).
 * @param bounds - Endpoint semantics (`"[)"` or `"[]"`). Defaults to `"[)"`.
 * @returns A frozen `ZonedInterval`.
 * @throws {TypeError} If `start` or `end` is not a `Temporal.ZonedDateTime`.
 * @throws {RangeError} If `start > end`, `timeZoneId` values differ, or `bounds` is invalid.
 * @example
 * ```ts
 * import { zonedInterval } from "stellar-time/interval";
 *
 * const meeting = zonedInterval(
 *     Temporal.ZonedDateTime.from("2026-06-15T09:00[America/New_York]"),
 *     Temporal.ZonedDateTime.from("2026-06-15T10:00[America/New_York]")
 * );
 * ```
 */
export function zonedInterval(
    start: Temporal.ZonedDateTime,
    end: Temporal.ZonedDateTime,
    bounds: IntervalBounds = "[)"
): ZonedInterval {
    assertZonedDateTime(start, "start");
    assertZonedDateTime(end, "end");
    assertBounds(bounds);
    if (start.timeZoneId !== end.timeZoneId) {
        throw new RangeError(
            `Expected start and end to share the same timeZoneId (got "${start.timeZoneId}" and "${end.timeZoneId}").`
        );
    }
    if (Temporal.ZonedDateTime.compare(start, end) > 0) {
        throw new RangeError("Expected start to be less than or equal to end.");
    }
    return Object.freeze({ kind: "zoned", start, end, bounds });
}

/**
 * Returns `true` if `interval` represents an empty set (`bounds === "[)"` and `start === end`).
 *
 * @param interval - A `DateRange`, `InstantInterval`, or `ZonedInterval`.
 * @returns `true` when the interval contains no points.
 * @throws {TypeError} If `interval` is not a valid interval object.
 */
export function isEmptyInterval(interval: AnyInterval): boolean {
    assertInterval(interval, "interval");
    if (interval.bounds === "[]") {
        return false;
    }
    if (interval.kind === "date") {
        return Temporal.PlainDate.compare(interval.start, interval.end) === 0;
    }
    return interval.start.epochNanoseconds === interval.end.epochNanoseconds;
}

// --- Internal canonical helpers ---

function dateExclEnd(range: DateRange): Temporal.PlainDate {
    return range.bounds === "[]" ? range.end.add({ days: 1 }) : range.end;
}

function makeDateRangeFromExcl(
    start: Temporal.PlainDate,
    exclEnd: Temporal.PlainDate,
    bounds: IntervalBounds
): DateRange {
    if (bounds === "[]") {
        return Object.freeze({
            kind: "date",
            start,
            end: exclEnd.subtract({ days: 1 }),
            bounds: "[]",
        });
    }
    return Object.freeze({ kind: "date", start, end: exclEnd, bounds: "[)" });
}

function makeContinuous<I extends InstantInterval | ZonedInterval>(
    template: I,
    startNs: bigint,
    endNs: bigint,
    bounds: IntervalBounds
): I {
    if (template.kind === "instant") {
        return Object.freeze({
            kind: "instant",
            start: Temporal.Instant.fromEpochNanoseconds(startNs),
            end: Temporal.Instant.fromEpochNanoseconds(endNs),
            bounds,
        }) as I;
    }
    const tz = template.start.timeZoneId;
    return Object.freeze({
        kind: "zoned",
        start: Temporal.Instant.fromEpochNanoseconds(
            startNs
        ).toZonedDateTimeISO(tz),
        end: Temporal.Instant.fromEpochNanoseconds(endNs).toZonedDateTimeISO(
            tz
        ),
        bounds,
    }) as I;
}

function continuousOverlaps(
    a: InstantInterval | ZonedInterval,
    b: InstantInterval | ZonedInterval
): boolean {
    if (isEmptyInterval(a) || isEmptyInterval(b)) {
        return false;
    }
    const aStart = a.start.epochNanoseconds;
    const aEnd = a.end.epochNanoseconds;
    const bStart = b.start.epochNanoseconds;
    const bEnd = b.end.epochNanoseconds;
    if (aStart < bEnd && bStart < aEnd) {
        return true;
    }
    if (aEnd === bStart && a.bounds === "[]") {
        return true;
    }
    if (bEnd === aStart && b.bounds === "[]") {
        return true;
    }
    return false;
}

function continuousAbuts(
    a: InstantInterval | ZonedInterval,
    b: InstantInterval | ZonedInterval
): boolean {
    if (isEmptyInterval(a) || isEmptyInterval(b)) {
        return false;
    }
    if (continuousOverlaps(a, b)) {
        return false;
    }
    const aStart = a.start.epochNanoseconds;
    const aEnd = a.end.epochNanoseconds;
    const bStart = b.start.epochNanoseconds;
    const bEnd = b.end.epochNanoseconds;
    return (
        (aEnd === bStart && a.bounds === "[)") ||
        (bEnd === aStart && b.bounds === "[)")
    );
}

/**
 * Returns `true` if `interval` contains `target` (either a matching Temporal
 * point or another interval of the same kind).
 *
 * @param interval - Outer interval.
 * @param target - A matching Temporal endpoint or sub-interval of the same kind.
 * @returns `true` if `target` lies completely within `interval`.
 * @throws {TypeError} If `interval` or `target` has an invalid or mismatched type.
 * @example
 * ```ts
 * import { contains, dateRange } from "stellar-time/interval";
 *
 * const r = dateRange(
 *     Temporal.PlainDate.from("2026-06-01"),
 *     Temporal.PlainDate.from("2026-06-30")
 * );
 * contains(r, Temporal.PlainDate.from("2026-06-15")); // true
 * ```
 */
export function contains<I extends AnyInterval>(
    interval: I,
    target: IntervalEndpoint<I> | I
): boolean {
    assertInterval(interval, "interval");

    if (isAnyInterval(target)) {
        assertSameKind(interval, target, "interval", "target");
        if (isEmptyInterval(target)) {
            return true;
        }
        if (isEmptyInterval(interval)) {
            return false;
        }
        if (interval.kind === "date") {
            const sub = target as DateRange;
            return (
                Temporal.PlainDate.compare(sub.start, interval.start) >= 0 &&
                Temporal.PlainDate.compare(
                    dateExclEnd(sub),
                    dateExclEnd(interval)
                ) <= 0
            );
        }
        const outer = interval as InstantInterval | ZonedInterval;
        const inner = target as InstantInterval | ZonedInterval;
        const outerStart = outer.start.epochNanoseconds;
        const outerEnd = outer.end.epochNanoseconds;
        const innerStart = inner.start.epochNanoseconds;
        const innerEnd = inner.end.epochNanoseconds;
        if (innerStart < outerStart || innerEnd > outerEnd) {
            return false;
        }
        if (
            innerEnd === outerEnd &&
            inner.bounds === "[]" &&
            outer.bounds === "[)"
        ) {
            return false;
        }
        return true;
    }

    if (interval.kind === "date") {
        assertPlainDate(target, "target");
        if (isEmptyInterval(interval)) {
            return false;
        }
        return (
            Temporal.PlainDate.compare(target, interval.start) >= 0 &&
            Temporal.PlainDate.compare(target, dateExclEnd(interval)) < 0
        );
    }

    if (interval.kind === "instant") {
        assertInstant(target, "target");
    } else {
        assertZonedDateTime(target, "target");
    }

    if (isEmptyInterval(interval)) {
        return false;
    }
    const ns = target.epochNanoseconds;
    const startNs = interval.start.epochNanoseconds;
    const endNs = interval.end.epochNanoseconds;
    if (ns < startNs) {
        return false;
    }
    return interval.bounds === "[]" ? ns <= endNs : ns < endNs;
}

/**
 * Returns `true` if intervals `a` and `b` share at least one point.
 *
 * @param a - First interval.
 * @param b - Second interval of the same kind.
 * @returns `true` if `a` and `b` overlap.
 * @throws {TypeError} If `a` or `b` is invalid or of different kinds.
 */
export function overlaps<I extends AnyInterval>(a: I, b: I): boolean {
    assertSameKind(a, b);
    if (isEmptyInterval(a) || isEmptyInterval(b)) {
        return false;
    }
    if (a.kind === "date") {
        const db = b as DateRange;
        return (
            Temporal.PlainDate.compare(a.start, dateExclEnd(db)) < 0 &&
            Temporal.PlainDate.compare(db.start, dateExclEnd(a)) < 0
        );
    }
    return continuousOverlaps(
        a as InstantInterval | ZonedInterval,
        b as InstantInterval | ZonedInterval
    );
}

/**
 * Returns `true` if non-empty intervals `a` and `b` are immediately adjacent
 * without overlapping (so their union is a single contiguous interval).
 *
 * @param a - First interval.
 * @param b - Second interval of the same kind.
 * @returns `true` if `a` and `b` abut.
 * @throws {TypeError} If `a` or `b` is invalid or of different kinds.
 */
export function abuts<I extends AnyInterval>(a: I, b: I): boolean {
    assertSameKind(a, b);
    if (isEmptyInterval(a) || isEmptyInterval(b)) {
        return false;
    }
    if (a.kind === "date") {
        const db = b as DateRange;
        return (
            Temporal.PlainDate.compare(dateExclEnd(a), db.start) === 0 ||
            Temporal.PlainDate.compare(dateExclEnd(db), a.start) === 0
        );
    }
    return continuousAbuts(
        a as InstantInterval | ZonedInterval,
        b as InstantInterval | ZonedInterval
    );
}

/**
 * Returns the overlapping intersection of `a` and `b`, or `null` if they do not overlap.
 *
 * @param a - First interval.
 * @param b - Second interval of the same kind.
 * @returns The intersection interval, or `null` when disjoint.
 * @throws {TypeError} If `a` or `b` is invalid or of different kinds.
 */
export function intersection<I extends AnyInterval>(a: I, b: I): I | null {
    assertSameKind(a, b);
    if (!overlaps(a, b)) {
        return null;
    }
    if (a.kind === "date") {
        const db = b as DateRange;
        const start =
            Temporal.PlainDate.compare(a.start, db.start) >= 0
                ? a.start
                : db.start;
        const aExcl = dateExclEnd(a);
        const bExcl = dateExclEnd(db);
        const exclEnd =
            Temporal.PlainDate.compare(aExcl, bExcl) <= 0 ? aExcl : bExcl;
        return makeDateRangeFromExcl(start, exclEnd, a.bounds) as I;
    }
    const ca = a as InstantInterval | ZonedInterval;
    const cb = b as InstantInterval | ZonedInterval;
    const aStart = ca.start.epochNanoseconds;
    const aEnd = ca.end.epochNanoseconds;
    const bStart = cb.start.epochNanoseconds;
    const bEnd = cb.end.epochNanoseconds;
    const startNs = aStart >= bStart ? aStart : bStart;
    let endNs: bigint;
    let bounds: IntervalBounds;
    if (aEnd < bEnd) {
        endNs = aEnd;
        bounds = ca.bounds;
    } else if (bEnd < aEnd) {
        endNs = bEnd;
        bounds = cb.bounds;
    } else {
        endNs = aEnd;
        bounds = ca.bounds === "[)" || cb.bounds === "[)" ? "[)" : "[]";
    }
    return makeContinuous(ca, startNs, endNs, bounds) as I;
}

/**
 * Returns the single contiguous union of `a` and `b` if they overlap or abut,
 * or `null` if there is a gap between them.
 *
 * @param a - First interval.
 * @param b - Second interval of the same kind.
 * @returns The merged interval, or `null` if disjoint and non-abutting.
 * @throws {TypeError} If `a` or `b` is invalid or of different kinds.
 */
export function union<I extends AnyInterval>(a: I, b: I): I | null {
    assertSameKind(a, b);
    if (isEmptyInterval(a)) {
        return isEmptyInterval(b) ? a : b;
    }
    if (isEmptyInterval(b)) {
        return a;
    }
    if (!overlaps(a, b) && !abuts(a, b)) {
        return null;
    }
    if (a.kind === "date") {
        const db = b as DateRange;
        const start =
            Temporal.PlainDate.compare(a.start, db.start) <= 0
                ? a.start
                : db.start;
        const aExcl = dateExclEnd(a);
        const bExcl = dateExclEnd(db);
        const exclEnd =
            Temporal.PlainDate.compare(aExcl, bExcl) >= 0 ? aExcl : bExcl;
        return makeDateRangeFromExcl(start, exclEnd, a.bounds) as I;
    }
    const ca = a as InstantInterval | ZonedInterval;
    const cb = b as InstantInterval | ZonedInterval;
    const aStart = ca.start.epochNanoseconds;
    const aEnd = ca.end.epochNanoseconds;
    const bStart = cb.start.epochNanoseconds;
    const bEnd = cb.end.epochNanoseconds;
    const startNs = aStart <= bStart ? aStart : bStart;
    let endNs: bigint;
    let bounds: IntervalBounds;
    if (aEnd > bEnd) {
        endNs = aEnd;
        bounds = ca.bounds;
    } else if (bEnd > aEnd) {
        endNs = bEnd;
        bounds = cb.bounds;
    } else {
        endNs = aEnd;
        bounds = ca.bounds === "[]" || cb.bounds === "[]" ? "[]" : "[)";
    }
    return makeContinuous(ca, startNs, endNs, bounds) as I;
}

/**
 * Subtracts interval `b` from interval `a`, returning `0`, `1`, or `2` remaining
 * non-empty intervals in ascending order.
 *
 * @param a - Minuend interval.
 * @param b - Subtrahend interval of the same kind.
 * @returns Array of remaining intervals after removing `b` from `a`.
 * @throws {TypeError} If `a` or `b` is invalid or of different kinds.
 */
export function subtract<I extends AnyInterval>(a: I, b: I): I[] {
    assertSameKind(a, b);
    if (isEmptyInterval(a)) {
        return [];
    }
    if (!overlaps(a, b)) {
        return [a];
    }
    if (a.kind === "date") {
        const db = b as DateRange;
        const aExcl = dateExclEnd(a);
        const bExcl = dateExclEnd(db);
        const result: DateRange[] = [];
        if (Temporal.PlainDate.compare(a.start, db.start) < 0) {
            result.push(makeDateRangeFromExcl(a.start, db.start, a.bounds));
        }
        if (Temporal.PlainDate.compare(bExcl, aExcl) < 0) {
            result.push(makeDateRangeFromExcl(bExcl, aExcl, a.bounds));
        }
        return result as I[];
    }
    const ca = a as InstantInterval | ZonedInterval;
    const cb = b as InstantInterval | ZonedInterval;
    const aStart = ca.start.epochNanoseconds;
    const aEnd = ca.end.epochNanoseconds;
    const bStart = cb.start.epochNanoseconds;
    const bEnd = cb.end.epochNanoseconds;
    const result: (InstantInterval | ZonedInterval)[] = [];

    if (aStart < bStart) {
        result.push(makeContinuous(ca, aStart, bStart, "[)"));
    }
    if (cb.bounds === "[)") {
        if (bEnd < aEnd || (bEnd === aEnd && ca.bounds === "[]")) {
            result.push(makeContinuous(ca, bEnd, aEnd, ca.bounds));
        }
    } else {
        const rightStart = bEnd + 1n;
        if (rightStart < aEnd || (rightStart === aEnd && ca.bounds === "[]")) {
            result.push(makeContinuous(ca, rightStart, aEnd, ca.bounds));
        }
    }
    return result as I[];
}

function compareIntervalStarts(a: AnyInterval, b: AnyInterval): number {
    if (a.kind === "date") {
        const cmp = Temporal.PlainDate.compare(a.start, (b as DateRange).start);
        if (cmp !== 0) {
            return cmp;
        }
        return Temporal.PlainDate.compare(
            dateExclEnd(b as DateRange),
            dateExclEnd(a)
        );
    }
    const ca = a as InstantInterval | ZonedInterval;
    const cb = b as InstantInterval | ZonedInterval;
    if (ca.start.epochNanoseconds !== cb.start.epochNanoseconds) {
        return ca.start.epochNanoseconds < cb.start.epochNanoseconds ? -1 : 1;
    }
    if (ca.end.epochNanoseconds !== cb.end.epochNanoseconds) {
        return ca.end.epochNanoseconds > cb.end.epochNanoseconds ? -1 : 1;
    }
    if (ca.bounds === cb.bounds) {
        return 0;
    }
    return ca.bounds === "[]" ? -1 : 1;
}

/**
 * Coalesces overlapping or abutting intervals into a minimal sorted list of
 * disjoint non-empty intervals.
 *
 * Time complexity: O(n log n).
 *
 * @param intervals - Iterable of intervals of the same kind.
 * @returns Sorted array of merged intervals.
 * @throws {TypeError} If `intervals` is not iterable or contains invalid/mismatched intervals.
 */
export function merge<I extends AnyInterval>(intervals: Iterable<I>): I[] {
    assertIterable<I>(intervals, "intervals");
    const items: I[] = [];
    let expectedKind: IntervalKind | null = null;
    for (const iv of intervals) {
        assertInterval(iv, "interval");
        if (expectedKind === null) {
            expectedKind = iv.kind;
        } else if (iv.kind !== expectedKind) {
            throw new TypeError(
                `Cannot merge intervals of different kinds ("${expectedKind}" and "${iv.kind}").`
            );
        }
        if (!isEmptyInterval(iv)) {
            items.push(iv);
        }
    }
    if (items.length <= 1) {
        return items;
    }
    items.sort(compareIntervalStarts);
    const merged: I[] = [items[0]!];
    for (let i = 1; i < items.length; i++) {
        const prev = merged[merged.length - 1]!;
        const curr = items[i]!;
        const combined = union(prev, curr);
        if (combined !== null) {
            merged[merged.length - 1] = combined;
        } else {
            merged.push(curr);
        }
    }
    return merged;
}

/**
 * Returns the uncovered gaps between intervals in ascending order.
 * When `bounds` is provided, returns all uncovered sub-intervals within `bounds`.
 * When `bounds` is omitted, returns only the gaps strictly between consecutive
 * merged intervals.
 *
 * Time complexity: O(n log n).
 *
 * @param intervals - Iterable of intervals of the same kind.
 * @param bounds - Optional enclosing bounding interval of the same kind.
 * @returns Sorted array of gap intervals.
 * @throws {TypeError} If `intervals` or `bounds` is invalid or of mismatched kinds.
 */
export function gaps<I extends AnyInterval>(
    intervals: Iterable<I>,
    bounds?: I
): I[] {
    const merged = merge(intervals);
    if (bounds !== undefined) {
        assertInterval(bounds, "bounds");
        if (merged.length > 0 && merged[0]!.kind !== bounds.kind) {
            throw new TypeError(
                `Cannot compute gaps with bounds of kind "${bounds.kind}" for intervals of kind "${merged[0]!.kind}".`
            );
        }
        if (isEmptyInterval(bounds)) {
            return [];
        }
        let remaining: I[] = [bounds];
        for (const iv of merged) {
            const next: I[] = [];
            for (const piece of remaining) {
                next.push(...subtract(piece, iv));
            }
            remaining = next;
            if (remaining.length === 0) {
                break;
            }
        }
        return remaining;
    }

    if (merged.length < 2) {
        return [];
    }

    const result: I[] = [];
    for (let i = 0; i < merged.length - 1; i++) {
        const left = merged[i]!;
        const right = merged[i + 1]!;
        if (left.kind === "date") {
            const gapStart = dateExclEnd(left);
            const gapExclEnd = (right as DateRange).start;
            result.push(
                makeDateRangeFromExcl(gapStart, gapExclEnd, left.bounds) as I
            );
        } else {
            const cl = left as InstantInterval | ZonedInterval;
            const cr = right as InstantInterval | ZonedInterval;
            const gapStart =
                cl.bounds === "[]"
                    ? cl.end.epochNanoseconds + 1n
                    : cl.end.epochNanoseconds;
            const gapEnd = cr.start.epochNanoseconds;
            if (gapStart < gapEnd) {
                result.push(makeContinuous(cl, gapStart, gapEnd, "[)") as I);
            }
        }
    }
    return result;
}

/**
 * Clamps `value` to lie within `interval`.
 *
 * - For `DateRange` with `"[)"`, the upper clamp is `end.subtract({ days: 1 })`
 *   so the returned date is guaranteed to satisfy `contains(interval, result)`.
 * - For continuous intervals (`InstantInterval`, `ZonedInterval`), clamps to
 *   `[interval.start, interval.end]`.
 *
 * @param value - Temporal point of the matching type.
 * @param interval - Non-empty bounding interval.
 * @returns The clamped Temporal point.
 * @throws {TypeError} If `interval` or `value` is invalid or of mismatched type.
 * @throws {RangeError} If `interval` is empty.
 */
export function clampInterval<I extends AnyInterval>(
    value: IntervalEndpoint<I>,
    interval: I
): IntervalEndpoint<I> {
    assertInterval(interval, "interval");
    if (isEmptyInterval(interval)) {
        throw new RangeError("Cannot clamp a value to an empty interval.");
    }
    if (interval.kind === "date") {
        assertPlainDate(value, "value");
        const maxDate =
            interval.bounds === "[)"
                ? interval.end.subtract({ days: 1 })
                : interval.end;
        if (Temporal.PlainDate.compare(value, interval.start) < 0) {
            return interval.start as IntervalEndpoint<I>;
        }
        if (Temporal.PlainDate.compare(value, maxDate) > 0) {
            return maxDate as IntervalEndpoint<I>;
        }
        return value;
    }
    if (interval.kind === "instant") {
        assertInstant(value, "value");
    } else {
        assertZonedDateTime(value, "value");
    }
    const ns = value.epochNanoseconds;
    if (ns < interval.start.epochNanoseconds) {
        return interval.start as IntervalEndpoint<I>;
    }
    if (ns > interval.end.epochNanoseconds) {
        return interval.end as IntervalEndpoint<I>;
    }
    return value;
}

/**
 * Splits `interval` into contiguous chunks of duration `step`.
 * The final chunk is truncated to `interval.end` when `interval` is not an
 * exact multiple of `step`.
 *
 * @param interval - Interval to split.
 * @param step - Strictly positive `Temporal.Duration` or `Temporal.DurationLike`.
 * @returns Array of contiguous sub-intervals covering `interval`.
 * @throws {TypeError} If `interval` or `step` is invalid.
 * @throws {RangeError} If `step` is zero, negative, or does not advance the interval's endpoint type.
 * @example
 * ```ts
 * import { instantInterval, splitBy } from "stellar-time/interval";
 *
 * const window = instantInterval(
 *     Temporal.Instant.from("2026-06-15T09:00:00Z"),
 *     Temporal.Instant.from("2026-06-15T11:30:00Z")
 * );
 * const slots = splitBy(window, { hours: 1 }); // 09:00-10:00, 10:00-11:00, 11:00-11:30
 * ```
 */
export function splitBy<I extends AnyInterval>(
    interval: I,
    step: Temporal.Duration | Temporal.DurationLike
): I[] {
    assertInterval(interval, "interval");
    const duration = isDuration(step) ? step : Temporal.Duration.from(step);
    if (duration.sign <= 0) {
        throw new RangeError("Expected step duration to be strictly positive.");
    }
    if (isEmptyInterval(interval)) {
        return [];
    }

    if (interval.kind === "date") {
        const exclEnd = dateExclEnd(interval);
        const chunks: DateRange[] = [];
        let cursor = interval.start;
        while (Temporal.PlainDate.compare(cursor, exclEnd) < 0) {
            const next = cursor.add(duration);
            if (Temporal.PlainDate.compare(next, cursor) <= 0) {
                throw new RangeError(
                    "Expected step duration to advance Temporal.PlainDate by at least 1 day."
                );
            }
            const chunkExcl =
                Temporal.PlainDate.compare(next, exclEnd) < 0 ? next : exclEnd;
            chunks.push(
                makeDateRangeFromExcl(cursor, chunkExcl, interval.bounds)
            );
            cursor = chunkExcl;
        }
        return chunks as I[];
    }

    if (interval.kind === "instant") {
        const chunks: InstantInterval[] = [];
        let cursor = interval.start;
        if (
            cursor.epochNanoseconds === interval.end.epochNanoseconds &&
            interval.bounds === "[]"
        ) {
            return [interval];
        }
        while (cursor.epochNanoseconds < interval.end.epochNanoseconds) {
            const next = cursor.add(duration);
            if (next.epochNanoseconds <= cursor.epochNanoseconds) {
                throw new RangeError(
                    "Expected step duration to advance Temporal.Instant."
                );
            }
            const isLast =
                next.epochNanoseconds >= interval.end.epochNanoseconds;
            const chunkEnd = isLast ? interval.end : next;
            const chunkBounds: IntervalBounds = isLast ? interval.bounds : "[)";
            chunks.push(
                Object.freeze({
                    kind: "instant",
                    start: cursor,
                    end: chunkEnd,
                    bounds: chunkBounds,
                })
            );
            cursor = chunkEnd;
        }
        return chunks as I[];
    }

    const chunks: ZonedInterval[] = [];
    let cursor = interval.start;
    if (
        cursor.epochNanoseconds === interval.end.epochNanoseconds &&
        interval.bounds === "[]"
    ) {
        return [interval];
    }
    while (cursor.epochNanoseconds < interval.end.epochNanoseconds) {
        const next = cursor.add(duration);
        if (next.epochNanoseconds <= cursor.epochNanoseconds) {
            throw new RangeError(
                "Expected step duration to advance Temporal.ZonedDateTime."
            );
        }
        const isLast = next.epochNanoseconds >= interval.end.epochNanoseconds;
        const chunkEnd = isLast ? interval.end : next;
        const chunkBounds: IntervalBounds = isLast ? interval.bounds : "[)";
        chunks.push(
            Object.freeze({
                kind: "zoned",
                start: cursor,
                end: chunkEnd,
                bounds: chunkBounds,
            })
        );
        cursor = chunkEnd;
    }
    return chunks as I[];
}

/**
 * Lazily yields every calendar `Temporal.PlainDate` covered by a `DateRange` or
 * `ZonedInterval` in ascending order.
 *
 * @param interval - A `DateRange` or `ZonedInterval`.
 * @yields Each `Temporal.PlainDate` covered by `interval`.
 * @throws {TypeError} If `interval` is not a `DateRange` or `ZonedInterval`.
 */
export function* eachDay(
    interval: DateRange | ZonedInterval
): Generator<Temporal.PlainDate> {
    assertInterval(interval, "interval");
    if ((interval.kind as string) === "instant") {
        throw new TypeError(
            "Expected interval to be a DateRange or ZonedInterval (InstantInterval has no calendar time zone)."
        );
    }
    if (isEmptyInterval(interval)) {
        return;
    }

    if (interval.kind === "date") {
        const exclEnd = dateExclEnd(interval);
        let cursor = interval.start;
        while (Temporal.PlainDate.compare(cursor, exclEnd) < 0) {
            yield cursor;
            cursor = cursor.add({ days: 1 });
        }
        return;
    }

    const startDate = interval.start.toPlainDate();
    const lastIncluded =
        interval.bounds === "[)"
            ? Temporal.Instant.fromEpochNanoseconds(
                  interval.end.epochNanoseconds - 1n
              ).toZonedDateTimeISO(interval.start.timeZoneId)
            : interval.end;
    const endDate = lastIncluded.toPlainDate();
    let cursor = startDate;
    while (Temporal.PlainDate.compare(cursor, endDate) <= 0) {
        yield cursor;
        cursor = cursor.add({ days: 1 });
    }
}

/**
 * Lazily yields hourly timestamps stepping by `{ hours: 1 }` from `interval.start`
 * within `interval` (respecting `"[)"` vs `"[]"` bounds and DST transitions for `ZonedInterval`).
 *
 * @param interval - An `InstantInterval` or `ZonedInterval`.
 * @yields Each hourly `Temporal.Instant` or `Temporal.ZonedDateTime` within `interval`.
 * @throws {TypeError} If `interval` is not an `InstantInterval` or `ZonedInterval`.
 */
export function eachHour(
    interval: InstantInterval
): Generator<Temporal.Instant>;
export function eachHour(
    interval: ZonedInterval
): Generator<Temporal.ZonedDateTime>;
export function eachHour(
    interval: InstantInterval | ZonedInterval
): Generator<Temporal.Instant | Temporal.ZonedDateTime>;
export function* eachHour(
    interval: InstantInterval | ZonedInterval
): Generator<Temporal.Instant | Temporal.ZonedDateTime> {
    assertInterval(interval, "interval");
    if ((interval.kind as string) === "date") {
        throw new TypeError(
            "Expected interval to be an InstantInterval or ZonedInterval."
        );
    }
    if (isEmptyInterval(interval)) {
        return;
    }

    const endNs = interval.end.epochNanoseconds;
    const inclusive = interval.bounds === "[]";
    if (interval.kind === "instant") {
        let cursor = interval.start;
        while (
            inclusive
                ? cursor.epochNanoseconds <= endNs
                : cursor.epochNanoseconds < endNs
        ) {
            yield cursor;
            cursor = cursor.add({ hours: 1 });
        }
        return;
    }

    let cursor = interval.start;
    while (
        inclusive
            ? cursor.epochNanoseconds <= endNs
            : cursor.epochNanoseconds < endNs
    ) {
        yield cursor;
        cursor = cursor.add({ hours: 1 });
    }
}
