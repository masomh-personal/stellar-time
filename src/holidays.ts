import type { HolidayRule } from "./business.js";
import {
    assertIntegerInRange,
    assertOptionsObject,
    assertString,
} from "./internal/validation.js";

// The Gregorian computus applies from 1583; four-digit years bound it.
const FIRST_EASTER_YEAR = 1583;
const LAST_EASTER_YEAR = 9999;
const MAX_EASTER_OFFSET = 366;

/**
 * Options for {@link easterSunday} and {@link easterHoliday}.
 */
export interface EasterOptions {
    /**
     * `"western"` (default) for the Gregorian computus, or `"orthodox"` for the
     * Julian one used by Eastern Orthodox churches.
     */
    readonly tradition?: "western" | "orthodox";
}

function readTradition(options: unknown): "western" | "orthodox" {
    assertOptionsObject(options);
    const { tradition = "western" } = (options ?? {}) as EasterOptions;
    assertString(tradition, "options.tradition");
    if (tradition !== "western" && tradition !== "orthodox") {
        throw new RangeError(
            `Invalid tradition "${String(tradition)}". Expected "western" or "orthodox".`
        );
    }
    return tradition;
}

// Anonymous Gregorian algorithm (Meeus, Astronomical Algorithms, chapter 8).
function westernEaster(year: number): Temporal.PlainDate {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const g = Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3);
    const h = (19 * a + b - Math.floor(b / 4) - g + 15) % 30;
    const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const n = h + l - 7 * m + 114;
    return new Temporal.PlainDate(year, Math.floor(n / 31), (n % 31) + 1);
}

// Meeus Julian algorithm, then the Julian to Gregorian day difference. Easter
// is after February, so the difference is constant within its year.
function orthodoxEaster(year: number): Temporal.PlainDate {
    const d = (19 * (year % 19) + 15) % 30;
    const e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7;
    const n = d + e + 114;
    const julian = new Temporal.PlainDate(
        year,
        Math.floor(n / 31),
        (n % 31) + 1
    );
    return julian.add({
        days: Math.floor(year / 100) - Math.floor(year / 400) - 2,
    });
}

function computeEaster(
    year: number,
    tradition: "western" | "orthodox"
): Temporal.PlainDate {
    return tradition === "western" ? westernEaster(year) : orthodoxEaster(year);
}

/**
 * The date of Easter Sunday, as an ISO 8601 (Gregorian) date. O(1).
 *
 * @param year - Integer year, 1583 through 9999.
 * @param options - Optional `tradition` (default `"western"`).
 * @returns Easter Sunday of `year`.
 * @throws {TypeError} If `year` is not a number or the options are invalid.
 * @throws {RangeError} If `year` is not an integer in 1583..9999 or `tradition` is unknown.
 * @example
 * ```ts
 * import { easterSunday } from "stellar-time/holidays";
 *
 * easterSunday(2027); // 2027-03-28
 * easterSunday(2027, { tradition: "orthodox" }); // 2027-05-02
 * ```
 */
export function easterSunday(
    year: number,
    options?: EasterOptions
): Temporal.PlainDate {
    assertIntegerInRange(year, FIRST_EASTER_YEAR, LAST_EASTER_YEAR, "year");
    return computeEaster(year, readTradition(options));
}

/**
 * A holiday rule a fixed number of days from Easter Sunday, such as Good Friday
 * (`-2`) or Easter Monday (`1`), for `createBusinessCalendar`. The rule yields
 * no date for years outside 1583..9999.
 *
 * @param offsetDays - Integer days from Easter Sunday, -366 through 366.
 * @param name - Optional holiday name.
 * @param options - Optional `tradition` (default `"western"`).
 * @returns A frozen `custom` {@link HolidayRule}.
 * @throws {TypeError} If an argument has the wrong type.
 * @throws {RangeError} If `offsetDays` is not an integer in -366..366 or `tradition` is unknown.
 * @example
 * ```ts
 * import { createBusinessCalendar, isHoliday } from "stellar-time/business";
 * import { easterHoliday } from "stellar-time/holidays";
 *
 * const calendar = createBusinessCalendar({
 *     holidays: [easterHoliday(-2, "Good Friday")],
 * });
 * isHoliday(Temporal.PlainDate.from("2027-03-26"), calendar); // true
 * ```
 */
export function easterHoliday(
    offsetDays: number,
    name?: string,
    options?: EasterOptions
): HolidayRule {
    assertIntegerInRange(
        offsetDays,
        -MAX_EASTER_OFFSET,
        MAX_EASTER_OFFSET,
        "offsetDays"
    );
    if (name !== undefined) assertString(name, "name");
    const tradition = readTradition(options);
    return Object.freeze({
        kind: "custom",
        resolve: (year: number): Temporal.PlainDate | null =>
            year < FIRST_EASTER_YEAR || year > LAST_EASTER_YEAR
                ? null
                : computeEaster(year, tradition).add({ days: offsetDays }),
        ...(name !== undefined ? { name } : {}),
    });
}

/**
 * The eleven United States federal holidays of 5 U.S.C. 6103, with fixed dates
 * observed on the nearest weekday. Current law is applied to every year, so the
 * list is accurate from 2021, when Juneteenth was added.
 *
 * @example
 * ```ts
 * import { createBusinessCalendar, holidaysInYear } from "stellar-time/business";
 * import { US_FEDERAL_HOLIDAYS } from "stellar-time/holidays";
 *
 * const calendar = createBusinessCalendar({ holidays: US_FEDERAL_HOLIDAYS });
 * holidaysInYear(2026, calendar).length; // 11
 * ```
 */
export const US_FEDERAL_HOLIDAYS: readonly HolidayRule[] =
    /* @__PURE__ */ Object.freeze([
        /* @__PURE__ */ Object.freeze({
            kind: "fixed",
            month: 1,
            day: 1,
            observance: "nearestWeekday",
            name: "New Year's Day",
        }),
        /* @__PURE__ */ Object.freeze({
            kind: "nthWeekday",
            month: 1,
            weekday: 1,
            nth: 3,
            name: "Martin Luther King Jr. Day",
        }),
        /* @__PURE__ */ Object.freeze({
            kind: "nthWeekday",
            month: 2,
            weekday: 1,
            nth: 3,
            name: "Washington's Birthday",
        }),
        /* @__PURE__ */ Object.freeze({
            kind: "nthWeekday",
            month: 5,
            weekday: 1,
            nth: -1,
            name: "Memorial Day",
        }),
        /* @__PURE__ */ Object.freeze({
            kind: "fixed",
            month: 6,
            day: 19,
            observance: "nearestWeekday",
            name: "Juneteenth",
        }),
        /* @__PURE__ */ Object.freeze({
            kind: "fixed",
            month: 7,
            day: 4,
            observance: "nearestWeekday",
            name: "Independence Day",
        }),
        /* @__PURE__ */ Object.freeze({
            kind: "nthWeekday",
            month: 9,
            weekday: 1,
            nth: 1,
            name: "Labor Day",
        }),
        /* @__PURE__ */ Object.freeze({
            kind: "nthWeekday",
            month: 10,
            weekday: 1,
            nth: 2,
            name: "Columbus Day",
        }),
        /* @__PURE__ */ Object.freeze({
            kind: "fixed",
            month: 11,
            day: 11,
            observance: "nearestWeekday",
            name: "Veterans Day",
        }),
        /* @__PURE__ */ Object.freeze({
            kind: "nthWeekday",
            month: 11,
            weekday: 4,
            nth: 4,
            name: "Thanksgiving Day",
        }),
        /* @__PURE__ */ Object.freeze({
            kind: "fixed",
            month: 12,
            day: 25,
            observance: "nearestWeekday",
            name: "Christmas Day",
        }),
    ] as const);
