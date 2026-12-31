import type { DayOfWeek } from "./calendar.js";
import { zonedInterval, type ZonedInterval } from "./interval.js";
import { getOrCreateCached } from "./internal/cache.js";
import {
    assertBusinessCalendar,
    calendarStates,
    type WallWindow,
} from "./internal/calendar-state.js";
import { timeOnlyNanoseconds } from "./internal/durations.js";
import {
    completeYear,
    epochDay,
    isRepresentableDay,
    nthWeekdayOfMonth,
} from "./internal/dates.js";
import {
    DAY_NS,
    FIRST_DAY,
    LAST_DAY,
    MAX_DAYS_IN_MONTH,
    MAX_NS,
    MAX_YEAR,
    MIN_YEAR,
    VALID_NTH,
} from "./internal/limits.js";
import {
    assertDayOfWeek,
    assertInstantOrZoned,
    assertIntegerInRange,
    assertNotAfter,
    assertNumber,
    assertOnOrBefore,
    assertOptionsObject,
    assertPlainDate,
    assertString,
    assertValidTimeZone,
    isPlainDate,
    isPlainTime,
} from "./internal/validation.js";

export type { DayOfWeek };

/**
 * Weekend observance shift rule for fixed annual holidays (applies to standard
 * Saturday/Sunday weekends):
 * - `"none"` — observed on the exact calendar date.
 * - `"nearestWeekday"` — Saturday shifts to Friday; Sunday shifts to Monday.
 * - `"followingMonday"` — Saturday or Sunday shifts to the following Monday.
 * - `"precedingFriday"` — Saturday or Sunday shifts to the preceding Friday.
 */
export type HolidayObservance =
    | "none"
    | "nearestWeekday"
    | "followingMonday"
    | "precedingFriday";

/**
 * Nth occurrence of a weekday within a calendar month (`1`–`5`, or `-1` for last).
 */
export type NthWeekday = 1 | 2 | 3 | 4 | 5 | -1;

/**
 * Declarative holiday rule supported by {@link createBusinessCalendar}.
 */
export type HolidayRule =
    | {
          readonly kind: "date";
          readonly date: Temporal.PlainDate;
          readonly name?: string;
      }
    | {
          readonly kind: "fixed";
          readonly month: number;
          readonly day: number;
          readonly observance?: HolidayObservance;
          readonly name?: string;
      }
    | {
          readonly kind: "nthWeekday";
          readonly month: number;
          readonly weekday: DayOfWeek;
          readonly nth: NthWeekday;
          readonly name?: string;
      }
    | {
          readonly kind: "custom";
          /**
           * Must return the same date for the same year: results are cached,
           * and may be computed again.
           */
          readonly resolve: (year: number) => Temporal.PlainDate | null;
          readonly name?: string;
      };

/**
 * Wall-clock working-hours window for SLA calculations.
 */
export interface WorkingHours {
    readonly start: Temporal.PlainTime;
    readonly end: Temporal.PlainTime;
    readonly timeZone: string;
}

/**
 * One working window of a day. An `end` earlier than `start` runs overnight and
 * belongs to the date it starts on; `00:00`–`00:00` is the whole day.
 */
export interface WorkingWindow {
    readonly start: Temporal.PlainTime;
    readonly end: Temporal.PlainTime;
}

/** Replaces the windows of one date. An empty `windows` list closes it. */
export interface WorkingOverride {
    readonly date: Temporal.PlainDate;
    readonly windows: readonly WorkingWindow[];
}

/** Weekly working hours with date overrides, as stored on a calendar. */
export interface WorkingSchedule {
    readonly timeZone: string;
    readonly weekly: Readonly<
        Partial<Record<DayOfWeek, readonly WorkingWindow[]>>
    >;
    readonly overrides: readonly WorkingOverride[];
}

/** A {@link WorkingWindow} that also accepts `"HH:mm"` or `"HH:mm:ss"` strings. */
export interface WorkingWindowInput {
    readonly start: Temporal.PlainTime | string;
    readonly end: Temporal.PlainTime | string;
}

/** A {@link WorkingOverride} that also accepts `"YYYY-MM-DD"` and time strings. */
export interface WorkingOverrideInput {
    readonly date: Temporal.PlainDate | string;
    readonly windows: readonly WorkingWindowInput[];
}

/** Input form of {@link WorkingSchedule}. Weekdays without a list are closed. */
export interface WorkingScheduleInput {
    readonly timeZone: string;
    readonly weekly: Readonly<
        Partial<Record<DayOfWeek, readonly WorkingWindowInput[]>>
    >;
    readonly overrides?: readonly WorkingOverrideInput[];
}

/**
 * Configuration options for {@link createBusinessCalendar}.
 */
export interface BusinessCalendarOptions {
    /**
     * ISO day-of-week numbers (`1` = Monday ... `7` = Sunday) treated as weekend days.
     * Defaults to `[6, 7]` (Saturday and Sunday).
     */
    readonly weekendDays?: readonly DayOfWeek[];
    /**
     * Holiday rules observed by this calendar. Defaults to `[]`.
     */
    readonly holidays?: readonly HolidayRule[];
    /**
     * Working-hours window used by {@link addBusinessHours} and {@link businessHoursBetween}.
     * Defaults to `09:00`–`17:00` in `"UTC"`.
     */
    readonly workingHours?: WorkingHours;
    /**
     * Per-weekday windows and date overrides. Cannot be combined with
     * `workingHours`. Weekly windows apply even on `weekendDays`, which only
     * affect business-day functions; holidays remove that date's windows.
     */
    readonly workingSchedule?: WorkingScheduleInput;
}

/**
 * Immutable business calendar configuration created by {@link createBusinessCalendar}.
 */
export interface BusinessCalendar {
    readonly weekendDays: ReadonlySet<DayOfWeek>;
    readonly holidays: readonly HolidayRule[];
    /**
     * The simple window. With a `workingSchedule` this is only a summary: its
     * zone, from the earliest start to the latest end (the whole day if any
     * window reaches or crosses midnight).
     */
    readonly workingHours: WorkingHours;
    /** Present only for calendars created with `workingSchedule`. */
    readonly workingSchedule?: WorkingSchedule;
}

const VALID_OBSERVANCES = new Set<string>([
    "none",
    "nearestWeekday",
    "followingMonday",
    "precedingFriday",
]);

const MAX_CONSECUTIVE_NON_BUSINESS_DAYS = 1461;
// Below this, walking day by day costs less than counting a year.
const MIN_JUMP_DAYS = 30;

let defaultCalendarInstance: BusinessCalendar | null = null;

function toIsoDate(date: Temporal.PlainDate): Temporal.PlainDate {
    return date.calendarId === "iso8601" ? date : date.withCalendar("iso8601");
}

function createFrozenReadonlySet<T>(source: Set<T>): ReadonlySet<T> {
    const view: ReadonlySet<T> = {
        get size(): number {
            return source.size;
        },
        has(value: T): boolean {
            return source.has(value);
        },
        union: <U>(other: ReadonlySetLike<U>): Set<T | U> =>
            source.union(other),
        intersection: <U>(other: ReadonlySetLike<U>): Set<T & U> =>
            source.intersection(other),
        difference: <U>(other: ReadonlySetLike<U>): Set<T> =>
            source.difference(other),
        symmetricDifference: <U>(other: ReadonlySetLike<U>): Set<T | U> =>
            source.symmetricDifference(other),
        isSubsetOf: (other: ReadonlySetLike<unknown>): boolean =>
            source.isSubsetOf(other),
        isSupersetOf: (other: ReadonlySetLike<unknown>): boolean =>
            source.isSupersetOf(other),
        isDisjointFrom: (other: ReadonlySetLike<unknown>): boolean =>
            source.isDisjointFrom(other),
        forEach(
            callbackfn: (value: T, value2: T, set: ReadonlySet<T>) => void,
            thisArg?: unknown
        ): void {
            source.forEach((v) => {
                callbackfn.call(thisArg, v, v, view);
            });
        },
        entries(): SetIterator<[T, T]> {
            return source.entries();
        },
        keys(): SetIterator<T> {
            return source.keys();
        },
        values(): SetIterator<T> {
            return source.values();
        },
        [Symbol.iterator](): SetIterator<T> {
            return source[Symbol.iterator]();
        },
    };
    return Object.freeze(view);
}

function getDefaultCalendar(): BusinessCalendar {
    if (defaultCalendarInstance === null) {
        defaultCalendarInstance = createBusinessCalendar();
    }
    return defaultCalendarInstance;
}

function validateHolidayRule(rule: unknown, index: number): HolidayRule {
    if (typeof rule !== "object" || rule === null || Array.isArray(rule)) {
        throw new TypeError(`Expected holidays[${index}] to be an object.`);
    }
    const candidate: Record<string, unknown> = { ...rule };
    const kind = candidate["kind"];
    const name = candidate["name"];
    if (name !== undefined && typeof name !== "string") {
        throw new TypeError(
            `Expected holidays[${index}].name to be a string when provided.`
        );
    }

    if (kind === "date") {
        assertPlainDate(candidate["date"], `holidays[${index}].date`);
        return Object.freeze({
            kind: "date",
            date: toIsoDate(candidate["date"]),
            ...(name !== undefined ? { name } : {}),
        });
    }

    if (kind === "fixed") {
        assertIntegerInRange(
            candidate["month"],
            1,
            12,
            `holidays[${index}].month`
        );
        const maxDay = MAX_DAYS_IN_MONTH[candidate["month"]]!;
        assertIntegerInRange(
            candidate["day"],
            1,
            maxDay,
            `holidays[${index}].day`
        );
        const { observance = "none" } = candidate;
        assertString(observance, `holidays[${index}].observance`);
        if (!VALID_OBSERVANCES.has(observance)) {
            throw new RangeError(
                `Invalid holidays[${index}].observance "${String(observance)}". Expected "none", "nearestWeekday", "followingMonday", or "precedingFriday".`
            );
        }
        return Object.freeze({
            kind: "fixed",
            month: candidate["month"],
            day: candidate["day"],
            observance: observance as HolidayObservance,
            ...(name !== undefined ? { name } : {}),
        });
    }

    if (kind === "nthWeekday") {
        assertIntegerInRange(
            candidate["month"],
            1,
            12,
            `holidays[${index}].month`
        );
        assertDayOfWeek(candidate["weekday"], `holidays[${index}].weekday`);
        const nth = candidate["nth"];
        assertNumber(nth, `holidays[${index}].nth`);
        if (!VALID_NTH.has(nth)) {
            throw new RangeError(
                `Expected holidays[${index}].nth to be 1, 2, 3, 4, 5, or -1.`
            );
        }
        return Object.freeze({
            kind: "nthWeekday",
            month: candidate["month"],
            weekday: candidate["weekday"],
            nth: nth as NthWeekday,
            ...(name !== undefined ? { name } : {}),
        });
    }

    if (kind === "custom") {
        if (typeof candidate["resolve"] !== "function") {
            throw new TypeError(
                `Expected holidays[${index}].resolve to be a function.`
            );
        }
        return Object.freeze({
            kind: "custom",
            resolve: candidate["resolve"] as (
                year: number
            ) => Temporal.PlainDate | null,
            ...(name !== undefined ? { name } : {}),
        });
    }

    throw new RangeError(
        `Invalid holidays[${index}].kind "${String(kind)}". Expected "date", "fixed", "nthWeekday", or "custom".`
    );
}

function resolveCalendar(calendar?: BusinessCalendar): BusinessCalendar {
    if (calendar === undefined) {
        return getDefaultCalendar();
    }
    assertBusinessCalendar(calendar);
    return calendar;
}

const TIME_TEXT = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;
const DATE_TEXT = /^\d{4}-\d{2}-\d{2}$/;
const END_OF_DAY = "23:59:59.999999999";

function toTime(value: unknown, name: string): Temporal.PlainTime {
    if (isPlainTime(value)) return value;
    if (typeof value !== "string") {
        throw new TypeError(
            `Expected ${name} to be a Temporal.PlainTime or "HH:mm" string.`
        );
    }
    if (!TIME_TEXT.test(value)) {
        throw new RangeError(
            `Expected ${name} to be "HH:mm" or "HH:mm:ss", received "${value}".`
        );
    }
    return Temporal.PlainTime.from(value);
}

function toDate(value: unknown, name: string): Temporal.PlainDate {
    if (isPlainDate(value)) return toIsoDate(value);
    if (typeof value !== "string") {
        throw new TypeError(
            `Expected ${name} to be a Temporal.PlainDate or "YYYY-MM-DD" string.`
        );
    }
    if (!DATE_TEXT.test(value)) {
        throw new RangeError(
            `Expected ${name} to be "YYYY-MM-DD", received "${value}".`
        );
    }
    return Temporal.PlainDate.from(value);
}

function toWallWindow({ start, end }: WorkingWindow): WallWindow {
    const open = clockNs(start);
    const close = clockNs(end);
    return [open, close > open ? close : close + DAY_NS];
}

// Validates one day's list and returns it sorted by opening time.
function readWindows(value: unknown, name: string): readonly WorkingWindow[] {
    if (!Array.isArray(value)) {
        throw new TypeError(`Expected ${name} to be an array of windows.`);
    }
    const windows = Array.from(value as unknown[], (window, i) => {
        const label = `${name}[${i}]`;
        assertOptionsObject(window, label);
        if (window === undefined) {
            throw new TypeError(`Expected ${label} to be an object.`);
        }
        const { start: rawStart, end: rawEnd } = window as WorkingWindowInput;
        const start = toTime(rawStart, `${label}.start`);
        const end = toTime(rawEnd, `${label}.end`);
        if (start.equals(end) && clockNs(start) !== 0n) {
            throw new RangeError(
                `Expected ${label} to have different start and end; use "00:00" to "00:00" for the whole day.`
            );
        }
        return Object.freeze({ start, end });
    }).sort((a, b) => Temporal.PlainTime.compare(a.start, b.start));
    for (let i = 1; i < windows.length; i++) {
        const previous = windows[i - 1]!;
        const next = windows[i]!;
        if (toWallWindow(previous)[1] > toWallWindow(next)[0]) {
            throw new RangeError(
                `Overlapping windows in ${name}: ${describeWindow(previous)} and ${describeWindow(next)}.`
            );
        }
    }
    return Object.freeze(windows);
}

function describeWindow({ start, end }: WorkingWindow): string {
    return `${String(start)}-${String(end)}`;
}

function readWeekly(value: unknown): WorkingSchedule["weekly"] {
    const name = "options.workingSchedule.weekly";
    assertOptionsObject(value, name);
    if (value === undefined) {
        throw new TypeError(`Expected ${name} to be an object.`);
    }
    const weekly: Partial<Record<DayOfWeek, readonly WorkingWindow[]>> = {};
    for (const [key, list] of Object.entries(value as object)) {
        // Number() alone would let "01" or "1e0" overwrite Monday.
        if (!/^[1-7]$/.test(key)) {
            throw new RangeError(
                `Expected ${name} keys to be 1 (Monday) through 7 (Sunday), received "${key}".`
            );
        }
        const day = Number(key) as DayOfWeek;
        if (list !== undefined) {
            weekly[day] = readWindows(list, `${name}[${key}]`);
        }
    }
    // An overnight window must not run into the next weekday's first window.
    for (const day of [1, 2, 3, 4, 5, 6, 7] as const) {
        const last = weekly[day]?.at(-1);
        const nextDay = ((day % 7) + 1) as DayOfWeek;
        const first = weekly[nextDay]?.[0];
        if (last && first) {
            if (toWallWindow(last)[1] - DAY_NS > toWallWindow(first)[0]) {
                throw new RangeError(
                    `Overlapping windows: weekday ${day} ${describeWindow(last)} runs into weekday ${nextDay} ${describeWindow(first)}.`
                );
            }
        }
    }
    return Object.freeze(weekly);
}

function readOverrides(value: unknown): readonly WorkingOverride[] {
    const name = "options.workingSchedule.overrides";
    if (!Array.isArray(value)) {
        throw new TypeError(`Expected ${name} to be an array.`);
    }
    const seen = new Set<string>();
    return Object.freeze(
        Array.from(value as unknown[], (override, i) => {
            const label = `${name}[${i}]`;
            assertOptionsObject(override, label);
            if (override === undefined) {
                throw new TypeError(`Expected ${label} to be an object.`);
            }
            const { date: rawDate, windows } = override as WorkingOverrideInput;
            const date = toDate(rawDate, `${label}.date`);
            if (seen.has(date.toString())) {
                throw new RangeError(
                    `Duplicate override for ${date.toString()} in ${name}.`
                );
            }
            seen.add(date.toString());
            return Object.freeze({
                date,
                windows: readWindows(windows, `${label}.windows`),
            });
        })
    );
}

function readSchedule(value: unknown): WorkingSchedule {
    assertOptionsObject(value, "options.workingSchedule");
    const { timeZone, weekly, overrides = [] } = value as WorkingScheduleInput;
    assertValidTimeZone(timeZone, "options.workingSchedule.timeZone");
    return Object.freeze({
        timeZone,
        weekly: readWeekly(weekly),
        overrides: readOverrides(overrides),
    });
}

// The outer envelope reported as `workingHours` for a weekly calendar.
function summarizeSchedule(schedule: WorkingSchedule): WorkingHours {
    const windows = [
        ...Object.values(schedule.weekly).flat(),
        ...schedule.overrides.flatMap((o) => o.windows),
    ];
    if (windows.length === 0) {
        throw new RangeError(
            "Expected options.workingSchedule to have at least one window."
        );
    }
    const wholeDay = windows.some((w) => toWallWindow(w)[1] >= DAY_NS);
    const starts = windows.map((w) => w.start).sort(Temporal.PlainTime.compare);
    const ends = windows.map((w) => w.end).sort(Temporal.PlainTime.compare);
    return Object.freeze({
        start: wholeDay ? Temporal.PlainTime.from("00:00") : starts[0]!,
        end: wholeDay ? Temporal.PlainTime.from(END_OF_DAY) : ends.at(-1)!,
        timeZone: schedule.timeZone,
    });
}

function readWorkingHours(hours: unknown): WorkingHours {
    assertOptionsObject(hours, "options.workingHours");
    const { start, end, timeZone } = hours as WorkingHours;
    if (!isPlainTime(start)) {
        throw new TypeError(
            "Expected options.workingHours.start to be a Temporal.PlainTime."
        );
    }
    if (!isPlainTime(end)) {
        throw new TypeError(
            "Expected options.workingHours.end to be a Temporal.PlainTime."
        );
    }
    assertValidTimeZone(timeZone, "options.workingHours.timeZone");
    if (Temporal.PlainTime.compare(start, end) >= 0) {
        throw new RangeError(
            "Expected options.workingHours.start to be strictly before options.workingHours.end. Use options.workingSchedule for overnight windows."
        );
    }
    return Object.freeze({ start, end, timeZone });
}

// The date rule shared by every working-time function: override, then holiday,
// then weekly windows. The simple form opens on business days only.
function windowsResolver(
    calendar: BusinessCalendar
): (date: Temporal.PlainDate) => readonly WallWindow[] {
    const schedule = calendar.workingSchedule;
    if (!schedule) {
        const open = [toWallWindow(calendar.workingHours)];
        return (date) => (isBusinessDay(date, calendar) ? open : []);
    }
    const weekly = new Map(
        Object.entries(schedule.weekly).map(
            ([day, list]) => [Number(day), list.map(toWallWindow)] as const
        )
    );
    const overrides = new Map(
        schedule.overrides.map(
            (o) => [o.date.toString(), o.windows.map(toWallWindow)] as const
        )
    );
    return (date) =>
        overrides.get(date.toString()) ??
        (calendar.holidays.length > 0 && isHolidayDate(calendar, date)
            ? []
            : (weekly.get(date.dayOfWeek) ?? []));
}

// An override can collide with a neighbouring date's overnight window.
function assertOverridesFit(
    { overrides }: WorkingSchedule,
    windowsOn: (date: Temporal.PlainDate) => readonly WallWindow[]
): void {
    const assertNoSpill = (first: Temporal.PlainDate): void => {
        const second = first.add({ days: 1 });
        const last = windowsOn(first).at(-1);
        const next = windowsOn(second)[0];
        if (last && next && last[1] - DAY_NS > next[0]) {
            throw new RangeError(
                `Overlapping windows: the hours of ${first.toString()} run into those of ${second.toString()}.`
            );
        }
    };
    for (const { date } of overrides) {
        // The first and last representable dates have only one neighbour.
        const day = epochDay(date);
        if (day > FIRST_DAY) assertNoSpill(date.subtract({ days: 1 }));
        if (day < LAST_DAY) assertNoSpill(date);
    }
}

function runsPastMidnight(schedule: WorkingSchedule | undefined): boolean {
    if (!schedule) return false;
    return [
        ...Object.values(schedule.weekly),
        ...schedule.overrides.map((o) => o.windows),
    ].some((list) => list.some((w) => toWallWindow(w)[1] > DAY_NS));
}

/**
 * Creates a validated, immutable {@link BusinessCalendar} with configurable
 * weekend days, fixed/floating holiday rules, observance shifts, and
 * working-hours SLA window.
 *
 * @param options - Optional `weekendDays` (default `[6, 7]`), `holidays` (default `[]`), and either `workingHours` (default `09:00`–`17:00` UTC) or `workingSchedule`.
 * @returns A frozen `BusinessCalendar`.
 * @throws {TypeError} If options or holiday rules have invalid types.
 * @throws {RangeError} If all 7 weekdays are marked as weekends, `workingHours.start >= workingHours.end`, both `workingHours` and `workingSchedule` are given, windows overlap, a schedule has no window, or a holiday rule is out of range.
 * @example
 * ```ts
 * import { createBusinessCalendar, isBusinessDay } from "stellar-time/business";
 *
 * const us = createBusinessCalendar({
 *     holidays: [
 *         { kind: "fixed", month: 7, day: 4, observance: "nearestWeekday", name: "Independence Day" },
 *         { kind: "nthWeekday", month: 11, weekday: 4, nth: 4, name: "Thanksgiving" },
 *     ],
 * });
 * isBusinessDay(Temporal.PlainDate.from("2026-07-03"), us); // false (observed July 4)
 *
 * const lunch = [{ start: "09:00", end: "12:00" }, { start: "13:00", end: "17:00" }];
 * createBusinessCalendar({
 *     workingSchedule: {
 *         timeZone: "America/New_York",
 *         weekly: { 1: lunch, 2: lunch, 3: lunch, 4: lunch, 5: lunch },
 *         overrides: [{ date: "2026-12-24", windows: [{ start: "09:00", end: "12:00" }] }],
 *     },
 * });
 * ```
 */
export function createBusinessCalendar(
    options?: BusinessCalendarOptions
): BusinessCalendar {
    assertOptionsObject(options);

    const {
        weekendDays: weekendInput = [6, 7],
        holidays: holidayInput = [],
        workingHours: hours,
        workingSchedule: scheduleInput,
    } = options ?? {};
    if (!Array.isArray(weekendInput)) {
        throw new TypeError("Expected options.weekendDays to be an array.");
    }
    const weekendSet = new Set<DayOfWeek>();
    for (let i = 0; i < weekendInput.length; i++) {
        const day = weekendInput[i];
        assertDayOfWeek(day, `options.weekendDays[${i}]`);
        weekendSet.add(day);
    }
    if (weekendSet.size >= 7) {
        throw new RangeError(
            "A BusinessCalendar must have at least one non-weekend business day per week."
        );
    }

    if (!Array.isArray(holidayInput)) {
        throw new TypeError("Expected options.holidays to be an array.");
    }
    const holidays = Object.freeze(
        Array.from(holidayInput, validateHolidayRule)
    );

    if (hours !== undefined && scheduleInput !== undefined) {
        throw new RangeError(
            "Expected options.workingHours or options.workingSchedule, not both."
        );
    }
    const schedule =
        scheduleInput === undefined ? undefined : readSchedule(scheduleInput);
    const workingHours = schedule
        ? summarizeSchedule(schedule)
        : readWorkingHours(
              hours === undefined
                  ? {
                        start: Temporal.PlainTime.from("09:00"),
                        end: Temporal.PlainTime.from("17:00"),
                        timeZone: "UTC",
                    }
                  : hours
          );

    const calendar: BusinessCalendar = Object.freeze({
        weekendDays: createFrozenReadonlySet(weekendSet),
        holidays,
        workingHours,
        ...(schedule ? { workingSchedule: schedule } : {}),
    });
    calendarStates.set(calendar, {
        weekendSet,
        holidayYearCache: new Map(),
        timeZone: workingHours.timeZone,
        overnight: runsPastMidnight(schedule),
        windowsOn: windowsResolver(calendar),
    });
    if (schedule) {
        assertOverridesFit(schedule, calendarStates.get(calendar)!.windowsOn);
    }
    return calendar;
}

function applyObservance(
    date: Temporal.PlainDate,
    observance: HolidayObservance
): Temporal.PlainDate {
    if (observance === "none") {
        return date;
    }
    const dow = date.dayOfWeek;
    if (dow !== 6 && dow !== 7) {
        return date;
    }
    if (observance === "nearestWeekday") {
        return dow === 6 ? date.subtract({ days: 1 }) : date.add({ days: 1 });
    }
    if (observance === "followingMonday") {
        return date.add({ days: dow === 6 ? 2 : 1 });
    }
    return date.subtract({ days: dow === 6 ? 1 : 2 });
}

function resolveRuleForYear(
    rule: HolidayRule,
    year: number
): Temporal.PlainDate | null {
    if (rule.kind === "date") {
        return rule.date.year === year ? rule.date : null;
    }
    // Resolve built-ins in an equivalent complete Gregorian cycle. Observance
    // may move an otherwise unrepresentable weekend into the supported range.
    const safeYear = completeYear(year);
    if (rule.kind !== "custom" && safeYear !== year) {
        const observed = resolveRuleForYear(rule, safeYear);
        if (!observed) return null;
        const y = observed.year + year - safeYear;
        return isRepresentableDay(y, observed.month, observed.day)
            ? new Temporal.PlainDate(y, observed.month, observed.day)
            : null;
    }
    if (rule.kind === "fixed") {
        const daysInMonth = Temporal.PlainYearMonth.from({
            year,
            month: rule.month,
        }).daysInMonth;
        if (rule.day > daysInMonth) {
            return null;
        }
        const raw = Temporal.PlainDate.from({
            year,
            month: rule.month,
            day: rule.day,
        });
        return applyObservance(raw, rule.observance ?? "none");
    }
    if (rule.kind === "nthWeekday") {
        return nthWeekdayOfMonth(year, rule.month, rule.weekday, rule.nth);
    }
    const resolved = rule.resolve(year);
    if (resolved !== null && !isPlainDate(resolved)) {
        throw new TypeError(
            "Expected custom holiday rule resolve(year) to return a Temporal.PlainDate or null."
        );
    }
    return resolved !== null ? toIsoDate(resolved) : null;
}

function getHolidayDatesForYear(
    calendar: BusinessCalendar,
    year: number
): ReadonlySet<number> {
    // Callers return early for calendars without holidays.
    const state = calendarStates.get(calendar)!;
    return getOrCreateCached(state.holidayYearCache, String(year), () => {
        const dates = new Set<number>();
        // Check adjacent years so observance shifts across Dec 31 / Jan 1 are captured.
        for (const offset of [-1, 0, 1]) {
            const y = year + offset;
            if (y < MIN_YEAR || y > MAX_YEAR) continue;
            for (const rule of calendar.holidays) {
                const d = resolveRuleForYear(rule, y);
                if (d !== null && d.year === year) {
                    dates.add(d.month * 100 + d.day);
                }
            }
        }
        return dates;
    });
}

// `iso` must be in the ISO calendar.
function isHolidayDate(
    calendar: BusinessCalendar,
    iso: Temporal.PlainDate
): boolean {
    return getHolidayDatesForYear(calendar, iso.year).has(
        iso.month * 100 + iso.day
    );
}

/**
 * Returns `true` if `date` is an observed holiday in `calendar`.
 *
 * @param date - A `Temporal.PlainDate`.
 * @param calendar - Optional `BusinessCalendar` (defaults to standard Mon–Fri with no holidays).
 * @returns `true` if `date` matches any holiday rule in `calendar`.
 * @throws {TypeError} If `date` is not a `Temporal.PlainDate` or `calendar` is invalid.
 * @example
 * ```ts
 * import { createBusinessCalendar, isHoliday } from "stellar-time/business";
 *
 * const cal = createBusinessCalendar({
 *     holidays: [{ kind: "fixed", month: 7, day: 4, observance: "nearestWeekday" }],
 * });
 * isHoliday(Temporal.PlainDate.from("2026-07-03"), cal); // true (observed Friday)
 * isHoliday(Temporal.PlainDate.from("2026-07-04"), cal); // false
 * ```
 */
export function isHoliday(
    date: Temporal.PlainDate,
    calendar?: BusinessCalendar
): boolean {
    assertPlainDate(date, "date");
    const cal = resolveCalendar(calendar);
    if (cal.holidays.length === 0) {
        return false;
    }
    return isHolidayDate(cal, toIsoDate(date));
}

/**
 * Returns all observed holiday dates in `calendar` for the given ISO `year`,
 * sorted in ascending chronological order with observance shifts applied.
 *
 * @param year - Integer ISO calendar year (e.g., `2026`).
 * @param calendar - Optional `BusinessCalendar` (defaults to standard Mon–Fri with no holidays).
 * @returns Sorted array of unique observed `Temporal.PlainDate` holidays in `year`.
 * @throws {TypeError} If `year` is not a number or `calendar` is invalid.
 * @throws {RangeError} If `year` is not an integer in −271821…275760.
 * @example
 * ```ts
 * import { createBusinessCalendar, holidaysInYear } from "stellar-time/business";
 *
 * const cal = createBusinessCalendar({
 *     holidays: [
 *         { kind: "fixed", month: 7, day: 4, observance: "nearestWeekday" },
 *     ],
 * });
 * holidaysInYear(2026, cal); // [2026-07-03]
 * ```
 */
export function holidaysInYear(
    year: number,
    calendar?: BusinessCalendar
): Temporal.PlainDate[] {
    assertIntegerInRange(year, MIN_YEAR, MAX_YEAR, "year");
    const cal = resolveCalendar(calendar);
    if (cal.holidays.length === 0) {
        return [];
    }
    return Array.from(getHolidayDatesForYear(cal, year))
        .sort((a, b) => a - b)
        .map(
            (key) =>
                new Temporal.PlainDate(year, Math.floor(key / 100), key % 100)
        );
}

/**
 * Lazily yields every observed holiday in `calendar` falling within `[start, end]`
 * inclusive, in ascending chronological order.
 *
 * @param start - Inclusive start `Temporal.PlainDate`.
 * @param end - Inclusive end `Temporal.PlainDate`.
 * @param calendar - Optional `BusinessCalendar`.
 * @returns A generator yielding each observed holiday in `[start, end]`.
 * @throws {TypeError} If `start` or `end` is not a `Temporal.PlainDate`, or `calendar` is invalid.
 * @throws {RangeError} If `start` is after `end`.
 * @example
 * ```ts
 * import { createBusinessCalendar, eachHoliday } from "stellar-time/business";
 *
 * const cal = createBusinessCalendar({
 *     holidays: [{ kind: "fixed", month: 1, day: 1 }],
 * });
 * const list = Array.from(
 *     eachHoliday(
 *         Temporal.PlainDate.from("2026-01-01"),
 *         Temporal.PlainDate.from("2027-12-31"),
 *         cal
 *     )
 * ); // [2026-01-01, 2027-01-01]
 * ```
 */
export function eachHoliday(
    start: Temporal.PlainDate,
    end: Temporal.PlainDate,
    calendar?: BusinessCalendar
): Generator<Temporal.PlainDate, void, undefined> {
    assertPlainDate(start, "start");
    assertPlainDate(end, "end");
    const cal = resolveCalendar(calendar);
    const startIso = toIsoDate(start);
    const endIso = toIsoDate(end);
    assertOnOrBefore(Temporal.PlainDate.compare(startIso, endIso) > 0);
    return (function* iterateHolidays(): Generator<
        Temporal.PlainDate,
        void,
        undefined
    > {
        if (cal.holidays.length === 0) {
            return;
        }
        for (let year = startIso.year; year <= endIso.year; year++) {
            const yearly = holidaysInYear(year, cal);
            for (const holiday of yearly) {
                if (
                    Temporal.PlainDate.compare(holiday, startIso) >= 0 &&
                    Temporal.PlainDate.compare(holiday, endIso) <= 0
                ) {
                    yield holiday;
                }
            }
        }
    })();
}

/**
 * Returns `true` if `date` is a business day (neither a weekend day nor a holiday)
 * according to `calendar`.
 *
 * @param date - A `Temporal.PlainDate`.
 * @param calendar - Optional `BusinessCalendar` (defaults to standard Mon–Fri with no holidays).
 * @returns `true` when `date` is a business day.
 * @throws {TypeError} If `date` is not a `Temporal.PlainDate` or `calendar` is invalid.
 * @example
 * ```ts
 * import { isBusinessDay } from "stellar-time/business";
 *
 * isBusinessDay(Temporal.PlainDate.from("2026-06-12")); // true (Friday)
 * isBusinessDay(Temporal.PlainDate.from("2026-06-13")); // false (Saturday)
 * ```
 */
export function isBusinessDay(
    date: Temporal.PlainDate,
    calendar?: BusinessCalendar
): boolean {
    assertPlainDate(date, "date");
    const cal = resolveCalendar(calendar);
    const iso = toIsoDate(date);
    const state = calendarStates.get(cal)!;
    if (state.weekendSet.has(iso.dayOfWeek as DayOfWeek)) {
        return false;
    }
    if (cal.holidays.length === 0) {
        return true;
    }
    return !isHolidayDate(cal, iso);
}

function adjacentBusinessDay(
    date: Temporal.PlainDate,
    calendar: BusinessCalendar,
    step: 1 | -1
): Temporal.PlainDate {
    let cursor = date.add({ days: step });
    let skipped = 0;
    while (!isBusinessDay(cursor, calendar)) {
        skipped++;
        if (skipped >= MAX_CONSECUTIVE_NON_BUSINESS_DAYS) {
            throw new RangeError(
                "No business day found within 4 years; check calendar weekendDays and holiday rules."
            );
        }
        cursor = cursor.add({ days: step });
    }
    return cursor;
}

/**
 * Returns the first business day strictly after `date`.
 *
 * @param date - Starting `Temporal.PlainDate`.
 * @param calendar - Optional `BusinessCalendar`.
 * @returns Next business day after `date`.
 * @throws {TypeError} If `date` is not a `Temporal.PlainDate` or `calendar` is invalid.
 * @throws {RangeError} If no business day is found within 4 years.
 * @example
 * ```ts
 * import { nextBusinessDay } from "stellar-time/business";
 *
 * nextBusinessDay(Temporal.PlainDate.from("2026-06-12")); // 2026-06-15 (Friday to Monday)
 * ```
 */
export function nextBusinessDay(
    date: Temporal.PlainDate,
    calendar?: BusinessCalendar
): Temporal.PlainDate {
    assertPlainDate(date, "date");
    return adjacentBusinessDay(date, resolveCalendar(calendar), 1);
}

/**
 * Returns the first business day strictly before `date`.
 *
 * @param date - Starting `Temporal.PlainDate`.
 * @param calendar - Optional `BusinessCalendar`.
 * @returns Previous business day before `date`.
 * @throws {TypeError} If `date` is not a `Temporal.PlainDate` or `calendar` is invalid.
 * @throws {RangeError} If no business day is found within 4 years.
 * @example
 * ```ts
 * import { previousBusinessDay } from "stellar-time/business";
 *
 * previousBusinessDay(Temporal.PlainDate.from("2026-06-15")); // 2026-06-12 (Monday to Friday)
 * ```
 */
export function previousBusinessDay(
    date: Temporal.PlainDate,
    calendar?: BusinessCalendar
): Temporal.PlainDate {
    assertPlainDate(date, "date");
    return adjacentBusinessDay(date, resolveCalendar(calendar), -1);
}

function assertDayCount(days: unknown): asserts days is number {
    assertNumber(days, "days");
    if (!Number.isSafeInteger(days)) {
        throw new RangeError(
            `Expected days to be a safe integer, received ${String(days)}.`
        );
    }
}

/**
 * Business days in ISO `[start, end]` by arithmetic. Resolves holidays only for
 * years with a weekday in the range, as walking the days would.
 */
function countRange(
    calendar: BusinessCalendar,
    start: Temporal.PlainDate,
    end: Temporal.PlainDate
): number {
    const { weekendSet } = calendarStates.get(calendar)!;
    const totalDays = start.until(end).days + 1;
    let count = Math.floor(totalDays / 7) * (7 - weekendSet.size);
    let dow = start.dayOfWeek;
    for (let i = 0; i < totalDays % 7; i++) {
        if (!weekendSet.has(dow as DayOfWeek)) count++;
        dow = (dow % 7) + 1;
    }
    if (calendar.holidays.length === 0) return count;
    const first = start.month * 100 + start.day;
    const last = end.month * 100 + end.day;
    for (let year = start.year; year <= end.year; year++) {
        const from = year === start.year ? first : 101;
        const to = year === end.year ? last : 1231;
        // Only an edge year can consist of weekend days alone.
        if (!hasWeekday(start, end, year, weekendSet)) continue;
        for (const key of getHolidayDatesForYear(calendar, year)) {
            if (key < from || key > to) continue;
            const holiday = new Temporal.PlainDate(
                year,
                Math.floor(key / 100),
                key % 100
            );
            if (!weekendSet.has(holiday.dayOfWeek as DayOfWeek)) count--;
        }
    }
    return count;
}

// Whether the part of `[start, end]` inside `year` contains a non-weekend day.
function hasWeekday(
    start: Temporal.PlainDate,
    end: Temporal.PlainDate,
    year: number,
    weekendSet: ReadonlySet<DayOfWeek>
): boolean {
    if (year !== start.year && year !== end.year) return true;
    const from =
        year === start.year ? start : new Temporal.PlainDate(year, 1, 1);
    const to = year === end.year ? end : new Temporal.PlainDate(year, 12, 31);
    const length = Math.min(from.until(to).days + 1, 7);
    for (let i = 0; i < length; i++) {
        const dow = ((from.dayOfWeek - 1 + i) % 7) + 1;
        if (!weekendSet.has(dow as DayOfWeek)) return true;
    }
    return false;
}

/**
 * The last business day left in the cursor's ISO year in the direction of
 * travel, with the number of business days up to it, when that is fewer than
 * `remaining`. Never looks at another year.
 */
function yearJump(
    cursor: Temporal.PlainDate,
    remaining: number,
    calendar: BusinessCalendar,
    step: 1 | -1
): { readonly date: Temporal.PlainDate; readonly days: number } | undefined {
    const iso = toIsoDate(cursor);
    // The extreme years are partial; walk them.
    if (iso.year <= MIN_YEAR + 1 || iso.year >= MAX_YEAR - 1) return undefined;
    const edge =
        step === 1
            ? new Temporal.PlainDate(iso.year, 12, 31)
            : new Temporal.PlainDate(iso.year, 1, 1);
    if (iso.equals(edge)) return undefined;
    const next = iso.add({ days: step });
    const days =
        step === 1
            ? countRange(calendar, next, edge)
            : countRange(calendar, edge, next);
    if (days === 0 || days >= remaining) return undefined;
    let last = edge;
    while (!isBusinessDay(last, calendar)) last = last.add({ days: -step });
    return { date: last.withCalendar(cursor.calendarId), days };
}

/**
 * Adds `days` business days to `date` (supporting positive, zero, and negative
 * safe integer values).
 *
 * Time complexity: O(1) without holiday rules. With `h` rules, O(y·h) for the
 * `y` years crossed, plus single-day steps around each year boundary and over
 * the final stretch.
 *
 * @param date - Starting `Temporal.PlainDate`.
 * @param days - Safe integer number of business days to add (negative subtracts).
 * @param calendar - Optional `BusinessCalendar`.
 * @returns The resulting `Temporal.PlainDate`.
 * @throws {TypeError} If `date` is not a `Temporal.PlainDate`, `days` is not a number, or `calendar` is invalid.
 * @throws {RangeError} If `days` is not a safe integer or no business day is found within 4 years.
 * @example
 * ```ts
 * import { addBusinessDays, createBusinessCalendar } from "stellar-time/business";
 *
 * const cal = createBusinessCalendar({
 *     holidays: [{ kind: "fixed", month: 7, day: 4, observance: "nearestWeekday" }],
 * });
 * addBusinessDays(Temporal.PlainDate.from("2026-07-02"), 2, cal); // 2026-07-07 (skips Jul 3 and the weekend)
 * addBusinessDays(Temporal.PlainDate.from("2026-06-15"), -1); // 2026-06-12
 * ```
 */
export function addBusinessDays(
    date: Temporal.PlainDate,
    days: number,
    calendar?: BusinessCalendar
): Temporal.PlainDate {
    assertPlainDate(date, "date");
    assertDayCount(days);
    const cal = resolveCalendar(calendar);
    if (days === 0) {
        return Temporal.PlainDate.from(date);
    }
    const step = days > 0 ? 1 : -1;
    let remaining = Math.abs(days);
    let cursor = date;

    if (cal.holidays.length === 0) {
        const state = calendarStates.get(cal)!;
        const businessDaysPerWeek = 7 - state.weekendSet.size;
        const fullWeeks = Math.floor((remaining - 1) / businessDaysPerWeek);
        if (fullWeeks > 0) {
            cursor = cursor.add({ days: step * fullWeeks * 7 });
            remaining -= fullWeeks * businessDaysPerWeek;
        }
    }

    let triedYear: number | undefined;
    while (remaining > 0) {
        if (remaining > MIN_JUMP_DAYS && cal.holidays.length > 0) {
            const year = toIsoDate(cursor).year;
            if (year !== triedYear) {
                triedYear = year;
                const jump = yearJump(cursor, remaining, cal, step);
                if (jump) {
                    cursor = jump.date;
                    remaining -= jump.days;
                    continue;
                }
            }
        }
        cursor = adjacentBusinessDay(cursor, cal, step);
        remaining--;
    }
    return cursor;
}

/**
 * Subtracts `days` business days from `date`.
 *
 * Time complexity: the same as {@link addBusinessDays}.
 *
 * @param date - Starting `Temporal.PlainDate`.
 * @param days - Safe integer number of business days to subtract.
 * @param calendar - Optional `BusinessCalendar`.
 * @returns The resulting `Temporal.PlainDate`.
 * @throws {TypeError} If `date` is not a `Temporal.PlainDate`, `days` is not a number, or `calendar` is invalid.
 * @throws {RangeError} If `days` is not a safe integer or no business day is found within 4 years.
 * @example
 * ```ts
 * import { createBusinessCalendar, subtractBusinessDays } from "stellar-time/business";
 *
 * const cal = createBusinessCalendar({
 *     holidays: [{ kind: "fixed", month: 7, day: 4, observance: "nearestWeekday" }],
 * });
 * subtractBusinessDays(Temporal.PlainDate.from("2026-07-07"), 2, cal); // 2026-07-02
 * ```
 */
export function subtractBusinessDays(
    date: Temporal.PlainDate,
    days: number,
    calendar?: BusinessCalendar
): Temporal.PlainDate {
    assertDayCount(days);
    return addBusinessDays(date, -days, calendar);
}

/**
 * Counts the number of business days in the inclusive interval `[start, end]`.
 *
 * Time complexity: O(1) without holiday rules, otherwise O(y·h) for `y` years
 * in the range and `h` rules.
 *
 * @param start - Lower `Temporal.PlainDate` bound.
 * @param end - Upper `Temporal.PlainDate` bound (`start <= end`).
 * @param calendar - Optional `BusinessCalendar`.
 * @returns Count of business days in `[start, end]`.
 * @throws {TypeError} If `start` or `end` is not a `Temporal.PlainDate` or `calendar` is invalid.
 * @throws {RangeError} If `start > end`.
 * @example
 * ```ts
 * import { countBusinessDays } from "stellar-time/business";
 *
 * countBusinessDays(
 *     Temporal.PlainDate.from("2026-06-01"),
 *     Temporal.PlainDate.from("2026-06-30")
 * ); // 22
 * ```
 */
export function countBusinessDays(
    start: Temporal.PlainDate,
    end: Temporal.PlainDate,
    calendar?: BusinessCalendar
): number {
    assertPlainDate(start, "start");
    assertPlainDate(end, "end");
    const cal = resolveCalendar(calendar);
    assertNotAfter(Temporal.PlainDate.compare(start, end) > 0);
    return countRange(cal, toIsoDate(start), toIsoDate(end));
}

/**
 * Lazily yields every business day in the inclusive interval `[start, end]`.
 *
 * @param start - Lower `Temporal.PlainDate` bound.
 * @param end - Upper `Temporal.PlainDate` bound (`start <= end`).
 * @param calendar - Optional `BusinessCalendar`.
 * @yields Each business `Temporal.PlainDate` in `[start, end]`.
 * @throws {TypeError} If `start` or `end` is not a `Temporal.PlainDate` or `calendar` is invalid.
 * @throws {RangeError} If `start > end`.
 * @example
 * ```ts
 * import { eachBusinessDay } from "stellar-time/business";
 *
 * eachBusinessDay(
 *     Temporal.PlainDate.from("2026-06-12"),
 *     Temporal.PlainDate.from("2026-06-16")
 * ); // [2026-06-12, 2026-06-15, 2026-06-16]
 * ```
 */
export function eachBusinessDay(
    start: Temporal.PlainDate,
    end: Temporal.PlainDate,
    calendar?: BusinessCalendar
): Generator<Temporal.PlainDate, void, undefined> {
    assertPlainDate(start, "start");
    assertPlainDate(end, "end");
    const cal = resolveCalendar(calendar);
    assertNotAfter(Temporal.PlainDate.compare(start, end) > 0);
    return (function* iterateBusinessDays(): Generator<
        Temporal.PlainDate,
        void,
        undefined
    > {
        let cursor = Temporal.PlainDate.from(start);
        while (Temporal.PlainDate.compare(cursor, end) <= 0) {
            if (isBusinessDay(cursor, cal)) {
                yield cursor;
            }
            if (Temporal.PlainDate.compare(cursor, end) === 0) return;
            cursor = cursor.add({ days: 1 });
        }
    })();
}

function clockNs(time: Temporal.PlainTime): bigint {
    return BigInt(
        ((time.hour * 60 + time.minute) * 60 + time.second) * 1e9 +
            time.millisecond * 1e6 +
            time.microsecond * 1e3 +
            time.nanosecond
    );
}

// Wall-clock spans of one date: its own windows plus the previous date's
// overnight remainder, joined where the two meet.
function dayWindows(
    windowsOn: (date: Temporal.PlainDate) => readonly WallWindow[],
    date: Temporal.PlainDate,
    hasPrevious: boolean
): readonly WallWindow[] {
    const own = windowsOn(date);
    if (!hasPrevious) return own;
    const spill = windowsOn(date.subtract({ days: 1 })).at(-1);
    if (!spill || spill[1] <= DAY_NS) return own;
    const merged: [bigint, bigint][] = [[0n, spill[1] - DAY_NS]];
    for (const [open, close] of own) {
        const last = merged.at(-1)!;
        if (open <= last[1]) {
            if (close > last[1]) last[1] = close;
        } else merged.push([open, close]);
    }
    return merged;
}

// Walk the instant axis, where local time is linear between offset changes.
// Splitting again at local midnight gives each segment a single local date.
function* workingSegments(
    cursor: bigint,
    limit: bigint,
    cal: BusinessCalendar,
    guard = false
): Generator<readonly [bigint, bigint], void, undefined> {
    const { timeZone, windowsOn, overnight } = calendarStates.get(cal)!;
    // The simple form's one window. Holiday rules are consulted only for time
    // inside it, so custom resolvers run no more often than they need to.
    const hours = cal.workingSchedule
        ? undefined
        : toWallWindow(cal.workingHours);
    let lastWork = cursor;
    const reverse = cursor > limit;
    // The next offset change in the direction of travel, queried once until passed.
    let transition: bigint | null | undefined;
    // Both walking directions revisit a date after an offset change.
    let cachedDate: Temporal.PlainDate | undefined;
    let windows: readonly WallWindow[] = [];
    while (cursor !== limit) {
        const sample = reverse ? cursor - 1n : cursor;
        const local = new Temporal.ZonedDateTime(sample, timeZone);
        const wall = sample + BigInt(local.offsetNanoseconds);
        const midnight = sample - (((wall % DAY_NS) + DAY_NS) % DAY_NS);
        let left = reverse ? midnight : cursor;
        let right = reverse ? cursor : midnight + DAY_NS;
        if (
            transition === undefined ||
            (transition !== null &&
                (reverse ? transition >= cursor : transition <= cursor))
        ) {
            // previous is exclusive, so query the exclusive edge, not the sample.
            const edge =
                !reverse || cursor > MAX_NS
                    ? local
                    : new Temporal.ZonedDateTime(cursor, timeZone);
            transition =
                edge.getTimeZoneTransition(reverse ? "previous" : "next")
                    ?.epochNanoseconds ?? null;
        }
        if (reverse) {
            if (transition !== null && transition > left) left = transition;
            if (left < limit) left = limit;
        } else {
            if (transition !== null && transition < right) right = transition;
            if (right > limit) right = limit;
        }
        const outside =
            hours !== undefined &&
            (right <= midnight + hours[0] || left >= midnight + hours[1]);
        const date = outside ? undefined : local.toPlainDate();
        if (date && (!cachedDate || !date.equals(cachedDate))) {
            cachedDate = date;
            windows = dayWindows(
                windowsOn,
                date,
                // The first PlainDate has no previous one. Compare wall days:
                // that date's UTC midnight can precede the instant range.
                overnight && midnight + wall - sample >= -MAX_NS
            );
        }
        const count = outside ? 0 : windows.length;
        for (let i = 0; i < count; i++) {
            const [open, close] = windows[reverse ? count - 1 - i : i]!;
            const lo = left > midnight + open ? left : midnight + open;
            const hi = right < midnight + close ? right : midnight + close;
            if (lo < hi) {
                yield [lo, hi];
                lastWork = reverse ? lo : hi;
            }
        }
        cursor = reverse ? left : right;
        if (
            guard &&
            (reverse ? lastWork - cursor : cursor - lastWork) >=
                BigInt(MAX_CONSECUTIVE_NON_BUSINESS_DAYS) * DAY_NS
        ) {
            throw new RangeError(
                "No working time found within 4 years; check weekendDays and holiday rules."
            );
        }
    }
}

/**
 * Advances `start` by `duration` of working time within the business calendar's
 * DST-safe wall-clock `workingHours` windows, returning the resulting
 * `Temporal.ZonedDateTime` in `calendar.workingHours.timeZone`.
 *
 * Time complexity: O(d·w + t + y·h) for `d` days walked to the result, `w`
 * working windows per day, `t` offset transitions and `h` holiday rules over
 * `y` years.
 *
 * @param start - Starting `Temporal.Instant` or `Temporal.ZonedDateTime`.
 * @param duration - Non-negative time-only `Temporal.Duration` or `Temporal.DurationLike`.
 * @param calendar - Optional `BusinessCalendar` (defaults to Mon–Fri `09:00`–`17:00` UTC).
 * @returns The SLA target `Temporal.ZonedDateTime` in `calendar.workingHours.timeZone`.
 * @throws {TypeError} If `start`, `duration`, or `calendar` has an invalid type.
 * @throws {RangeError} If `duration` is negative or contains calendar units (`years`/`months`/`weeks`/`days`).
 * @example
 * ```ts
 * import { addBusinessHours, createBusinessCalendar } from "stellar-time/business";
 *
 * const ny = createBusinessCalendar({
 *     workingHours: {
 *         start: Temporal.PlainTime.from("09:00"),
 *         end: Temporal.PlainTime.from("17:00"),
 *         timeZone: "America/New_York",
 *     },
 * });
 * const target = addBusinessHours(
 *     Temporal.ZonedDateTime.from("2026-06-12T16:00[America/New_York]"), // Friday 4 PM
 *     { hours: 3 },
 *     ny
 * ); // Monday 2026-06-15T11:00[America/New_York]
 * ```
 */
export function addBusinessHours(
    start: Temporal.Instant | Temporal.ZonedDateTime,
    duration: Temporal.Duration | Temporal.DurationLike,
    calendar?: BusinessCalendar
): Temporal.ZonedDateTime {
    return moveWorkingTime(start, calendar, false, duration);
}

// Navigation mode for moveWorkingTime: find the nearest working instant instead
// of consuming a duration. A symbol keeps caller-supplied `null` a TypeError.
const NAVIGATE: unique symbol = Symbol("navigate");

function searchLimit(reverse: boolean, navigating: boolean): bigint {
    if (reverse) return -MAX_NS;
    return navigating ? MAX_NS + 1n : MAX_NS;
}

function moveWorkingTime(
    start: Temporal.Instant | Temporal.ZonedDateTime,
    calendar: BusinessCalendar | undefined,
    reverse: boolean,
    duration: Temporal.Duration | Temporal.DurationLike | typeof NAVIGATE
): Temporal.ZonedDateTime {
    assertInstantOrZoned(start, "start");
    const cal = resolveCalendar(calendar);
    let remainingNs =
        duration === NAVIGATE
            ? 0n
            : timeOnlyNanoseconds(
                  duration,
                  "duration",
                  "working-hours SLA math"
              );
    const calendarId =
        start instanceof Temporal.Instant ? "iso8601" : start.calendarId;
    const at = (ns: bigint) =>
        new Temporal.ZonedDateTime(ns, cal.workingHours.timeZone, calendarId);
    const ns = start.epochNanoseconds;
    if (duration !== NAVIGATE && !remainingNs) return at(ns);
    const from = reverse && duration === NAVIGATE ? ns + 1n : ns;
    const limit = searchLimit(reverse, duration === NAVIGATE);
    if (remainingNs <= (reverse ? from - limit : limit - from)) {
        for (const [lo, hi] of workingSegments(from, limit, cal, true)) {
            if (duration === NAVIGATE) return at(reverse ? hi - 1n : lo);
            if (remainingNs <= hi - lo)
                return at(reverse ? hi - remainingNs : lo + remainingNs);
            remainingNs -= hi - lo;
        }
    }
    throw new RangeError(
        "Working-time result exceeds the Temporal instant range."
    );
}

/**
 * Walks backward through actual working time in O(days + transitions).
 * @param start - Exclusive upper instant for subtraction.
 * @param duration - Nonnegative time-only duration; zero preserves the instant.
 * @param calendar - Business calendar, defaulting to weekdays 09:00–17:00 UTC.
 * @returns The earlier deadline in the working zone.
 * @throws {TypeError} For invalid inputs.
 * @throws {RangeError} For invalid durations, range overflow or four years without work.
 * @example
 * ```ts
 * import { subtractBusinessHours } from "stellar-time/business";
 * subtractBusinessHours(Temporal.Instant.from("2026-06-15T09:00Z"), { hours: 1 }); // Friday 16:00 UTC
 * ```
 */
export function subtractBusinessHours(
    start: Temporal.Instant | Temporal.ZonedDateTime,
    duration: Temporal.Duration | Temporal.DurationLike,
    calendar?: BusinessCalendar
): Temporal.ZonedDateTime {
    return moveWorkingTime(start, calendar, true, duration);
}

/**
 * Finds the first working instant at or after a timestamp in O(days + transitions).
 * @param start - Inclusive lower bound.
 * @param calendar - Optional working schedule.
 * @returns The nearest eligible instant in the working zone.
 * @throws {TypeError} For invalid inputs.
 * @throws {RangeError} On range exhaustion or four years without work.
 * @example
 * ```ts
 * import { nextWorkingTime } from "stellar-time/business";
 * nextWorkingTime(Temporal.Instant.from("2026-06-14T09:00Z")); // Monday 09:00 UTC
 * ```
 */
export function nextWorkingTime(
    start: Temporal.Instant | Temporal.ZonedDateTime,
    calendar?: BusinessCalendar
): Temporal.ZonedDateTime {
    return moveWorkingTime(start, calendar, false, NAVIGATE);
}

/**
 * Searches backward in O(days + transitions); closing time itself is excluded.
 * @param start - Inclusive upper bound.
 * @param calendar - Optional working schedule.
 * @returns The last eligible instant at or before start, in the working zone.
 * @throws {TypeError} For invalid inputs.
 * @throws {RangeError} On range exhaustion or four years without work.
 * @example
 * ```ts
 * import { previousWorkingTime } from "stellar-time/business";
 * previousWorkingTime(Temporal.Instant.from("2026-06-14T09:00Z")); // Friday 16:59:59.999999999 UTC
 * ```
 */
export function previousWorkingTime(
    start: Temporal.Instant | Temporal.ZonedDateTime,
    calendar?: BusinessCalendar
): Temporal.ZonedDateTime {
    return moveWorkingTime(start, calendar, true, NAVIGATE);
}

/**
 * Enumerates contiguous working spans, clipped to `[start, end)`, in O(days + transitions).
 * @param start - Inclusive lower bound.
 * @param end - Exclusive upper bound.
 * @param calendar - Optional working schedule.
 * @returns Lazy half-open ISO intervals in the working zone.
 * @throws {TypeError} For invalid inputs.
 * @throws {RangeError} When start follows end.
 * @example
 * ```ts
 * import { eachWorkingInterval } from "stellar-time/business";
 * const start = Temporal.Instant.from("2026-06-15T00:00Z");
 * const spans = [...eachWorkingInterval(start, start.add({ hours: 24 }))];
 * ```
 */
export function eachWorkingInterval(
    start: Temporal.Instant | Temporal.ZonedDateTime,
    end: Temporal.Instant | Temporal.ZonedDateTime,
    calendar?: BusinessCalendar
): Generator<ZonedInterval, void, undefined> {
    assertInstantOrZoned(start, "start");
    assertInstantOrZoned(end, "end");
    const cal = resolveCalendar(calendar);
    assertOnOrBefore(start.epochNanoseconds > end.epochNanoseconds);
    const at = (ns: bigint) =>
        new Temporal.ZonedDateTime(ns, cal.workingHours.timeZone);
    return (function* () {
        let pending: bigint | undefined;
        let stop = 0n;
        for (const [lo, hi] of workingSegments(
            start.epochNanoseconds,
            end.epochNanoseconds,
            cal
        )) {
            if (pending !== undefined && stop !== lo) {
                yield zonedInterval(at(pending), at(stop));
                pending = undefined;
            }
            pending ??= lo;
            stop = hi;
        }
        if (pending !== undefined) yield zonedInterval(at(pending), at(stop));
    })();
}

/**
 * Computes the exact elapsed working time between `start` and `end` (`start <= end`)
 * across business days within `calendar.workingHours`, DST-safely.
 *
 * Time complexity: O(d·w + t + y·h) for `d` days from `start` to `end`, `w`
 * working windows per day, `t` offset transitions and `h` holiday rules over
 * `y` years.
 *
 * @param start - Lower `Temporal.Instant` or `Temporal.ZonedDateTime`.
 * @param end - Upper `Temporal.Instant` or `Temporal.ZonedDateTime` (`start <= end`).
 * @param calendar - Optional `BusinessCalendar` (defaults to Mon–Fri `09:00`–`17:00` UTC).
 * @returns Elapsed working time as a balanced `Temporal.Duration` (largest unit: `"hour"`).
 * @throws {TypeError} If `start`, `end`, or `calendar` has an invalid type.
 * @throws {RangeError} If `start > end`.
 * @example
 * ```ts
 * import { businessHoursBetween } from "stellar-time/business";
 *
 * // Default calendar: Monday–Friday 09:00–17:00 UTC.
 * businessHoursBetween(
 *     Temporal.Instant.from("2026-06-12T16:00Z"), // Friday
 *     Temporal.Instant.from("2026-06-15T10:00Z") // Monday
 * ).toString(); // "PT2H"
 * ```
 */
export function businessHoursBetween(
    start: Temporal.Instant | Temporal.ZonedDateTime,
    end: Temporal.Instant | Temporal.ZonedDateTime,
    calendar?: BusinessCalendar
): Temporal.Duration {
    assertInstantOrZoned(start, "start");
    assertInstantOrZoned(end, "end");
    const cal = resolveCalendar(calendar);
    const startNs = start.epochNanoseconds;
    const endNs = end.epochNanoseconds;
    assertNotAfter(startNs > endNs);
    if (startNs === endNs) {
        return Temporal.Duration.from({ hours: 0 });
    }

    let totalNs = 0n;
    for (const [lo, hi] of workingSegments(startNs, endNs, cal))
        totalNs += hi - lo;

    // The elapsed total ends within [start, end], so it is always representable.
    return Temporal.Instant.fromEpochNanoseconds(startNs).until(
        Temporal.Instant.fromEpochNanoseconds(startNs + totalNs),
        { largestUnit: "hour" }
    );
}
