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
    if (typeof bounds !== "string") {
        throw new TypeError('Expected bounds to be a string ("[)" or "[]").');
    }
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
    if (
        a.kind === "zoned" &&
        a.start.timeZoneId !== (b as ZonedInterval).start.timeZoneId
    ) {
        throw new RangeError(
            `Cannot combine ZonedIntervals with different timeZoneId values ("${a.start.timeZoneId}" and "${(b as ZonedInterval).start.timeZoneId}").`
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

const MAX_EPOCH_NS = 8_640_000_000_000_000_000_000n;

function instantExclEnd(interval: InstantInterval | ZonedInterval): bigint {
    return interval.bounds === "[]"
        ? interval.end.epochNanoseconds + 1n
        : interval.end.epochNanoseconds;
}

function makeContinuousFromExcl<I extends InstantInterval | ZonedInterval>(
    template: I,
    startNs: bigint,
    exclEndNs: bigint,
    bounds: IntervalBounds
): I {
    let endNs: bigint;
    let outBounds: IntervalBounds;
    if (bounds === "[]") {
        endNs = exclEndNs - 1n;
        outBounds = "[]";
    } else if (exclEndNs > MAX_EPOCH_NS) {
        endNs = MAX_EPOCH_NS;
        outBounds = "[]";
    } else {
        endNs = exclEndNs;
        outBounds = "[)";
    }

    if (template.kind === "instant") {
        return Object.freeze({
            kind: "instant",
            start: Temporal.Instant.fromEpochNanoseconds(startNs),
            end: Temporal.Instant.fromEpochNanoseconds(endNs),
            bounds: outBounds,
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
        bounds: outBounds,
    }) as I;
}

function continuousOverlaps(
    a: InstantInterval | ZonedInterval,
    b: InstantInterval | ZonedInterval
): boolean {
    if (isEmptyInterval(a) || isEmptyInterval(b)) {
        return false;
    }
    return (
        a.start.epochNanoseconds < instantExclEnd(b) &&
        b.start.epochNanoseconds < instantExclEnd(a)
    );
}

function continuousAbuts(
    a: InstantInterval | ZonedInterval,
    b: InstantInterval | ZonedInterval
): boolean {
    if (isEmptyInterval(a) || isEmptyInterval(b)) {
        return false;
    }
    return (
        instantExclEnd(a) === b.start.epochNanoseconds ||
        instantExclEnd(b) === a.start.epochNanoseconds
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
        return (
            inner.start.epochNanoseconds >= outer.start.epochNanoseconds &&
            instantExclEnd(inner) <= instantExclEnd(outer)
        );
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
        if (target.timeZoneId !== interval.start.timeZoneId) {
            throw new RangeError(
                `Expected target to share timeZoneId "${interval.start.timeZoneId}" (got "${target.timeZoneId}").`
            );
        }
    }

    if (isEmptyInterval(interval)) {
        return false;
    }
    const ns = target.epochNanoseconds;
    return (
        ns >= interval.start.epochNanoseconds && ns < instantExclEnd(interval)
    );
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
    const aExcl = instantExclEnd(ca);
    const bStart = cb.start.epochNanoseconds;
    const bExcl = instantExclEnd(cb);
    const startNs = aStart >= bStart ? aStart : bStart;
    let exclEndNs: bigint;
    let bounds: IntervalBounds;
    if (aExcl < bExcl) {
        exclEndNs = aExcl;
        bounds = ca.bounds;
    } else if (bExcl < aExcl) {
        exclEndNs = bExcl;
        bounds = cb.bounds;
    } else {
        exclEndNs = aExcl;
        bounds = ca.bounds === "[)" || cb.bounds === "[)" ? "[)" : "[]";
    }
    return makeContinuousFromExcl(ca, startNs, exclEndNs, bounds) as I;
}

/**
 * Returns the single contiguous union of `a` and `b` if they overlap or abut,
 * or `null` if there is a gap between them.
 *
 * @param a - First interval.
 * @param b - Second interval of the same kind.
 * @returns The merged interval, or `null` if disjoint and non-abutting.
 * @throws {TypeError} If `a` or `b` is invalid or of different kinds.
 * @throws {RangeError} If `ZonedInterval` inputs have different `timeZoneId` values.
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
    const aExcl = instantExclEnd(ca);
    const bStart = cb.start.epochNanoseconds;
    const bExcl = instantExclEnd(cb);
    const startNs = aStart <= bStart ? aStart : bStart;
    let exclEndNs: bigint;
    let bounds: IntervalBounds;
    if (aExcl > bExcl) {
        exclEndNs = aExcl;
        bounds = ca.bounds;
    } else if (bExcl > aExcl) {
        exclEndNs = bExcl;
        bounds = cb.bounds;
    } else {
        exclEndNs = aExcl;
        bounds = ca.bounds === "[)" || cb.bounds === "[)" ? "[)" : "[]";
    }
    return makeContinuousFromExcl(ca, startNs, exclEndNs, bounds) as I;
}

/**
 * Subtracts interval `b` from interval `a`, returning `0`, `1`, or `2` remaining
 * non-empty intervals in ascending order.
 *
 * @param a - Minuend interval.
 * @param b - Subtrahend interval of the same kind.
 * @returns Array of remaining intervals after removing `b` from `a`.
 * @throws {TypeError} If `a` or `b` is invalid or of different kinds.
 * @throws {RangeError} If `ZonedInterval` inputs have different `timeZoneId` values.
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
    const aExcl = instantExclEnd(ca);
    const bStart = cb.start.epochNanoseconds;
    const bExcl = instantExclEnd(cb);
    const result: (InstantInterval | ZonedInterval)[] = [];

    if (aStart < bStart) {
        result.push(makeContinuousFromExcl(ca, aStart, bStart, "[)"));
    }
    if (bExcl < aExcl) {
        result.push(makeContinuousFromExcl(ca, bExcl, aExcl, ca.bounds));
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
    const aExcl = instantExclEnd(ca);
    const bExcl = instantExclEnd(cb);
    if (aExcl !== bExcl) {
        return aExcl > bExcl ? -1 : 1;
    }
    return 0;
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
 * @throws {RangeError} If `ZonedInterval` inputs have different `timeZoneId` values.
 */
export function merge<I extends AnyInterval>(intervals: Iterable<I>): I[] {
    assertIterable<I>(intervals, "intervals");
    const items: I[] = [];
    let expectedKind: IntervalKind | null = null;
    let expectedTimeZoneId: string | null = null;
    for (const iv of intervals) {
        assertInterval(iv, "interval");
        if (expectedKind === null) {
            expectedKind = iv.kind;
            if (iv.kind === "zoned") {
                expectedTimeZoneId = iv.start.timeZoneId;
            }
        } else if (iv.kind !== expectedKind) {
            throw new TypeError(
                `Cannot merge intervals of different kinds ("${expectedKind}" and "${iv.kind}").`
            );
        } else if (
            iv.kind === "zoned" &&
            iv.start.timeZoneId !== expectedTimeZoneId
        ) {
            throw new RangeError(
                `Cannot merge ZonedIntervals with different timeZoneId values ("${String(expectedTimeZoneId)}" and "${iv.start.timeZoneId}").`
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
 * @throws {RangeError} If `ZonedInterval` inputs have different `timeZoneId` values.
 */
export function gaps<I extends AnyInterval>(
    intervals: Iterable<I>,
    bounds?: I
): I[] {
    assertIterable<I>(intervals, "intervals");
    if (bounds !== undefined) {
        assertInterval(bounds, "bounds");
    }

    const validated: I[] = [];
    for (const iv of intervals) {
        assertInterval(iv, "interval");
        if (bounds !== undefined) {
            if (iv.kind !== bounds.kind) {
                throw new TypeError(
                    `Cannot compute gaps with bounds of kind "${bounds.kind}" for intervals of kind "${iv.kind}".`
                );
            }
            if (
                bounds.kind === "zoned" &&
                (iv as ZonedInterval).start.timeZoneId !==
                    bounds.start.timeZoneId
            ) {
                throw new RangeError(
                    `Cannot compute gaps with ZonedIntervals of different timeZoneId values ("${bounds.start.timeZoneId}" and "${(iv as ZonedInterval).start.timeZoneId}").`
                );
            }
        }
        validated.push(iv);
    }

    const merged = merge(validated);

    if (bounds !== undefined) {
        if (isEmptyInterval(bounds)) {
            return [];
        }
        if (bounds.kind === "date") {
            const result: DateRange[] = [];
            let cursor = bounds.start;
            const boundsExcl = dateExclEnd(bounds);
            for (const iv of merged as DateRange[]) {
                const ivExcl = dateExclEnd(iv);
                if (Temporal.PlainDate.compare(ivExcl, cursor) <= 0) {
                    continue;
                }
                if (Temporal.PlainDate.compare(iv.start, boundsExcl) >= 0) {
                    break;
                }
                if (Temporal.PlainDate.compare(iv.start, cursor) > 0) {
                    const gapExcl =
                        Temporal.PlainDate.compare(iv.start, boundsExcl) < 0
                            ? iv.start
                            : boundsExcl;
                    result.push(
                        makeDateRangeFromExcl(cursor, gapExcl, bounds.bounds)
                    );
                }
                if (Temporal.PlainDate.compare(ivExcl, cursor) > 0) {
                    cursor = ivExcl;
                }
            }
            if (Temporal.PlainDate.compare(cursor, boundsExcl) < 0) {
                result.push(
                    makeDateRangeFromExcl(cursor, boundsExcl, bounds.bounds)
                );
            }
            return result as I[];
        }

        const cBounds = bounds as InstantInterval | ZonedInterval;
        const result: (InstantInterval | ZonedInterval)[] = [];
        let cursor = cBounds.start.epochNanoseconds;
        const boundsExcl = instantExclEnd(cBounds);
        for (const iv of merged as (InstantInterval | ZonedInterval)[]) {
            const ivStart = iv.start.epochNanoseconds;
            const ivExcl = instantExclEnd(iv);
            if (ivExcl <= cursor) {
                continue;
            }
            if (ivStart >= boundsExcl) {
                break;
            }
            if (ivStart > cursor) {
                const gapExcl = ivStart < boundsExcl ? ivStart : boundsExcl;
                result.push(
                    makeContinuousFromExcl(cBounds, cursor, gapExcl, "[)")
                );
            }
            if (ivExcl > cursor) {
                cursor = ivExcl;
            }
        }
        if (cursor < boundsExcl) {
            result.push(
                makeContinuousFromExcl(
                    cBounds,
                    cursor,
                    boundsExcl,
                    cBounds.bounds
                )
            );
        }
        return result as I[];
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
            const gapStart = instantExclEnd(cl);
            const gapEnd = cr.start.epochNanoseconds;
            if (gapStart < gapEnd) {
                result.push(
                    makeContinuousFromExcl(cl, gapStart, gapEnd, "[)") as I
                );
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
        if (value.timeZoneId !== interval.start.timeZoneId) {
            throw new RangeError(
                `Expected value to share timeZoneId "${interval.start.timeZoneId}" (got "${value.timeZoneId}").`
            );
        }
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
export function eachDay(
    interval: DateRange | ZonedInterval
): Generator<Temporal.PlainDate, void, undefined> {
    assertInterval(interval, "interval");
    if ((interval.kind as string) === "instant") {
        throw new TypeError(
            "Expected interval to be a DateRange or ZonedInterval (InstantInterval has no calendar time zone)."
        );
    }
    return (function* iterateDays(): Generator<
        Temporal.PlainDate,
        void,
        undefined
    > {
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
    })();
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
): Generator<Temporal.Instant, void, undefined>;
export function eachHour(
    interval: ZonedInterval
): Generator<Temporal.ZonedDateTime, void, undefined>;
export function eachHour(
    interval: InstantInterval | ZonedInterval
): Generator<Temporal.Instant | Temporal.ZonedDateTime, void, undefined>;
export function eachHour(
    interval: InstantInterval | ZonedInterval
): Generator<Temporal.Instant | Temporal.ZonedDateTime, void, undefined> {
    assertInterval(interval, "interval");
    if ((interval.kind as string) === "date") {
        throw new TypeError(
            "Expected interval to be an InstantInterval or ZonedInterval."
        );
    }
    return (function* iterateHours(): Generator<
        Temporal.Instant | Temporal.ZonedDateTime,
        void,
        undefined
    > {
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
    })();
}

/**
 * Returns the exact `Temporal.Duration` spanned by `interval`.
 *
 * - For `DateRange`, returns the number of calendar days covered (`P0D` when empty,
 *   including `end` when `bounds === "[]"` and excluding `end` when `bounds === "[)"`).
 * - For `InstantInterval` and `ZonedInterval`, returns the exact elapsed duration
 *   from `start` to `end` (DST-safe on 23-hour and 25-hour days).
 *
 * @param interval - A `DateRange`, `InstantInterval`, or `ZonedInterval`.
 * @returns The exact `Temporal.Duration` of `interval`.
 * @throws {TypeError} If `interval` is not a valid interval.
 * @example
 * ```ts
 * import { dateRange, intervalDuration } from "stellar-time/interval";
 *
 * intervalDuration(
 *     dateRange(
 *         Temporal.PlainDate.from("2026-06-01"),
 *         Temporal.PlainDate.from("2026-06-03")
 *     )
 * ).days; // 3
 * ```
 */
export function intervalDuration(interval: AnyInterval): Temporal.Duration {
    assertInterval(interval, "interval");
    if (interval.kind === "date") {
        if (isEmptyInterval(interval)) {
            return Temporal.Duration.from({ days: 0 });
        }
        return interval.start.until(dateExclEnd(interval));
    }
    if (interval.kind === "instant") {
        return interval.start.until(interval.end);
    }
    return interval.start.until(interval.end);
}

function validateIntervalPairCollections<I extends AnyInterval>(
    first: Iterable<I>,
    second: Iterable<I>,
    nameFirst: string,
    nameSecond: string
): { mergedFirst: I[]; mergedSecond: I[] } {
    assertIterable<I>(first, nameFirst);
    assertIterable<I>(second, nameSecond);

    const listA: I[] = [];
    const listB: I[] = [];
    let expectedKind: IntervalKind | null = null;
    let expectedTimeZoneId: string | null = null;

    const inspect = (iv: I): void => {
        assertInterval(iv, "interval");
        if (expectedKind === null) {
            expectedKind = iv.kind;
            if (iv.kind === "zoned") {
                expectedTimeZoneId = iv.start.timeZoneId;
            }
        } else if (iv.kind !== expectedKind) {
            throw new TypeError(
                `Cannot combine intervals of different kinds ("${expectedKind}" and "${iv.kind}").`
            );
        } else if (
            iv.kind === "zoned" &&
            iv.start.timeZoneId !== expectedTimeZoneId
        ) {
            throw new RangeError(
                `Cannot combine ZonedIntervals with different timeZoneId values ("${String(expectedTimeZoneId)}" and "${iv.start.timeZoneId}").`
            );
        }
    };

    for (const iv of first) {
        inspect(iv);
        listA.push(iv);
    }
    for (const iv of second) {
        inspect(iv);
        listB.push(iv);
    }

    return {
        mergedFirst: merge(listA),
        mergedSecond: merge(listB),
    };
}

function compareExclEnds(a: AnyInterval, b: AnyInterval): number {
    if (a.kind === "date") {
        return Temporal.PlainDate.compare(
            dateExclEnd(a),
            dateExclEnd(b as DateRange)
        );
    }
    const aEnd = instantExclEnd(a as InstantInterval | ZonedInterval);
    const bEnd = instantExclEnd(b as InstantInterval | ZonedInterval);
    return aEnd < bEnd ? -1 : aEnd > bEnd ? 1 : 0;
}

function endsBeforeOrAtStart(a: AnyInterval, b: AnyInterval): boolean {
    if (a.kind === "date") {
        return (
            Temporal.PlainDate.compare(
                dateExclEnd(a),
                (b as DateRange).start
            ) <= 0
        );
    }
    const aEnd = instantExclEnd(a as InstantInterval | ZonedInterval);
    const bStart = (b as InstantInterval | ZonedInterval).start
        .epochNanoseconds;
    return aEnd <= bStart;
}

/**
 * Subtracts all intervals in `removals` from all intervals in `base`, returning
 * a minimal sorted array of remaining disjoint intervals.
 *
 * Ideal for availability / free-busy calculations (e.g., working-hour windows
 * minus booked meetings and blackouts).
 *
 * Time complexity: O((n + m) log(n + m)).
 *
 * @param base - Iterable of base intervals of the same kind.
 * @param removals - Iterable of intervals to remove from `base`.
 * @returns Sorted array of remaining disjoint intervals.
 * @throws {TypeError} If either argument is not iterable or contains invalid/mismatched intervals.
 * @throws {RangeError} If `ZonedInterval` inputs have different `timeZoneId` values.
 * @example
 * ```ts
 * import { instantInterval, subtractAll } from "stellar-time/interval";
 *
 * const work = [
 *     instantInterval(
 *         Temporal.Instant.from("2026-06-15T09:00:00Z"),
 *         Temporal.Instant.from("2026-06-15T17:00:00Z")
 *     ),
 * ];
 * const busy = [
 *     instantInterval(
 *         Temporal.Instant.from("2026-06-15T10:00:00Z"),
 *         Temporal.Instant.from("2026-06-15T11:00:00Z")
 *     ),
 *     instantInterval(
 *         Temporal.Instant.from("2026-06-15T13:00:00Z"),
 *         Temporal.Instant.from("2026-06-15T14:00:00Z")
 *     ),
 * ];
 * const free = subtractAll(work, busy); // 09-10, 11-13, 14-17
 * ```
 */
export function subtractAll<I extends AnyInterval>(
    base: Iterable<I>,
    removals: Iterable<I>
): I[] {
    const { mergedFirst: mergedBase, mergedSecond: mergedRemovals } =
        validateIntervalPairCollections(base, removals, "base", "removals");

    if (mergedBase.length === 0) {
        return [];
    }
    if (mergedRemovals.length === 0) {
        return mergedBase;
    }

    const result: I[] = [];
    let rIdx = 0;

    for (const baseIv of mergedBase) {
        let current: I | null = baseIv;

        while (
            rIdx < mergedRemovals.length &&
            endsBeforeOrAtStart(mergedRemovals[rIdx]!, current)
        ) {
            rIdx++;
        }

        while (rIdx < mergedRemovals.length && current !== null) {
            const rem = mergedRemovals[rIdx]!;
            if (endsBeforeOrAtStart(current, rem)) {
                break;
            }
            const pieces: I[] = subtract(current, rem);
            if (pieces.length === 0) {
                current = null;
                break;
            }
            if (pieces.length === 2) {
                result.push(pieces[0]!);
                current = pieces[1]!;
                rIdx++;
            } else {
                const only = pieces[0]!;
                if (compareExclEnds(rem, current) >= 0) {
                    // Removal covered the tail of current; keep prefix and stop for this base.
                    result.push(only);
                    current = null;
                    break;
                }
                // Removal covered the head of current; advance removal and continue trimming.
                current = only;
                rIdx++;
            }
        }

        if (current !== null) {
            result.push(current);
        }
    }

    return result;
}

/**
 * Returns the set intersection of two interval collections as a minimal sorted
 * array of disjoint intervals.
 *
 * Ideal for finding mutual availability across multiple schedules.
 *
 * Time complexity: O((n + m) log(n + m)).
 *
 * @param a - First iterable of intervals of the same kind.
 * @param b - Second iterable of intervals of the same kind.
 * @returns Sorted array of overlapping intervals present in both `a` and `b`.
 * @throws {TypeError} If either argument is not iterable or contains invalid/mismatched intervals.
 * @throws {RangeError} If `ZonedInterval` inputs have different `timeZoneId` values.
 * @example
 * ```ts
 * import { dateRange, intersectAll } from "stellar-time/interval";
 *
 * const a = [
 *     dateRange(
 *         Temporal.PlainDate.from("2026-06-01"),
 *         Temporal.PlainDate.from("2026-06-10")
 *     ),
 * ];
 * const b = [
 *     dateRange(
 *         Temporal.PlainDate.from("2026-06-05"),
 *         Temporal.PlainDate.from("2026-06-15")
 *     ),
 * ];
 * const common = intersectAll(a, b); // [2026-06-05..2026-06-10]
 * ```
 */
export function intersectAll<I extends AnyInterval>(
    a: Iterable<I>,
    b: Iterable<I>
): I[] {
    const { mergedFirst: mergedA, mergedSecond: mergedB } =
        validateIntervalPairCollections(a, b, "a", "b");

    if (mergedA.length === 0 || mergedB.length === 0) {
        return [];
    }

    const result: I[] = [];
    let i = 0;
    let j = 0;

    while (i < mergedA.length && j < mergedB.length) {
        const ivA = mergedA[i]!;
        const ivB = mergedB[j]!;
        const hit = intersection(ivA, ivB);
        if (hit !== null) {
            result.push(hit);
        }
        if (compareExclEnds(ivA, ivB) <= 0) {
            i++;
        } else {
            j++;
        }
    }

    return result;
}
