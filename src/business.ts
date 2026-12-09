import type { DayOfWeek } from "./calendar.js";
import { getOrCreateCached } from "./internal/cache.js";
import {
    assertDayOfWeek,
    assertInstantOrZoned,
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

const VALID_NTH = new Set<number>([1, 2, 3, 4, 5, -1]);

const MAX_DAYS_IN_MONTH = [
    0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31,
] as const;

const MAX_CONSECUTIVE_NON_BUSINESS_DAYS = 1461;

interface InternalCalendarState {
    readonly weekendSet: ReadonlySet<DayOfWeek>;
    readonly holidayYearCache: Map<string, ReadonlySet<string>>;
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

function assertIntegerInRange(
    value: unknown,
    min: number,
    max: number,
    name: string
): asserts value is number {
    if (typeof value !== "number") {
        throw new TypeError(`Expected ${name} to be a number.`);
    }
    if (!Number.isInteger(value) || value < min || value > max) {
        throw new RangeError(
            `Expected ${name} to be an integer between ${min} and ${max}, received ${String(value)}.`
        );
    }
}

function validateHolidayRule(rule: unknown, index: number): HolidayRule {
    if (typeof rule !== "object" || rule === null) {
        throw new TypeError(`Expected holidays[${index}] to be an object.`);
    }
    const candidate = rule as Record<string, unknown>;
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
        const observance = candidate["observance"] ?? "none";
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
        if (typeof nth !== "number" || !VALID_NTH.has(nth)) {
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

    const weekendInput = options?.weekendDays ?? [6, 7];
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

    const holidayInput = options?.holidays ?? [];
    if (!Array.isArray(holidayInput)) {
        throw new TypeError("Expected options.holidays to be an array.");
    }
    const holidays = Object.freeze(
        holidayInput.map((rule, idx) => validateHolidayRule(rule, idx))
    );

    let workingHours: WorkingHours;
    if (options?.workingHours !== undefined) {
        const wh = options.workingHours;
        if (typeof wh !== "object" || wh === null) {
            throw new TypeError(
                "Expected options.workingHours to be an object."
            );
        }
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
        const ym = Temporal.PlainYearMonth.from({ year, month: rule.month });
        if (rule.nth === -1) {
            const lastDay = Temporal.PlainDate.from({
                year,
                month: rule.month,
                day: ym.daysInMonth,
            });
            const diff = (lastDay.dayOfWeek - rule.weekday + 7) % 7;
            return lastDay.subtract({ days: diff });
        }
        const firstDay = Temporal.PlainDate.from({
            year,
            month: rule.month,
            day: 1,
        });
        const offset = (rule.weekday - firstDay.dayOfWeek + 7) % 7;
        const day = 1 + offset + (rule.nth - 1) * 7;
        if (day > ym.daysInMonth) {
            return null;
        }
        return Temporal.PlainDate.from({ year, month: rule.month, day });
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
): ReadonlySet<string> {
    if (calendar.holidays.length === 0) {
        return new Set();
    }
    const state = calendarStates.get(calendar)!;
    return getOrCreateCached(state.holidayYearCache, String(year), () => {
        const dates = new Set<string>();
        // Check adjacent years so observance shifts across Dec 31 / Jan 1 are captured.
        for (let y = year - 1; y <= year + 1; y++) {
            for (const rule of calendar.holidays) {
                const d = resolveRuleForYear(rule, y);
                if (d !== null && d.year === year) {
                    dates.add(d.toString());
                }
            }
        }
        return dates;
    });
}

/**
 * Returns `true` if `date` is an observed holiday in `calendar`.
 *
 * @param date - A `Temporal.PlainDate`.
 * @param calendar - Optional `BusinessCalendar` (defaults to standard Mon–Fri with no holidays).
 * @returns `true` if `date` matches any holiday rule in `calendar`.
 * @throws {TypeError} If `date` is not a `Temporal.PlainDate` or `calendar` is invalid.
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
    const iso = toIsoDate(date);
    return getHolidayDatesForYear(cal, iso.year).has(iso.toString());
}

/**
 * Returns all observed holiday dates in `calendar` for the given ISO `year`,
 * sorted in ascending chronological order with observance shifts applied.
 *
 * @param year - Integer ISO calendar year (e.g., `2026`).
 * @param calendar - Optional `BusinessCalendar` (defaults to standard Mon–Fri with no holidays).
 * @returns Sorted array of unique observed `Temporal.PlainDate` holidays in `year`.
 * @throws {TypeError} If `year` is not a number or `calendar` is invalid.
 * @throws {RangeError} If `year` is not a safe integer.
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
    if (typeof year !== "number") {
        throw new TypeError("Expected year to be a number.");
    }
    if (!Number.isSafeInteger(year)) {
        throw new RangeError(
            `Expected year to be a safe integer, received ${String(year)}.`
        );
    }
    const cal = resolveCalendar(calendar);
    if (cal.holidays.length === 0) {
        return [];
    }
    const dates = Array.from(getHolidayDatesForYear(cal, year), (iso) =>
        Temporal.PlainDate.from(iso)
    );
    dates.sort(Temporal.PlainDate.compare);
    return dates;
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
    if (Temporal.PlainDate.compare(startIso, endIso) > 0) {
        throw new RangeError("Expected start to be on or before end.");
    }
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
    return !getHolidayDatesForYear(cal, iso.year).has(iso.toString());
}

/**
 * Returns the first business day strictly after `date`.
 *
 * @param date - Starting `Temporal.PlainDate`.
 * @param calendar - Optional `BusinessCalendar`.
 * @returns Next business day after `date`.
 * @throws {TypeError} If `date` is not a `Temporal.PlainDate` or `calendar` is invalid.
 * @throws {RangeError} If no business day is found within 4 years.
 */
export function nextBusinessDay(
    date: Temporal.PlainDate,
    calendar?: BusinessCalendar
): Temporal.PlainDate {
    assertPlainDate(date, "date");
    const cal = resolveCalendar(calendar);
    let cursor = date.add({ days: 1 });
    let skipped = 0;
    while (!isBusinessDay(cursor, cal)) {
        skipped++;
        if (skipped >= MAX_CONSECUTIVE_NON_BUSINESS_DAYS) {
            throw new RangeError(
                "No business day found within 4 years; check calendar weekendDays and holiday rules."
            );
        }
        cursor = cursor.add({ days: 1 });
    }
    return cursor;
}

/**
 * Returns the first business day strictly before `date`.
 *
 * @param date - Starting `Temporal.PlainDate`.
 * @param calendar - Optional `BusinessCalendar`.
 * @returns Previous business day before `date`.
 * @throws {TypeError} If `date` is not a `Temporal.PlainDate` or `calendar` is invalid.
 * @throws {RangeError} If no business day is found within 4 years.
 */
export function previousBusinessDay(
    date: Temporal.PlainDate,
    calendar?: BusinessCalendar
): Temporal.PlainDate {
    assertPlainDate(date, "date");
    const cal = resolveCalendar(calendar);
    let cursor = date.subtract({ days: 1 });
    let skipped = 0;
    while (!isBusinessDay(cursor, cal)) {
        skipped++;
        if (skipped >= MAX_CONSECUTIVE_NON_BUSINESS_DAYS) {
            throw new RangeError(
                "No business day found within 4 years; check calendar weekendDays and holiday rules."
            );
        }
        cursor = cursor.subtract({ days: 1 });
    }
    return cursor;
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
 */
export function addBusinessDays(
    date: Temporal.PlainDate,
    days: number,
    calendar?: BusinessCalendar
): Temporal.PlainDate {
    assertPlainDate(date, "date");
    if (typeof days !== "number") {
        throw new TypeError("Expected days to be a number.");
    }
    if (!Number.isSafeInteger(days)) {
        throw new RangeError(
            `Expected days to be a safe integer, received ${String(days)}.`
        );
    }
    const cal = resolveCalendar(calendar);
    if (days === 0) {
        return date;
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

    let skipped = 0;
    while (remaining > 0) {
        cursor = cursor.add({ days: step });
        if (isBusinessDay(cursor, cal)) {
            remaining--;
            skipped = 0;
        } else {
            skipped++;
            if (skipped >= MAX_CONSECUTIVE_NON_BUSINESS_DAYS) {
                throw new RangeError(
                    "No business day found within 4 years; check calendar weekendDays and holiday rules."
                );
            }
        }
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
 */
export function subtractBusinessDays(
    date: Temporal.PlainDate,
    days: number,
    calendar?: BusinessCalendar
): Temporal.PlainDate {
    if (typeof days !== "number") {
        throw new TypeError("Expected days to be a number.");
    }
    if (!Number.isSafeInteger(days)) {
        throw new RangeError(
            `Expected days to be a safe integer, received ${String(days)}.`
        );
    }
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
 */
export function countBusinessDays(
    start: Temporal.PlainDate,
    end: Temporal.PlainDate,
    calendar?: BusinessCalendar
): number {
    assertPlainDate(start, "start");
    assertPlainDate(end, "end");
    const cal = resolveCalendar(calendar);
    if (Temporal.PlainDate.compare(start, end) > 0) {
        throw new RangeError("Expected start to be less than or equal to end.");
    }
    if (cal.holidays.length === 0) {
        const state = calendarStates.get(cal)!;
        const businessDaysPerWeek = 7 - state.weekendSet.size;
        const totalDays = start.until(end, { largestUnit: "day" }).days + 1;
        const fullWeeks = Math.floor(totalDays / 7);
        const remainder = totalDays % 7;
        let count = fullWeeks * businessDaysPerWeek;
        let dow = start.dayOfWeek;
        for (let i = 0; i < remainder; i++) {
            if (!state.weekendSet.has(dow as DayOfWeek)) {
                count++;
            }
            dow = (dow % 7) + 1;
        }
        return count;
    }
    let count = 0;
    let cursor = start;
    while (Temporal.PlainDate.compare(cursor, end) <= 0) {
        if (isBusinessDay(cursor, cal)) {
            count++;
        }
        cursor = cursor.add({ days: 1 });
    }
    return count;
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
 */
export function eachBusinessDay(
    start: Temporal.PlainDate,
    end: Temporal.PlainDate,
    calendar?: BusinessCalendar
): Generator<Temporal.PlainDate, void, undefined> {
    assertPlainDate(start, "start");
    assertPlainDate(end, "end");
    const cal = resolveCalendar(calendar);
    if (Temporal.PlainDate.compare(start, end) > 0) {
        throw new RangeError("Expected start to be less than or equal to end.");
    }
    return (function* iterateBusinessDays(): Generator<
        Temporal.PlainDate,
        void,
        undefined
    > {
        let cursor = start;
        while (Temporal.PlainDate.compare(cursor, end) <= 0) {
            if (isBusinessDay(cursor, cal)) {
                yield cursor;
            }
            cursor = cursor.add({ days: 1 });
        }
    })();
}

function durationToNanoseconds(
    duration: Temporal.Duration | Temporal.DurationLike
): bigint {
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
        throw new RangeError(
            "Expected duration to be non-negative for addBusinessHours."
        );
    }
    return (
        BigInt(dur.hours) * 3_600_000_000_000n +
        BigInt(dur.minutes) * 60_000_000_000n +
        BigInt(dur.seconds) * 1_000_000_000n +
        BigInt(dur.milliseconds) * 1_000_000n +
        BigInt(dur.microseconds) * 1_000n +
        BigInt(dur.nanoseconds)
    );
}

function resolveWallTimeOnDay(
    day: Temporal.PlainDate,
    wallTime: Temporal.PlainTime,
    timeZone: string
): Temporal.ZonedDateTime {
    const zdt = day.toZonedDateTime({
        timeZone,
        plainTime: wallTime,
    });
    if (Temporal.PlainTime.compare(zdt.toPlainTime(), wallTime) !== 0) {
        const transition = zdt.getTimeZoneTransition("previous");
        if (transition !== null) {
            return transition;
        }
    }
    return zdt;
}

function dayWorkingWindow(
    day: Temporal.PlainDate,
    wh: WorkingHours
): { readonly startNs: bigint; readonly endNs: bigint } {
    const startZdt = resolveWallTimeOnDay(day, wh.start, wh.timeZone);
    const endZdt = resolveWallTimeOnDay(day, wh.end, wh.timeZone);
    return {
        startNs: startZdt.epochNanoseconds,
        endNs: endZdt.epochNanoseconds,
    };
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
    assertInstantOrZoned(start, "start");
    const cal = resolveCalendar(calendar);
    let remainingNs = durationToNanoseconds(duration);
    const wh = cal.workingHours;
    const startZdt =
        start instanceof Temporal.Instant
            ? start.toZonedDateTimeISO(wh.timeZone)
            : start.withTimeZone(wh.timeZone);

    if (remainingNs === 0n) {
        return startZdt;
    }

    let day = startZdt.toPlainDate();
    const initialNs = startZdt.epochNanoseconds;
    let isFirstDay = true;
    let skipped = 0;

    for (;;) {
        if (isBusinessDay(day, cal)) {
            const { startNs, endNs } = dayWorkingWindow(day, wh);
            const effectiveStart =
                isFirstDay && initialNs > startNs ? initialNs : startNs;
            if (effectiveStart < endNs) {
                skipped = 0;
                const available = endNs - effectiveStart;
                if (remainingNs <= available) {
                    return Temporal.Instant.fromEpochNanoseconds(
                        effectiveStart + remainingNs
                    ).toZonedDateTimeISO(wh.timeZone);
                }
                remainingNs -= available;
            } else if (!isFirstDay) {
                skipped++;
            }
        } else {
            skipped++;
        }
        if (skipped >= MAX_CONSECUTIVE_NON_BUSINESS_DAYS) {
            throw new RangeError(
                "No business day found within 4 years; check calendar weekendDays and holiday rules."
            );
        }
        isFirstDay = false;
        day = day.add({ days: 1 });
    }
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
    if (startNs > endNs) {
        throw new RangeError("Expected start to be less than or equal to end.");
    }
    if (startNs === endNs) {
        return Temporal.Duration.from({ hours: 0 });
    }

    const wh = cal.workingHours;
    const startDay = Temporal.Instant.fromEpochNanoseconds(startNs)
        .toZonedDateTimeISO(wh.timeZone)
        .toPlainDate();
    const endDay = Temporal.Instant.fromEpochNanoseconds(endNs)
        .toZonedDateTimeISO(wh.timeZone)
        .toPlainDate();

    let totalNs = 0n;
    let day = startDay;
    while (Temporal.PlainDate.compare(day, endDay) <= 0) {
        if (isBusinessDay(day, cal)) {
            const { startNs: winStart, endNs: winEnd } = dayWorkingWindow(
                day,
                wh
            );
            const lo = startNs > winStart ? startNs : winStart;
            const hi = endNs < winEnd ? endNs : winEnd;
            if (hi > lo) {
                totalNs += hi - lo;
            }
        }
        day = day.add({ days: 1 });
    }

    const NS_PER_HOUR = 3_600_000_000_000n;
    const NS_PER_MINUTE = 60_000_000_000n;
    const NS_PER_SECOND = 1_000_000_000n;
    const NS_PER_MS = 1_000_000n;
    const NS_PER_US = 1_000n;

    const hours = Number(totalNs / NS_PER_HOUR);
    totalNs %= NS_PER_HOUR;
    const minutes = Number(totalNs / NS_PER_MINUTE);
    totalNs %= NS_PER_MINUTE;
    const seconds = Number(totalNs / NS_PER_SECOND);
    totalNs %= NS_PER_SECOND;
    const milliseconds = Number(totalNs / NS_PER_MS);
    totalNs %= NS_PER_MS;
    const microseconds = Number(totalNs / NS_PER_US);
    const nanoseconds = Number(totalNs % NS_PER_US);

    return Temporal.Duration.from({
        hours,
        minutes,
        seconds,
        milliseconds,
        microseconds,
        nanoseconds,
    });
}
