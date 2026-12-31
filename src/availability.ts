import type { BusinessCalendar } from "./business.js";
import {
    isEmptyInterval,
    zonedInterval,
    type InstantInterval,
    type ZonedInterval,
} from "./interval.js";
import {
    assertBusinessCalendar,
    calendarStates,
    type InternalCalendarState,
} from "./internal/calendar-state.js";
import { epochDay } from "./internal/dates.js";
import { timeOnlyNanoseconds } from "./internal/durations.js";
import { DAY_NS, FIRST_DAY, LAST_DAY, MAX_NS } from "./internal/limits.js";
import {
    assertInstantOrZoned,
    assertIterable,
    assertNonEmptyArray,
    assertOnOrBefore,
    assertOptionsObject,
} from "./internal/validation.js";

interface SlotOptions {
    /** Length of each slot: a positive, time-only duration. */
    readonly duration: Temporal.Duration | Temporal.DurationLike;
    /** Distance between slot starts. Defaults to `duration`. */
    readonly step?: Temporal.Duration | Temporal.DurationLike;
    /** Existing appointments, in any mix of time zones. */
    readonly busy?: Iterable<InstantInterval | ZonedInterval>;
    /** Time that must be free before each slot. May lie outside opening hours. */
    readonly bufferBefore?: Temporal.Duration | Temporal.DurationLike;
    /** Time that must be free after each slot. May lie outside opening hours. */
    readonly bufferAfter?: Temporal.Duration | Temporal.DurationLike;
    /** Earliest bookable slot, measured from `now`. */
    readonly minimumNotice?: Temporal.Duration | Temporal.DurationLike;
    /**
     * Slots before this instant are dropped. When omitted, the clock is read
     * only if `minimumNotice` is given.
     */
    readonly now?: Temporal.Instant | Temporal.ZonedDateTime;
}

/**
 * Options for {@link eachAvailableSlot}: opening hours come from exactly one of
 * `calendar`, `calendars` or `open`.
 */
export type AvailabilityOptions = SlotOptions &
    (
        | {
              readonly calendar: BusinessCalendar;
              readonly calendars?: never;
              readonly open?: never;
          }
        | {
              /** Slots fit only where every calendar is open. */
              readonly calendars: readonly BusinessCalendar[];
              readonly calendar?: never;
              readonly open?: never;
          }
        | {
              readonly open: Iterable<ZonedInterval>;
              readonly calendar?: never;
              readonly calendars?: never;
          }
    );

/** A span of exact time `[lo, hi)`; slot grids are counted from `origin`. */
interface Opening {
    readonly lo: bigint;
    readonly hi: bigint;
    readonly origin: bigint;
    readonly timeZone: string;
}

type Range = readonly [start: bigint, limit: bigint];

function readRange(value: unknown, name: string): Range | undefined {
    const interval = value as InstantInterval | ZonedInterval;
    if (isEmptyInterval(interval)) return undefined;
    if (interval.kind !== "instant" && interval.kind !== "zoned") {
        throw new TypeError(
            `Expected ${name} to be an instant or zoned interval.`
        );
    }
    const end = interval.end.epochNanoseconds;
    return [
        interval.start.epochNanoseconds,
        interval.bounds === "[]" ? end + 1n : end,
    ];
}

// Sorts by start and joins overlapping (not merely touching) ranges.
function mergeOverlapping<T extends { lo: bigint; hi: bigint }>(
    items: T[]
): T[] {
    items.sort((a, b) => Number(a.lo - b.lo));
    const merged: T[] = [];
    for (const item of items) {
        const last = merged.at(-1);
        if (last && item.lo < last.hi) {
            if (item.hi > last.hi) last.hi = item.hi;
        } else merged.push({ ...item });
    }
    return merged;
}

function readBusy(value: unknown): { lo: bigint; hi: bigint }[] {
    assertIterable<unknown>(value, "options.busy");
    const ranges: { lo: bigint; hi: bigint }[] = [];
    for (const item of value) {
        const range = readRange(item, "options.busy items");
        if (range) ranges.push({ lo: range[0], hi: range[1] });
    }
    return mergeOverlapping(ranges);
}

function readOpen(value: unknown): Opening[] {
    assertIterable<unknown>(value, "options.open");
    const openings: {
        lo: bigint;
        hi: bigint;
        origin: bigint;
        timeZone: string;
    }[] = [];
    for (const item of value) {
        const range = readRange(item, "options.open items");
        const interval = item as ZonedInterval;
        if (interval.kind !== "zoned") {
            throw new TypeError(
                "Expected options.open items to be zoned intervals."
            );
        }
        if (range) {
            openings.push({
                lo: range[0],
                hi: range[1],
                origin: range[0],
                timeZone: interval.start.timeZoneId,
            });
        }
    }
    return mergeOverlapping(openings);
}

/**
 * The instants whose wall clock in `timeZone` is in `[from, to)`, given as
 * nanoseconds of local time. A gap shortens the result; a fold can split it,
 * and every piece keeps the window's first instant as its grid origin.
 */
function instantsOfWallSpan(
    from: bigint,
    to: bigint,
    timeZone: string
): Opening[] {
    // Offsets are under a day. Clamp so windows at the range edges still work.
    const end = to + DAY_NS < MAX_NS ? to + DAY_NS : MAX_NS;
    const pieces: { lo: bigint; hi: bigint }[] = [];
    let cursor = from - DAY_NS > -MAX_NS ? from - DAY_NS : -MAX_NS;
    while (cursor < end) {
        const local = new Temporal.ZonedDateTime(cursor, timeZone);
        const offset = BigInt(local.offsetNanoseconds);
        const next =
            local.getTimeZoneTransition("next")?.epochNanoseconds ?? end;
        const segmentEnd = next < end ? next : end;
        const lo = cursor > from - offset ? cursor : from - offset;
        const hi = segmentEnd < to - offset ? segmentEnd : to - offset;
        if (lo < hi) {
            const last = pieces.at(-1);
            if (last && last.hi === lo) last.hi = hi;
            else pieces.push({ lo, hi });
        }
        cursor = segmentEnd;
    }
    return pieces.map(({ lo, hi }) => ({
        lo,
        hi,
        origin: pieces[0]!.lo,
        timeZone,
    }));
}

/**
 * Each calendar window as exact time, in order. Grids must not depend on the
 * query, so windows are built whole, including ones that began before `start`.
 */
function* calendarOpenings(
    state: InternalCalendarState,
    start: bigint,
    end: bigint
): Generator<Opening, void, undefined> {
    const { timeZone, windowsOn } = state;
    const localStart = new Temporal.ZonedDateTime(start, timeZone);
    const epoch = new Temporal.PlainDate(1970, 1, 1);
    let queue: Opening[] = [];
    // Two days back covers an overnight window and any offset.
    for (
        let day = Math.max(FIRST_DAY, epochDay(localStart.toPlainDate()) - 2);
        day <= LAST_DAY;
        day++
    ) {
        // No window from this day on can produce an instant before this.
        const horizon = BigInt(day - 1) * DAY_NS;
        if (horizon > end) break;
        const midnight = BigInt(day) * DAY_NS;
        for (const [open, close] of windowsOn(epoch.add({ days: day }))) {
            queue.push(
                ...instantsOfWallSpan(
                    midnight + open,
                    midnight + close,
                    timeZone
                )
            );
        }
        // A fold can interleave windows. Sort once per day, not per window.
        queue.sort((a, b) => Number(a.lo - b.lo));
        let ready = 0;
        while (ready < queue.length && queue[ready]!.lo < horizon) ready++;
        yield* queue.slice(0, ready);
        queue = queue.slice(ready);
    }
    yield* queue;
}

// The spans where every stream is open. Each stream is ordered and disjoint.
// The latest window start sets the grid, and the first stream the time zone.
function* commonOpenings(
    streams: readonly Iterator<Opening, void>[]
): Generator<Opening, void, undefined> {
    const heads: Opening[] = [];
    for (const stream of streams) {
        const head = stream.next();
        if (head.done) return;
        heads.push(head.value);
    }
    while (true) {
        let { lo, hi, origin } = heads[0]!;
        for (const head of heads) {
            if (head.lo > lo) lo = head.lo;
            if (head.hi < hi) hi = head.hi;
            if (head.origin > origin) origin = head.origin;
        }
        if (lo < hi) {
            yield { lo, hi, origin, timeZone: heads[0]!.timeZone };
        }
        for (const [i, stream] of streams.entries()) {
            if (heads[i]!.hi !== hi) continue;
            const head = stream.next();
            if (head.done) return;
            heads[i] = head.value;
        }
    }
}

function readCalendars(
    calendar: unknown,
    calendars: unknown
): InternalCalendarState[] {
    if (calendars !== undefined) {
        assertNonEmptyArray(
            calendars,
            "options.calendars",
            "BusinessCalendar values"
        );
    }
    return Array.from(calendars ?? [calendar], (item) => {
        assertBusinessCalendar(item);
        return calendarStates.get(item)!;
    });
}

interface Grid {
    readonly duration: bigint;
    readonly step: bigint;
    readonly before: bigint;
    readonly after: bigint;
    readonly earliest: bigint;
    readonly latest: bigint;
    readonly busy: readonly { lo: bigint; hi: bigint }[];
}

// Smallest multiple of `step` that is at least `distance`.
function roundUpToStep(distance: bigint, step: bigint): bigint {
    return ((distance + step - 1n) / step) * step;
}

function* slotsIn(
    openings: Iterable<Opening>,
    grid: Grid
): Generator<ZonedInterval, void, undefined> {
    const { duration, step, before, after, earliest, latest, busy } = grid;
    let next = 0;
    for (const { lo, hi, origin, timeZone } of openings) {
        if (lo >= latest) return;
        const last = (hi < latest ? hi : latest) - duration;
        const from = earliest > lo ? earliest : lo;
        let start = origin + roundUpToStep(from - origin, step);
        while (start <= last) {
            while (next < busy.length && busy[next]!.hi <= start - before) {
                next++;
            }
            const blocker = busy[next];
            if (blocker && blocker.lo < start + duration + after) {
                start =
                    origin + roundUpToStep(blocker.hi + before - origin, step);
                continue;
            }
            yield zonedInterval(
                new Temporal.ZonedDateTime(start, timeZone),
                new Temporal.ZonedDateTime(start + duration, timeZone)
            );
            start += step;
        }
    }
}

/**
 * Lazily yields bookable slots inside `[start, end]`, in chronological order.
 *
 * Slot starts form a grid from each window's opening, advancing by `step` in
 * exact elapsed time, so neither the query nor existing bookings move them. A
 * slot fits inside one window: calendar windows that touch stay separate, and
 * overlapping `open` intervals are joined. Skipped wall times never start a
 * slot, and both passes through a fold are offered on the same grid.
 *
 * With `calendars`, every calendar applies its own time zone, holidays and
 * overrides; a slot fits where all of them are open, its grid starts at the
 * latest of their window openings, and it is returned in the first calendar's
 * time zone.
 *
 * `busy` and `open` are read and sorted in full before the first slot, so they
 * must be finite. Calendar windows are generated lazily.
 *
 * Time complexity, for `b` busy intervals and `s` slots: with `open` intervals,
 * O(o log o + b log b + s) for `o` of them. With `c` calendars,
 * O(b log b + c·d·w·(c + log w) + s) for `d` days read and `w` windows per day,
 * plus the holiday rules of each year read. `calendar` is `c = 1`.
 *
 * @param start - Inclusive lower bound of slot starts.
 * @param end - Latest instant a slot may end.
 * @param options - `calendar`, `calendars` or `open`, a `duration`, and optional `step`, `busy`, buffers, `minimumNotice` and `now`.
 * @returns A generator of half-open slots in the (first) calendar's or open interval's time zone.
 * @throws {TypeError} For missing or malformed options, or not exactly one of `calendar`, `calendars` and `open`.
 * @throws {RangeError} If `start` is after `end`, `calendars` is empty, `duration` or `step` is not positive, or a duration is negative or uses calendar units.
 * @example
 * ```ts
 * import { eachAvailableSlot } from "stellar-time/availability";
 * import { createBusinessCalendar } from "stellar-time/business";
 *
 * const calendar = createBusinessCalendar({
 *     workingSchedule: {
 *         timeZone: "America/New_York",
 *         weekly: { 1: [{ start: "09:00", end: "11:00" }] },
 *     },
 * });
 * const slots = eachAvailableSlot(
 *     Temporal.Instant.from("2026-06-15T00:00Z"),
 *     Temporal.Instant.from("2026-06-16T00:00Z"),
 *     { calendar, duration: { minutes: 60 } }
 * );
 * Array.from(slots, (slot) => String(slot.start.toPlainTime())); // ["09:00:00", "10:00:00"]
 * ```
 */
export function eachAvailableSlot(
    start: Temporal.Instant | Temporal.ZonedDateTime,
    end: Temporal.Instant | Temporal.ZonedDateTime,
    options: AvailabilityOptions
): Generator<ZonedInterval, void, undefined> {
    assertInstantOrZoned(start, "start");
    assertInstantOrZoned(end, "end");
    assertOptionsObject(options);
    if (options === undefined) {
        throw new TypeError(
            "Expected options with duration and calendar or open."
        );
    }
    const {
        calendar,
        calendars,
        open,
        busy = [],
        now,
        minimumNotice,
    } = options;
    const sources = [calendar, calendars, open].filter((s) => s !== undefined);
    if (sources.length !== 1) {
        throw new TypeError(
            "Expected exactly one of options.calendar, options.calendars or options.open."
        );
    }
    const time = (value: unknown, name: string): bigint =>
        timeOnlyNanoseconds(value, `options.${name}`, "slot math");
    const positive = (value: unknown, name: string): bigint => {
        const ns = time(value, name);
        if (ns === 0n) {
            throw new RangeError(`Expected options.${name} to be positive.`);
        }
        return ns;
    };
    const duration = positive(options.duration, "duration");
    const step =
        options.step === undefined ? duration : positive(options.step, "step");
    const optional = (value: unknown, name: string): bigint =>
        value === undefined ? 0n : time(value, name);
    const before = optional(options.bufferBefore, "bufferBefore");
    const after = optional(options.bufferAfter, "bufferAfter");
    const notice = optional(minimumNotice, "minimumNotice");
    if (now !== undefined) assertInstantOrZoned(now, "options.now");
    assertOnOrBefore(start.epochNanoseconds > end.epochNanoseconds);

    let earliest = start.epochNanoseconds;
    if (now !== undefined || minimumNotice !== undefined) {
        const reference = now ?? Temporal.Now.instant();
        const bookable = reference.epochNanoseconds + notice;
        if (bookable > earliest) earliest = bookable;
    }
    const grid: Grid = {
        duration,
        step,
        before,
        after,
        earliest,
        latest: end.epochNanoseconds,
        busy: readBusy(busy),
    };
    let openings: Iterable<Opening>;
    if (open !== undefined) openings = readOpen(open);
    else {
        const from = earliest < MAX_NS ? earliest : MAX_NS;
        const streams = readCalendars(calendar, calendars).map((state) =>
            calendarOpenings(state, from, end.epochNanoseconds)
        );
        openings = streams.length === 1 ? streams[0]! : commonOpenings(streams);
    }
    return slotsIn(openings, grid);
}
