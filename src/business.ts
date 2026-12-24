import type { DayOfWeek } from "./calendar.js";
import { zonedInterval, type ZonedInterval } from "./interval.js";
import { getOrCreateCached } from "./internal/cache.js";
import {
    completeYear,
    isRepresentableDay,
    nthWeekdayOfMonth,
    timeNanoseconds,
} from "./internal/dates.js";
import {
    DAY_NS,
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
    isDuration,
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
}

/**
 * Immutable business calendar configuration created by {@link createBusinessCalendar}.
 */
export interface BusinessCalendar {
    readonly weekendDays: ReadonlySet<DayOfWeek>;
    readonly holidays: readonly HolidayRule[];
    readonly workingHours: WorkingHours;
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

interface InternalCalendarState {
    readonly weekendSet: ReadonlySet<DayOfWeek>;
    // Observed dates per year, as `month * 100 + day` keys.
    readonly holidayYearCache: Map<string, ReadonlySet<number>>;
}

const calendarStates = new WeakMap<BusinessCalendar, InternalCalendarState>();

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

function assertBusinessCalendar(
    calendar: unknown
): asserts calendar is BusinessCalendar {
    if (
        typeof calendar !== "object" ||
        calendar === null ||
        !calendarStates.has(calendar as BusinessCalendar)
    ) {
        throw new TypeError(
            "Expected calendar to be a BusinessCalendar created by createBusinessCalendar()."
        );
    }
}

function resolveCalendar(calendar?: BusinessCalendar): BusinessCalendar {
    if (calendar === undefined) {
        return getDefaultCalendar();
    }
    assertBusinessCalendar(calendar);
    return calendar;
}

/**
 * Creates a validated, immutable {@link BusinessCalendar} with configurable
 * weekend days, fixed/floating holiday rules, observance shifts, and
 * working-hours SLA window.
 *
 * @param options - Optional `weekendDays` (default `[6, 7]`), `holidays` (default `[]`), and `workingHours` (default `09:00`–`17:00` UTC).
 * @returns A frozen `BusinessCalendar`.
 * @throws {TypeError} If options or holiday rules have invalid types.
 * @throws {RangeError} If all 7 weekdays are marked as weekends, `workingHours.start >= workingHours.end`, or a holiday rule is out of range.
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

    let workingHours: WorkingHours;
    if (hours !== undefined) {
        assertOptionsObject(hours, "options.workingHours");
        const { start, end, timeZone } = hours;
        const wh = { start, end, timeZone };
        if (!isPlainTime(wh.start)) {
            throw new TypeError(
                "Expected options.workingHours.start to be a Temporal.PlainTime."
            );
        }
        if (!isPlainTime(wh.end)) {
            throw new TypeError(
                "Expected options.workingHours.end to be a Temporal.PlainTime."
            );
        }
        assertValidTimeZone(wh.timeZone, "options.workingHours.timeZone");
        if (Temporal.PlainTime.compare(wh.start, wh.end) >= 0) {
            throw new RangeError(
                "Expected options.workingHours.start to be strictly before options.workingHours.end."
            );
        }
        workingHours = Object.freeze({
            start: wh.start,
            end: wh.end,
            timeZone: wh.timeZone,
        });
    } else {
        workingHours = Object.freeze({
            start: Temporal.PlainTime.from("09:00:00"),
            end: Temporal.PlainTime.from("17:00:00"),
            timeZone: "UTC",
        });
    }

    const calendar: BusinessCalendar = Object.freeze({
        weekendDays: createFrozenReadonlySet(weekendSet),
        holidays,
        workingHours,
    });
    calendarStates.set(calendar, {
        weekendSet,
        holidayYearCache: new Map(),
    });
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

function durationToNanoseconds(
    duration: Temporal.Duration | Temporal.DurationLike
): bigint {
    if (
        !isDuration(duration) &&
        (typeof duration !== "object" ||
            duration === null ||
            Array.isArray(duration))
    ) {
        throw new TypeError(
            "Expected duration to be a Temporal.Duration or duration object."
        );
    }
    const dur = isDuration(duration)
        ? duration
        : Temporal.Duration.from(duration);
    if (
        dur.years !== 0 ||
        dur.months !== 0 ||
        dur.weeks !== 0 ||
        dur.days !== 0
    ) {
        throw new RangeError(
            "Expected a time-only duration (hours, minutes, seconds, milliseconds, microseconds, nanoseconds) for working-hours SLA math."
        );
    }
    if (dur.sign < 0) {
        throw new RangeError("Expected duration to be non-negative.");
    }
    return timeNanoseconds(dur);
}

function clockNs(time: Temporal.PlainTime): bigint {
    return BigInt(
        ((time.hour * 60 + time.minute) * 60 + time.second) * 1e9 +
            time.millisecond * 1e6 +
            time.microsecond * 1e3 +
            time.nanosecond
    );
}

// Walk the instant axis, where local time is linear between offset changes.
// Splitting again at local midnight gives each segment a single business date.
function* workingSegments(
    cursor: bigint,
    limit: bigint,
    cal: BusinessCalendar,
    guard = false
): Generator<readonly [bigint, bigint], void, undefined> {
    const { start, end, timeZone } = cal.workingHours;
    const open = clockNs(start);
    const close = clockNs(end);
    let lastWork = cursor;
    const reverse = cursor > limit;
    // The next offset change in the direction of travel, queried once until passed.
    let transition: bigint | null | undefined;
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
        const lo = left > midnight + open ? left : midnight + open;
        const hi = right < midnight + close ? right : midnight + close;
        if (lo < hi && isBusinessDay(local.toPlainDate(), cal)) {
            yield [lo, hi];
            lastWork = reverse ? lo : hi;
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

function moveWorkingTime(
    start: Temporal.Instant | Temporal.ZonedDateTime,
    calendar: BusinessCalendar | undefined,
    reverse: boolean,
    duration: Temporal.Duration | Temporal.DurationLike | typeof NAVIGATE
): Temporal.ZonedDateTime {
    assertInstantOrZoned(start, "start");
    const cal = resolveCalendar(calendar);
    let remainingNs =
        duration === NAVIGATE ? 0n : durationToNanoseconds(duration);
    const calendarId =
        start instanceof Temporal.Instant ? "iso8601" : start.calendarId;
    const at = (ns: bigint) =>
        new Temporal.ZonedDateTime(ns, cal.workingHours.timeZone, calendarId);
    const ns = start.epochNanoseconds;
    if (duration !== NAVIGATE && !remainingNs) return at(ns);
    const from = reverse && duration === NAVIGATE ? ns + 1n : ns;
    const limit = reverse
        ? -MAX_NS
        : duration === NAVIGATE
          ? MAX_NS + 1n
          : MAX_NS;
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
