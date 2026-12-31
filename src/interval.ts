import { epochDay } from "./internal/dates.js";
import { DAY_NS, MAX_DAY, MAX_NS } from "./internal/limits.js";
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

/** `"[)"` includes only the lower endpoint; `"[]"` includes both endpoints. */
export type IntervalBounds = "[)" | "[]";

/** Discriminant tag for interval value objects. */
export type IntervalKind = "date" | "instant" | "zoned";

/** Immutable calendar date range with matching calendar IDs. */
export interface DateRange {
    readonly kind: "date";
    readonly start: Temporal.PlainDate;
    readonly end: Temporal.PlainDate;
    readonly bounds: IntervalBounds;
}

/** Immutable exact-time interval backed by `Temporal.Instant`. */
export interface InstantInterval {
    readonly kind: "instant";
    readonly start: Temporal.Instant;
    readonly end: Temporal.Instant;
    readonly bounds: IntervalBounds;
}

/** Immutable zoned interval with matching calendar and time zone IDs. */
export interface ZonedInterval {
    readonly kind: "zoned";
    readonly start: Temporal.ZonedDateTime;
    readonly end: Temporal.ZonedDateTime;
    readonly bounds: IntervalBounds;
}

/** Union of all supported interval value objects. */
export type AnyInterval = DateRange | InstantInterval | ZonedInterval;

/** Base Temporal endpoint class corresponding to an interval type. */
export type IntervalEndpoint<I extends AnyInterval> = I extends DateRange
    ? Temporal.PlainDate
    : I extends InstantInterval
      ? Temporal.Instant
      : Temporal.ZonedDateTime;

// Derived intervals retain the family, not additional fields on structural inputs.
type Result<I extends AnyInterval> = Extract<AnyInterval, { kind: I["kind"] }>;

function assertBounds(bounds: unknown): asserts bounds is IntervalBounds {
    if (typeof bounds !== "string") {
        throw new TypeError('Expected bounds to be a string ("[)" or "[]").');
    }
    if (bounds !== "[)" && bounds !== "[]") {
        throw new RangeError(
            `Invalid interval bounds "${bounds}". Expected "[)" or "[]".`
        );
    }
}

function assertCalendar(
    a: Temporal.PlainDate | Temporal.ZonedDateTime,
    b: Temporal.PlainDate | Temporal.ZonedDateTime
): void {
    if (a.calendarId !== b.calendarId) {
        throw new RangeError(
            `Expected matching calendarId values, got "${a.calendarId}" and "${b.calendarId}".`
        );
    }
}

function assertZone(
    a: Temporal.ZonedDateTime,
    b: Temporal.ZonedDateTime
): void {
    if (a.timeZoneId !== b.timeZoneId) {
        throw new RangeError(
            `Expected matching timeZoneId values, got "${a.timeZoneId}" and "${b.timeZoneId}".`
        );
    }
}

function assertPoint(
    interval: AnyInterval,
    value: unknown,
    name: string
): asserts value is AnyInterval["start"] {
    if (interval.kind === "instant") {
        assertInstant(value, name);
        return;
    }
    if (interval.kind === "date") {
        assertPlainDate(value, name);
    } else {
        assertZonedDateTime(value, name);
        assertZone(interval.start, value);
    }
    assertCalendar(interval.start, value);
}

function assertInterval(
    value: unknown,
    name: string
): asserts value is AnyInterval {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new TypeError(`Expected ${name} to be an interval object.`);
    }
    const iv = value as AnyInterval;
    assertBounds(iv.bounds);
    if (iv.kind === "date") assertPlainDate(iv.start, `${name}.start`);
    else if (iv.kind === "instant") assertInstant(iv.start, `${name}.start`);
    else if (iv.kind === "zoned")
        assertZonedDateTime(iv.start, `${name}.start`);
    else
        throw new TypeError(
            `Expected ${name}.kind to be "date", "instant" or "zoned".`
        );
    assertPoint(iv, iv.end, `${name}.end`);
    const reversed =
        iv.kind === "date"
            ? Temporal.PlainDate.compare(iv.start, iv.end) > 0
            : iv.start.epochNanoseconds > iv.end.epochNanoseconds;
    if (reversed)
        throw new RangeError(
            `Expected ${name}.start to be less than or equal to ${name}.end.`
        );
}

function assertCompatible(a: AnyInterval, b: AnyInterval): void {
    if (a.kind !== b.kind)
        throw new TypeError(
            `Cannot combine intervals of different kinds ("${a.kind}" and "${b.kind}").`
        );
    assertPoint(a, b.start, "start");
}

function create<I extends AnyInterval>(iv: I): I {
    assertInterval(iv, "interval");
    return Object.freeze(iv);
}

/**
 * Creates a validated, immutable date range.
 * @param start - First date.
 * @param end - Upper date in the same calendar.
 * @param bounds - Endpoint semantics, default `"[]"`.
 * @returns A frozen date range.
 * @throws {TypeError} For non-PlainDate endpoints or non-string bounds.
 * @throws {RangeError} For reversed endpoints, differing calendars or invalid bounds.
 * @example
 * ```ts
 * import { dateRange } from "stellar-time/interval";
 * const d = Temporal.PlainDate.from("2026-01-01");
 * dateRange(d, d.add({ days: 2 })); // three dates
 * ```
 */
export function dateRange(
    start: Temporal.PlainDate,
    end: Temporal.PlainDate,
    bounds: IntervalBounds = "[]"
): DateRange {
    return create({ kind: "date", start, end, bounds });
}

/**
 * Creates a validated, immutable exact-time interval.
 * @param start - First instant.
 * @param end - Upper instant.
 * @param bounds - Endpoint semantics, default `"[)"`.
 * @returns A frozen instant interval.
 * @throws {TypeError} For non-Instant endpoints or non-string bounds.
 * @throws {RangeError} For reversed endpoints or invalid bounds.
 * @example
 * ```ts
 * import { instantInterval } from "stellar-time/interval";
 * const t = Temporal.Instant.from("2026-06-15T09:00Z");
 * instantInterval(t, t.add({ hours: 1 }));
 * ```
 */
export function instantInterval(
    start: Temporal.Instant,
    end: Temporal.Instant,
    bounds: IntervalBounds = "[)"
): InstantInterval {
    return create({ kind: "instant", start, end, bounds });
}

/**
 * Creates a validated, immutable zoned interval.
 * @param start - First zoned timestamp.
 * @param end - Upper timestamp in the same calendar and zone.
 * @param bounds - Endpoint semantics, default `"[)"`.
 * @returns A frozen zoned interval.
 * @throws {TypeError} For non-ZonedDateTime endpoints or non-string bounds.
 * @throws {RangeError} For reversed endpoints, differing calendar or zone IDs, or invalid bounds.
 * @example
 * ```ts
 * import { zonedInterval } from "stellar-time/interval";
 * const t = Temporal.ZonedDateTime.from("2026-06-15T09:00[America/New_York]");
 * zonedInterval(t, t.add({ hours: 1 }));
 * ```
 */
export function zonedInterval(
    start: Temporal.ZonedDateTime,
    end: Temporal.ZonedDateTime,
    bounds: IntervalBounds = "[)"
): ZonedInterval {
    return create({ kind: "zoned", start, end, bounds });
}

// Half-open coordinates allow a one-past-maximum sentinel without constructing
// a Temporal value there. Calendar days use ISO day numbers even for leap months.
const HOUR_NS = 3_600_000_000_000n;

function coordinate(point: AnyInterval["start"]): bigint {
    if (!isPlainDate(point)) return point.epochNanoseconds;
    return BigInt(epochDay(point));
}

function dateAt(day: bigint, calendar: string): Temporal.PlainDate {
    return new Temporal.PlainDate(1970, 1, 1)
        .add({ days: Number(day) })
        .withCalendar(calendar);
}

function pointAt(iv: AnyInterval, n: bigint): AnyInterval["start"] {
    if (iv.kind === "date") return dateAt(n, iv.start.calendarId);
    if (iv.kind === "instant") return Temporal.Instant.fromEpochNanoseconds(n);
    return new Temporal.ZonedDateTime(
        n,
        iv.start.timeZoneId,
        iv.start.calendarId
    );
}

interface Span {
    readonly source: AnyInterval;
    readonly start: bigint;
    readonly limit: bigint;
    // Known points at `start` and `limit`, reused to avoid rebuilding zoned values.
    readonly from?: AnyInterval["start"] | undefined;
    readonly to?: AnyInterval["start"] | undefined;
}

function span(source: AnyInterval): Span {
    return {
        source,
        start: coordinate(source.start),
        limit: coordinate(source.end) + (source.bounds === "[]" ? 1n : 0n),
    };
}

function pair(a: AnyInterval, b: AnyInterval): [Span, Span] {
    assertInterval(a, "a");
    assertInterval(b, "b");
    assertCompatible(a, b);
    return [span(a), span(b)];
}

function min(a: bigint, b: bigint): bigint {
    return a < b ? a : b;
}
function max(a: bigint, b: bigint): bigint {
    return a > b ? a : b;
}

function materialize<I extends AnyInterval>(s: Span): Result<I> {
    const { source, start, limit } = s;
    const closed =
        s.limit > (source.kind === "date" ? MAX_DAY : MAX_NS) ||
        (source.bounds === "[]" &&
            (source.kind === "date" || limit === coordinate(source.end) + 1n));
    const bounds = closed ? "[]" : "[)";
    const end = limit - (closed ? 1n : 0n);
    if (
        bounds === source.bounds &&
        start === coordinate(source.start) &&
        end === coordinate(source.end) &&
        Object.isFrozen(source)
    ) {
        return source as Result<I>;
    }
    return Object.freeze({
        kind: source.kind,
        start: s.from ?? pointAt(source, start),
        end: (!closed && s.to) || pointAt(source, end),
        bounds,
    }) as Result<I>;
}

function nonempty(s: Span): boolean {
    return s.start < s.limit;
}

function common(a: Span, b: Span): Span | null {
    const start = max(a.start, b.start),
        limit = min(a.limit, b.limit);
    return start < limit
        ? { start, limit, source: endStyle(a, b, limit) }
        : null;
}

// Dates retain the left operand's style. Exact times follow the contributing
// upper endpoint, preferring half-open on equivalent representations.
function endStyle(a: Span, b: Span, limit: bigint): AnyInterval {
    if (a.source.kind === "date") return a.source;
    if (a.limit === b.limit)
        return a.source.bounds === "[)" ? a.source : b.source;
    return limit === a.limit ? a.source : b.source;
}

function combine(a: Span, b: Span): Span | null {
    if (!nonempty(b)) return a;
    if (!nonempty(a)) return b;
    if (a.limit < b.start || b.limit < a.start) return null;
    const limit = max(a.limit, b.limit);
    return {
        start: min(a.start, b.start),
        limit,
        source: endStyle(a, b, limit),
    };
}

/**
 * Tests whether a half-open interval has equal endpoints. A closed point is nonempty.
 * @param interval - Interval to inspect.
 * @returns Whether the set has no members.
 * @throws {TypeError} For malformed intervals.
 * @throws {RangeError} For invalid bounds, order, calendar or zone.
 * @example
 * ```ts
 * import { dateRange, isEmptyInterval } from "stellar-time/interval";
 * const d = Temporal.PlainDate.from("2026-01-01");
 * isEmptyInterval(dateRange(d, d, "[)")); // true
 * ```
 */
export function isEmptyInterval(interval: AnyInterval): boolean {
    assertInterval(interval, "interval");
    return !nonempty(span(interval));
}

/**
 * Tests point membership or set inclusion. Every interval contains the empty set.
 * @param interval - Outer interval.
 * @param target - A matching point or interval.
 * @returns Whether every target point belongs to the interval.
 * @throws {TypeError} For malformed or mismatched types.
 * @throws {RangeError} For invalid bounds, order or incompatible calendars or zones.
 * @example
 * ```ts
 * import { contains, dateRange } from "stellar-time/interval";
 * const d = Temporal.PlainDate.from("2026-01-01");
 * contains(dateRange(d, d), d); // true
 * ```
 */
export function contains<I extends AnyInterval>(
    interval: I,
    target: IntervalEndpoint<I> | I
): boolean {
    assertInterval(interval, "interval");
    const a = span(interval);
    if (isPlainDate(target) || isInstant(target) || isZonedDateTime(target)) {
        assertPoint(interval, target, "target");
        const n = coordinate(target);
        return a.start <= n && n < a.limit;
    }
    assertInterval(target, "target");
    assertCompatible(interval, target);
    const b = span(target);
    return !nonempty(b) || (a.start <= b.start && b.limit <= a.limit);
}

/**
 * Tests whether two intervals share any point.
 * @param a - First interval.
 * @param b - Second interval of the same kind.
 * @returns Whether the intersection is nonempty.
 * @throws {TypeError} For malformed or mismatched types.
 * @throws {RangeError} For invalid bounds, order or incompatible calendars or zones.
 * @example
 * ```ts
 * import { dateRange, overlaps } from "stellar-time/interval";
 * const d = Temporal.PlainDate.from("2026-01-01");
 * overlaps(dateRange(d, d), dateRange(d, d)); // true
 * ```
 */
export function overlaps<I extends AnyInterval>(a: I, b: I): boolean {
    return common(...pair(a, b)) !== null;
}

/**
 * Tests adjacency on the day or nanosecond lattice.
 * @param a - First interval.
 * @param b - Second interval of the same kind.
 * @returns Whether both are nonempty and touch without overlap.
 * @throws {TypeError} For malformed or mismatched types.
 * @throws {RangeError} For invalid bounds, order or incompatible calendars or zones.
 * @example
 * ```ts
 * import { abuts, dateRange } from "stellar-time/interval";
 * const d = Temporal.PlainDate.from("2026-01-01");
 * const next = d.add({ days: 1 });
 * abuts(dateRange(d, d), dateRange(next, next)); // true
 * ```
 */
export function abuts<I extends AnyInterval>(a: I, b: I): boolean {
    const [x, y] = pair(a, b);
    return (
        nonempty(x) &&
        nonempty(y) &&
        (x.limit === y.start || y.limit === x.start)
    );
}

/**
 * Finds the shared part of two intervals.
 * @param a - First interval.
 * @param b - Second interval of the same kind.
 * @returns The intersection, or `null` for an empty result.
 * @throws {TypeError} For malformed or mismatched types.
 * @throws {RangeError} For invalid bounds, order or incompatible calendars or zones.
 * @example
 * ```ts
 * import { dateRange, intersection } from "stellar-time/interval";
 * const d = Temporal.PlainDate.from("2026-01-01");
 * intersection(dateRange(d, d), dateRange(d, d, "[)")); // null
 * ```
 */
export function intersection<I extends AnyInterval>(
    a: I,
    b: I
): Result<I> | null {
    const hit = common(...pair(a, b));
    return hit && materialize<I>(hit);
}

/**
 * Combines contiguous intervals. An empty operand contributes no points.
 * @param a - First interval.
 * @param b - Second interval of the same kind.
 * @returns The union, or `null` if separated by a gap.
 * @throws {TypeError} For malformed or mismatched types.
 * @throws {RangeError} For invalid bounds, order or incompatible calendars or zones.
 * @example
 * ```ts
 * import { dateRange, union } from "stellar-time/interval";
 * const d = Temporal.PlainDate.from("2026-01-01");
 * const next = d.add({ days: 1 });
 * union(dateRange(d, d), dateRange(next, next)); // both dates
 * ```
 */
export function union<I extends AnyInterval>(a: I, b: I): Result<I> | null {
    const joined = combine(...pair(a, b));
    return joined && materialize<I>(joined);
}

// A removal spanning several base intervals stays active until its limit passes.
function difference(base: Span[], removals: Span[]): Span[] {
    const result: Span[] = [];
    let j = 0;
    for (const { source, start, limit } of base) {
        let cursor = start;
        while (j < removals.length) {
            const r = removals[j]!;
            if (r.start >= limit) break;
            if (r.start > cursor)
                result.push({ source, start: cursor, limit: r.start });
            cursor = max(cursor, r.limit);
            if (cursor >= limit) break;
            j++;
        }
        if (cursor < limit) result.push({ source, start: cursor, limit });
    }
    return result;
}

/**
 * Removes one interval from another.
 * @param a - Minuend interval.
 * @param b - Interval to remove.
 * @returns Zero to two nonempty intervals in ascending order.
 * @throws {TypeError} For malformed or mismatched types.
 * @throws {RangeError} For invalid bounds, order or incompatible calendars or zones.
 * @example
 * ```ts
 * import { dateRange, subtract } from "stellar-time/interval";
 * const d = Temporal.PlainDate.from("2026-01-01");
 * subtract(dateRange(d, d), dateRange(d, d)); // []
 * ```
 */
export function subtract<I extends AnyInterval>(a: I, b: I): Result<I>[] {
    const [x, y] = pair(a, b);
    return difference([x], nonempty(y) ? [y] : []).map(materialize<I>);
}

function coalesce(items: Span[]): Span[] {
    items.sort((a, b) => {
        if (a.start < b.start) return -1;
        return a.start > b.start ? 1 : 0;
    });
    const result: Span[] = [];
    for (const item of items) {
        const prev = result.at(-1);
        const joined = prev && combine(prev, item);
        if (joined) result[result.length - 1] = joined;
        else result.push(item);
    }
    return result;
}

function collections(
    first: Iterable<AnyInterval>,
    second: Iterable<AnyInterval>
): [Span[], Span[]] {
    assertIterable(first, "first collection");
    assertIterable(second, "second collection");
    let template: AnyInterval | undefined;
    function collect(values: Iterable<AnyInterval>): Span[] {
        const items: Span[] = [];
        for (const iv of values) {
            assertInterval(iv, "interval");
            if (template) assertCompatible(template, iv);
            else template = iv;
            const s = span(iv);
            if (nonempty(s)) items.push(s);
        }
        return coalesce(items);
    }
    return [collect(first), collect(second)];
}

/**
 * Coalesces overlapping or adjacent intervals in O(n log n) time and O(n) space.
 * @param intervals - Iterable of compatible intervals.
 * @returns Minimal sorted list of nonempty intervals.
 * @throws {TypeError} For non-iterables, malformed or mismatched types.
 * @throws {RangeError} For invalid bounds, order or incompatible calendars or zones.
 * @example
 * ```ts
 * import { dateRange, merge } from "stellar-time/interval";
 * const d = Temporal.PlainDate.from("2026-01-01");
 * merge([dateRange(d, d), dateRange(d, d)]).length; // 1
 * ```
 */
export function merge<I extends AnyInterval>(
    intervals: Iterable<I>
): Result<I>[] {
    return collections(intervals, [])[0].map(materialize<I>);
}

/**
 * Finds uncovered spaces in O(n log n) time and O(n) space.
 * @param intervals - Iterable of compatible intervals.
 * @param bounds - Optional enclosing interval; omit for interior gaps only.
 * @returns Sorted, nonempty gaps.
 * @throws {TypeError} For non-iterables, malformed or mismatched types.
 * @throws {RangeError} For invalid bounds, order or incompatible calendars or zones.
 * @example
 * ```ts
 * import { dateRange, gaps } from "stellar-time/interval";
 * const d = Temporal.PlainDate.from("2026-01-01");
 * gaps([], dateRange(d, d)).length; // 1
 * ```
 */
export function gaps<I extends AnyInterval>(
    intervals: Iterable<I>,
    bounds?: I
): Result<I>[] {
    const [outer, items] = collections(
        bounds === undefined ? [] : [bounds],
        intervals
    );
    if (bounds !== undefined)
        return difference(outer, items).map(materialize<I>);
    const result: Result<I>[] = [];
    for (let i = 1; i < items.length; i++) {
        const left = items[i - 1]!;
        result.push(
            materialize<I>({
                source: left.source,
                start: left.limit,
                limit: items[i]!.start,
            })
        );
    }
    return result;
}

/**
 * Computes set difference by sorting and a linear sweep, in O((n+m) log(n+m))
 * time and O(n+m) space.
 * @param base - Intervals to start with.
 * @param removals - Compatible intervals to remove.
 * @returns Minimal sorted list of remaining nonempty intervals.
 * @throws {TypeError} For non-iterables, malformed or mismatched types.
 * @throws {RangeError} For invalid bounds, order or incompatible calendars or zones.
 * @example
 * ```ts
 * import { dateRange, subtractAll } from "stellar-time/interval";
 * const d = Temporal.PlainDate.from("2026-01-01");
 * subtractAll([dateRange(d, d)], [dateRange(d, d)]); // []
 * ```
 */
export function subtractAll<I extends AnyInterval>(
    base: Iterable<I>,
    removals: Iterable<I>
): Result<I>[] {
    return difference(...collections(base, removals)).map(materialize<I>);
}

/**
 * Computes set intersection by sorting and a linear sweep, in O((n+m) log(n+m))
 * time and O(n+m) space.
 * @param a - First iterable of intervals.
 * @param b - Second iterable of compatible intervals.
 * @returns Minimal sorted list of nonempty intersections.
 * @throws {TypeError} For non-iterables, malformed or mismatched types.
 * @throws {RangeError} For invalid bounds, order or incompatible calendars or zones.
 * @example
 * ```ts
 * import { dateRange, intersectAll } from "stellar-time/interval";
 * const d = Temporal.PlainDate.from("2026-01-01");
 * intersectAll([dateRange(d, d)], []).length; // 0
 * ```
 */
export function intersectAll<I extends AnyInterval>(
    a: Iterable<I>,
    b: Iterable<I>
): Result<I>[] {
    const [left, right] = collections(a, b);
    const result: Result<I>[] = [];
    let i = 0,
        j = 0;
    while (i < left.length && j < right.length) {
        const x = left[i]!,
            y = right[j]!;
        const hit = common(x, y);
        if (hit) result.push(materialize<I>(hit));
        if (x.limit <= y.limit) i++;
        else j++;
    }
    return result;
}

/**
 * Clamps to an actual member. A half-open upper bound clamps to the preceding
 * day or nanosecond.
 * @param value - Point matching the interval's endpoint type.
 * @param interval - Nonempty bounding interval.
 * @returns The nearest included point.
 * @throws {TypeError} For malformed or mismatched types.
 * @throws {RangeError} For an empty interval, invalid bounds, order or incompatible calendars or zones.
 * @example
 * ```ts
 * import { clampInterval, instantInterval } from "stellar-time/interval";
 * const t = Temporal.Instant.fromEpochNanoseconds(0n);
 * const end = t.add({ nanoseconds: 5 });
 * clampInterval(end, instantInterval(t, end)).epochNanoseconds; // 4n
 * ```
 */
export function clampInterval<I extends AnyInterval>(
    value: IntervalEndpoint<I>,
    interval: I
): IntervalEndpoint<I> {
    assertInterval(interval, "interval");
    assertPoint(interval, value, "value");
    const s = span(interval);
    if (!nonempty(s))
        throw new RangeError("Cannot clamp a value to an empty interval.");
    const n = coordinate(value);
    if (n < s.start) return interval.start as IntervalEndpoint<I>;
    if (n >= s.limit)
        return pointAt(interval, s.limit - 1n) as IntervalEndpoint<I>;
    return value;
}

const units = [
    "years",
    "months",
    "weeks",
    "days",
    "hours",
    "minutes",
    "seconds",
    "milliseconds",
    "microseconds",
    "nanoseconds",
] as const;

function splitStep(
    kind: IntervalKind,
    step: Temporal.Duration | Temporal.DurationLike
): Temporal.Duration {
    if (!isDuration(step)) {
        if (!step || typeof step !== "object" || Array.isArray(step))
            throw new TypeError(
                "Expected step to be a Temporal.Duration or duration object."
            );
        const fields: Temporal.DurationLike = {};
        for (const unit of units) {
            const n = step[unit];
            if (n === undefined) continue;
            if (typeof n !== "number")
                throw new TypeError(`Expected step.${unit} to be a number.`);
            if (!Number.isSafeInteger(n))
                throw new RangeError(
                    `Expected step.${unit} to be a safe integer.`
                );
            fields[unit] = n;
        }
        if (!Object.keys(fields).length)
            throw new TypeError("Expected step to specify a duration unit.");
        step = fields;
    }
    const d = Temporal.Duration.from(step);
    if (d.sign <= 0)
        throw new RangeError("Expected step duration to be strictly positive.");
    if (kind === "instant" && (d.years || d.months || d.weeks || d.days))
        throw new RangeError("Instant steps require hours or smaller units.");
    if (
        kind === "date" &&
        (d.hours % 24 ||
            d.minutes ||
            d.seconds ||
            d.milliseconds ||
            d.microseconds ||
            d.nanoseconds)
    )
        throw new RangeError(
            "Date steps require whole calendar days or larger units."
        );
    return d;
}

function hasCalendarUnits(step: Temporal.Duration): boolean {
    return Boolean(step.years || step.months || step.weeks || step.days);
}

function scale(step: Temporal.Duration, n: number): Temporal.Duration {
    const fields: Temporal.DurationLike = {};
    for (const unit of units) {
        const value = step[unit] * n;
        if (!Number.isSafeInteger(value))
            throw new RangeError("Step multiple exceeds safe integers.");
        if (value) fields[unit] = value;
    }
    return Temporal.Duration.from(fields);
}

// Cut n is `interval.start + n × step` when the step has calendar units, so
// clamped month ends and DST-shifted wall times do not accumulate: Jan 31 by
// one month cuts at Feb 28 then Mar 31, not Mar 28. Exact time units give the
// same cut either way, so they add to the previous cut and never scale n.
// Returns the index of the cut used, which skips cuts that add no time.
function nextCut(
    iv: AnyInterval,
    from: AnyInterval["start"],
    cursor: bigint,
    n: number,
    limit: bigint,
    step: Temporal.Duration
): [number, bigint, AnyInterval["start"]?] {
    const calendar = hasCalendarUnits(step);
    for (; ; n++) {
        let to: AnyInterval["start"];
        try {
            to = calendar ? iv.start.add(scale(step, n)) : from.add(step);
        } catch (error) {
            // A validated positive step can overshoot Temporal's maximum before
            // reaching a representable cut. Only the clipped remainder is needed.
            if (error instanceof RangeError) return [n, limit];
            throw error;
        }
        const next = coordinate(to);
        // A wall time on a skipped civil date resolves forward past the gap and
        // can land on the following cut (daily steps across Pacific/Apia's
        // missing 2011-12-30). Drop the empty part.
        if (calendar && next === cursor) continue;
        if (next < cursor)
            throw new RangeError(
                `Expected step to advance the ${iv.kind} interval.`
            );
        return next < limit ? [n, next, to] : [n, limit];
    }
}

/**
 * Partitions the included days or nanoseconds, clipping the last part. A closed
 * endpoint exactly on a cut starts a final singleton. O(k) time and space for k parts.
 *
 * Steps with years, months, weeks or days are measured from the interval start:
 * cut `n` is `start.add(n × step)`, never the previous cut plus `step`. Month ends
 * therefore do not drift — splitting from Jan 31 by `{ months: 1 }` cuts at Feb 28,
 * then Mar 31 (not Mar 28) — and a zoned wall time moved by a DST gap returns on
 * later days. A cut on a civil date the zone skipped resolves forward past the gap;
 * if it then coincides with the following cut it is dropped, so no part is empty (a
 * daily split across Pacific/Apia's missing 2011-12-30 goes from Dec 29 to Dec 31). Parts can differ in
 * length. Hours and smaller units are exact elapsed time, so every part except the
 * clipped last one has the same length.
 * @param interval - Interval to split.
 * @param step - Positive duration. Use calendar units or multiples of 24 hours for
 * dates, hours or smaller units for instants, and Temporal zoned addition for zoned intervals.
 * @returns Ordered, contiguous nonempty parts; an empty interval returns `[]`.
 * @throws {TypeError} For malformed intervals or duration objects.
 * @throws {RangeError} For invalid bounds, order, calendar, zone, unsafe duration
 * fields, incompatible units or nonpositive steps, or if a cut ever moves backwards.
 * @example
 * ```ts
 * import { instantInterval, splitBy } from "stellar-time/interval";
 * const t = Temporal.Instant.from("2026-06-15T09:00Z");
 * splitBy(instantInterval(t, t.add({ minutes: 150 })), { hours: 1 }).length; // 3
 * ```
 */
export function splitBy<I extends AnyInterval>(
    interval: I,
    step: Temporal.Duration | Temporal.DurationLike
): Result<I>[] {
    return Array.from(eachInterval(interval, step));
}

function* partitions<I extends AnyInterval>(
    interval: I,
    duration: Temporal.Duration
): Generator<Result<I>, void, undefined> {
    const { start, limit } = span(interval);
    let cursor = start;
    let from: AnyInterval["start"] | undefined = interval.start;
    for (let n = 1; cursor < limit; n++) {
        from ??= pointAt(interval, cursor);
        let next: bigint;
        let to: AnyInterval["start"] | undefined;
        if (cursor === limit - 1n) next = limit;
        else
            [n, next, to] = nextCut(interval, from, cursor, n, limit, duration);
        yield materialize<I>({
            source: interval,
            start: cursor,
            limit: next,
            from,
            to,
        });
        cursor = next;
        from = to;
    }
}

/**
 * Lazily yields the same parts as {@link splitBy}, computing each cut on demand.
 * Arguments are validated eagerly. O(1) space and O(1) amortized time per part.
 * Calendar-unit cuts are measured from the interval start (`start.add(n × step)`),
 * so month ends and DST-shifted wall times do not drift; see `splitBy`.
 * @param interval - Interval to partition.
 * @param step - Positive duration with the same unit rules as `splitBy`.
 * @returns A generator of ordered, contiguous nonempty parts.
 * @throws {TypeError} For malformed intervals or duration objects.
 * @throws {RangeError} For invalid bounds, order, calendar, zone, unsafe duration
 * fields, incompatible units or nonpositive steps; a cut that moves backwards
 * would throw during iteration.
 * @example
 * ```ts
 * import { eachInterval, instantInterval } from "stellar-time/interval";
 * const t = Temporal.Instant.from("2026-06-15T09:00Z");
 * const [first] = eachInterval(instantInterval(t, t.add({ hours: 1e6 })), { hours: 1 });
 * String(first?.end); // "2026-06-15T10:00:00Z"
 * ```
 */
export function eachInterval<I extends AnyInterval>(
    interval: I,
    step: Temporal.Duration | Temporal.DurationLike
): Generator<Result<I>, void, undefined> {
    assertInterval(interval, "interval");
    return partitions<I>(interval, splitStep(interval.kind, step));
}

function dayNumber(ns: bigint): bigint {
    return ns >= 0n ? ns / DAY_NS : (ns - DAY_NS + 1n) / DAY_NS;
}

// Project each constant-offset instant segment to its inclusive range of civil
// days. A future offset can move the clock back across midnight, but offsets are
// strictly smaller than 24h. Hold only the few labels that can still be revisited.
function* zonedDays(
    first: Temporal.ZonedDateTime,
    limit: bigint
): Generator<Temporal.PlainDate, void, undefined> {
    let cursor = first;
    const pending = new Set<bigint>();
    while (cursor.epochNanoseconds < limit) {
        const transition = cursor.getTimeZoneTransition("next");
        const stop = min(transition?.epochNanoseconds ?? limit, limit);
        const offset = BigInt(cursor.offsetNanoseconds);
        const startDay = dayNumber(cursor.epochNanoseconds + offset);
        const lastDay = dayNumber(stop - 1n + offset);
        const safeBefore = stop === limit ? MAX_DAY + 1n : dayNumber(stop) - 1n;
        for (const day of [...pending].sort((a, b) => Number(a - b))) {
            if (day < startDay && day < safeBefore) {
                pending.delete(day);
                yield dateAt(day, first.calendarId);
            }
        }
        for (let day = startDay; day <= lastDay; day++) {
            if (day < safeBefore) {
                pending.delete(day);
                yield dateAt(day, first.calendarId);
            } else pending.add(day);
        }
        if (stop === limit) break;
        cursor = transition!;
    }
    for (const day of [...pending].sort((a, b) => Number(a - b)))
        yield dateAt(day, first.calendarId);
}

/**
 * Lazily lists distinct represented civil dates in ascending calendar order.
 * Skipped dates are absent, and repeated dates occur once. O(days + transitions)
 * time and constant auxiliary space.
 * @param interval - Date range or zoned interval.
 * @returns A generator of PlainDate values using the input calendar.
 * @throws {TypeError} For malformed intervals or instant intervals.
 * @throws {RangeError} For invalid bounds, order or incompatible calendars or zones.
 * @example
 * ```ts
 * import { dateRange, eachDay } from "stellar-time/interval";
 * const d = Temporal.PlainDate.from("2026-01-01");
 * Array.from(eachDay(dateRange(d, d)), String); // ["2026-01-01"]
 * ```
 */
export function eachDay(
    interval: DateRange | ZonedInterval
): Generator<Temporal.PlainDate, void, undefined> {
    assertInterval(interval, "interval");
    if (interval.kind !== "date" && interval.kind !== "zoned")
        throw new TypeError("Expected a DateRange or ZonedInterval.");
    const { start, limit } = span(interval);
    if (interval.kind === "zoned") return zonedDays(interval.start, limit);
    const calendar = interval.start.calendarId;
    return (function* () {
        for (let day = start; day < limit; day++) yield dateAt(day, calendar);
    })();
}

/**
 * Lazily steps from the lower bound by elapsed hours, respecting endpoint bounds.
 * Wall hours can repeat or be skipped. O(k) time for k values and constant space.
 * @param interval - Instant or zoned interval.
 * @returns A generator of timestamps in increasing instant order.
 * @throws {TypeError} For malformed intervals or date ranges.
 * @throws {RangeError} For invalid bounds, order or incompatible calendars or zones.
 * @example
 * ```ts
 * import { eachHour, instantInterval } from "stellar-time/interval";
 * const t = Temporal.Instant.fromEpochMilliseconds(0);
 * Array.from(eachHour(instantInterval(t, t.add({ hours: 2 })))).length; // 2
 * ```
 */
export function eachHour(
    interval: InstantInterval
): Generator<Temporal.Instant, void, undefined>;
/**
 * Lazily steps a zoned interval by elapsed hours, respecting endpoint bounds.
 * Wall hours repeat in a fold and are skipped in a gap. O(k) time for k values
 * and constant space.
 * @param interval - Zoned interval.
 * @returns A generator of zoned timestamps in increasing instant order.
 * @throws {TypeError} For malformed intervals.
 * @throws {RangeError} For invalid bounds, order or incompatible calendars or zones.
 * @example
 * ```ts
 * import { eachHour, zonedInterval } from "stellar-time/interval";
 * const start = Temporal.ZonedDateTime.from("2026-11-01T00:00[America/New_York]");
 * const hours = eachHour(zonedInterval(start, start.add({ hours: 4 })));
 * Array.from(hours, (value) => value.hour).join(); // "0,1,1,2"
 * ```
 */
export function eachHour(
    interval: ZonedInterval
): Generator<Temporal.ZonedDateTime, void, undefined>;
/**
 * Lazily steps an instant or zoned interval by elapsed hours, for callers
 * holding either kind. Yields values of the interval's own endpoint type.
 * O(k) time for k values and constant space.
 * @param interval - Instant or zoned interval.
 * @returns A generator of timestamps in increasing instant order.
 * @throws {TypeError} For malformed intervals or date ranges.
 * @throws {RangeError} For invalid bounds, order or incompatible calendars or zones.
 * @example
 * ```ts
 * import {
 *     eachHour,
 *     instantInterval,
 *     type InstantInterval,
 *     type ZonedInterval,
 * } from "stellar-time/interval";
 *
 * function countHours(interval: InstantInterval | ZonedInterval): number {
 *     return Array.from(eachHour(interval)).length;
 * }
 * const t = Temporal.Instant.fromEpochMilliseconds(0);
 * countHours(instantInterval(t, t.add({ minutes: 90 }))); // 2
 * ```
 */
export function eachHour(
    interval: InstantInterval | ZonedInterval
): Generator<Temporal.Instant | Temporal.ZonedDateTime, void, undefined>;
export function eachHour(
    interval: InstantInterval | ZonedInterval
): Generator<Temporal.Instant | Temporal.ZonedDateTime, void, undefined> {
    assertInterval(interval, "interval");
    if (interval.kind !== "instant" && interval.kind !== "zoned")
        throw new TypeError("Expected an InstantInterval or ZonedInterval.");
    const { start, limit } = span(interval);
    const first = interval.start;
    return (function* () {
        let cursor = first;
        for (let n = start; n < limit; n += HOUR_NS) {
            yield cursor;
            if (n + HOUR_NS < limit) cursor = cursor.add({ hours: 1 });
        }
    })();
}

/**
 * Counts included dates or measures exact elapsed time. For instant and zoned
 * intervals the elapsed duration is end minus start regardless of bounds.
 * @param interval - Interval to measure.
 * @returns Calendar days for dates, otherwise a time-only duration.
 * @throws {TypeError} For malformed intervals.
 * @throws {RangeError} For invalid bounds, order or incompatible calendars or zones.
 * @example
 * ```ts
 * import { dateRange, intervalDuration } from "stellar-time/interval";
 * const d = Temporal.PlainDate.from("2026-01-01");
 * intervalDuration(dateRange(d, d)).days; // 1
 * ```
 */
export function intervalDuration(interval: AnyInterval): Temporal.Duration {
    assertInterval(interval, "interval");
    if (interval.kind === "date") {
        const { start, limit } = span(interval);
        return Temporal.Duration.from({ days: Number(limit - start) });
    }
    if (interval.kind === "instant") return interval.start.until(interval.end);
    return interval.start.until(interval.end);
}
