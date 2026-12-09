import {
    assertBoolean,
    assertInstantOrZoned,
    assertOptionsObject,
    assertString,
    assertValidTimeZone,
    isInstant,
} from "./internal/validation.js";

/**
 * DST disambiguation strategy for cron wall-clock times.
 */
export type CronDisambiguation = "compatible" | "earlier" | "later" | "reject";

/**
 * Options for {@link parseCron}.
 */
export interface ParseCronOptions {
    /**
     * IANA time zone identifier in which the cron schedule is evaluated.
     * Defaults to `"UTC"`.
     */
    readonly timeZone?: string;
    /**
     * DST disambiguation policy when a wall-clock match falls in a spring-forward
     * gap or fall-back fold. Defaults to `"compatible"`.
     */
    readonly disambiguation?: CronDisambiguation;
}

/**
 * Options for {@link nextCronRun} and {@link previousCronRun}.
 */
export interface CronBoundaryOptions {
    /**
     * When `true`, an execution occurring at the exact boundary instant is eligible.
     * Defaults to `false` (strictly after / strictly before).
     */
    readonly inclusive?: boolean;
}

/**
 * Immutable parsed cron schedule with IANA time zone and DST disambiguation policy.
 */
export interface CronExpression {
    /** Original trimmed cron expression string. */
    readonly expression: string;
    /** IANA time zone identifier used for evaluation. */
    readonly timeZone: string;
    /** DST disambiguation policy. */
    readonly disambiguation: CronDisambiguation;
    /** `true` if parsed from a 6-field expression (with leading seconds). */
    readonly hasSeconds: boolean;
    /** Sorted matching seconds (`0..59`). `[0]` for 5-field expressions. */
    readonly seconds: readonly number[];
    /** Sorted matching minutes (`0..59`). */
    readonly minutes: readonly number[];
    /** Sorted matching hours (`0..23`). */
    readonly hours: readonly number[];
    /** Sorted matching days of month (`1..31`). */
    readonly daysOfMonth: readonly number[];
    /** Sorted matching months (`1..12`). */
    readonly months: readonly number[];
    /** Sorted matching days of week (`0` = Sunday through `6` = Saturday). */
    readonly daysOfWeek: readonly number[];
}

interface CronInternal {
    readonly secondSet: ReadonlySet<number>;
    readonly minuteSet: ReadonlySet<number>;
    readonly hourSet: ReadonlySet<number>;
    readonly domSet: ReadonlySet<number>;
    readonly monthSet: ReadonlySet<number>;
    readonly dowSet: ReadonlySet<number>;
    readonly domWildcard: boolean;
    readonly dowWildcard: boolean;
}

const cronInternals = new WeakMap<CronExpression, CronInternal>();

const VALID_DISAMBIGUATIONS = new Set<string>([
    "compatible",
    "earlier",
    "later",
    "reject",
]);

const PRESETS: Record<string, string> = {
    "@yearly": "0 0 1 1 *",
    "@annually": "0 0 1 1 *",
    "@monthly": "0 0 1 * *",
    "@weekly": "0 0 * * 0",
    "@daily": "0 0 * * *",
    "@midnight": "0 0 * * *",
    "@hourly": "0 * * * *",
};

const MONTH_NAMES: Record<string, number> = {
    JAN: 1,
    FEB: 2,
    MAR: 3,
    APR: 4,
    MAY: 5,
    JUN: 6,
    JUL: 7,
    AUG: 8,
    SEP: 9,
    OCT: 10,
    NOV: 11,
    DEC: 12,
};

const DOW_NAMES: Record<string, number> = {
    SUN: 0,
    MON: 1,
    TUE: 2,
    WED: 3,
    THU: 4,
    FRI: 5,
    SAT: 6,
};

const MAX_DAYS_IN_MONTH = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MAX_SEARCH_YEARS = 400;
const ONE_DAY_NS = 86_400_000_000_000n;

function assertCronExpression(
    cron: unknown,
    name = "cron"
): asserts cron is CronExpression {
    if (
        typeof cron !== "object" ||
        cron === null ||
        !cronInternals.has(cron as CronExpression)
    ) {
        throw new TypeError(
            `Expected ${name} to be a CronExpression created by parseCron.`
        );
    }
}

function parseFieldAtom(
    raw: string,
    min: number,
    max: number,
    names: Record<string, number> | null,
    fieldName: string
): number {
    const upper = raw.toUpperCase();
    if (names !== null && Object.hasOwn(names, upper)) {
        return names[upper]!;
    }
    if (!/^\d+$/.test(raw)) {
        throw new RangeError(
            `Invalid value "${raw}" in cron ${fieldName} field.`
        );
    }
    const num = Number(raw);
    if (!Number.isInteger(num) || num < min || num > max) {
        throw new RangeError(
            `Value ${String(num)} out of range [${String(min)}..${String(max)}] in cron ${fieldName} field.`
        );
    }
    return num;
}

function parseCronField(
    field: string,
    min: number,
    max: number,
    names: Record<string, number> | null,
    fieldName: string,
    normalize?: (value: number) => number
): {
    values: readonly number[];
    set: ReadonlySet<number>;
    isWildcard: boolean;
} {
    const isWildcard = field === "*";
    const parts = field.split(",");
    const set = new Set<number>();

    for (const part of parts) {
        if (part.length === 0) {
            throw new RangeError(
                `Empty list entry in cron ${fieldName} field "${field}".`
            );
        }

        const slashParts = part.split("/");
        if (slashParts.length > 2) {
            throw new RangeError(
                `Invalid step syntax "${part}" in cron ${fieldName} field.`
            );
        }

        const base = slashParts[0]!;
        let step = 1;
        if (slashParts.length === 2) {
            const rawStep = slashParts[1]!;
            if (!/^\d+$/.test(rawStep)) {
                throw new RangeError(
                    `Invalid step "${rawStep}" in cron ${fieldName} field.`
                );
            }
            step = Number(rawStep);
            if (!Number.isInteger(step) || step < 1) {
                throw new RangeError(
                    `Expected cron ${fieldName} step to be a positive integer, received ${rawStep}.`
                );
            }
        }

        let rangeStart: number;
        let rangeEnd: number;

        if (base === "*") {
            rangeStart = min;
            rangeEnd = normalize !== undefined ? max - 1 : max;
        } else if (base.includes("-")) {
            const dashParts = base.split("-");
            if (dashParts.length !== 2) {
                throw new RangeError(
                    `Invalid range "${base}" in cron ${fieldName} field.`
                );
            }
            rangeStart = parseFieldAtom(
                dashParts[0]!,
                min,
                max,
                names,
                fieldName
            );
            rangeEnd = parseFieldAtom(
                dashParts[1]!,
                min,
                max,
                names,
                fieldName
            );
            if (rangeStart > rangeEnd) {
                throw new RangeError(
                    `Invalid range "${base}" in cron ${fieldName} field: start exceeds end.`
                );
            }
        } else {
            rangeStart = parseFieldAtom(base, min, max, names, fieldName);
            rangeEnd =
                slashParts.length === 2
                    ? normalize !== undefined
                        ? max - 1
                        : max
                    : rangeStart;
            if (rangeStart > rangeEnd) {
                rangeEnd = max;
            }
        }

        for (let v = rangeStart; v <= rangeEnd; v += step) {
            set.add(normalize !== undefined ? normalize(v) : v);
        }
    }

    const values = Array.from(set).sort((a, b) => a - b);
    return { values: Object.freeze(values), set, isWildcard };
}

function isIsoLeapYear(year: number): boolean {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInIsoMonth(year: number, month: number): number {
    if (month === 2) {
        return isIsoLeapYear(year) ? 29 : 28;
    }
    return MAX_DAYS_IN_MONTH[month]!;
}

function dayOfWeekCron(year: number, month: number, day: number): number {
    const dow = Temporal.PlainDate.from({ year, month, day }).dayOfWeek;
    return dow === 7 ? 0 : dow;
}

function dayMatches(
    year: number,
    month: number,
    day: number,
    internal: CronInternal
): boolean {
    const domHit = internal.domSet.has(day);
    const dowHit = internal.dowSet.has(dayOfWeekCron(year, month, day));
    if (!internal.domWildcard && !internal.dowWildcard) {
        return domHit || dowHit;
    }
    return domHit && dowHit;
}

function findFirstGte(values: readonly number[], target: number): number {
    for (let i = 0; i < values.length; i++) {
        if (values[i]! >= target) {
            return values[i]!;
        }
    }
    return -1;
}

function findLastLte(values: readonly number[], target: number): number {
    for (let i = values.length - 1; i >= 0; i--) {
        if (values[i]! <= target) {
            return values[i]!;
        }
    }
    return -1;
}

function toZonedInCronZone(
    value: Temporal.Instant | Temporal.ZonedDateTime,
    timeZone: string
): Temporal.ZonedDateTime {
    if (isInstant(value)) {
        return value.toZonedDateTimeISO(timeZone);
    }
    return value.withTimeZone(timeZone).withCalendar("iso8601");
}

function resolveBoundaryInclusive(options?: CronBoundaryOptions): boolean {
    assertOptionsObject(options);
    const inclusive = options?.inclusive ?? false;
    assertBoolean(inclusive, "options.inclusive");
    return inclusive;
}

/**
 * Parses a standard 5-field (`min hour dom month dow`) or 6-field
 * (`sec min hour dom month dow`) cron expression (including `@yearly`,
 * `@annually`, `@monthly`, `@weekly`, `@daily`, `@midnight`, `@hourly`) into
 * an immutable, DST-safe {@link CronExpression}.
 *
 * When both `dayOfMonth` and `dayOfWeek` are restricted (neither is `*`),
 * standard Vixie cron OR semantics apply: a calendar date matches if either
 * field matches.
 *
 * @param expression - Cron expression string or preset.
 * @param options - Optional `timeZone` (default `"UTC"`) and DST `disambiguation` (default `"compatible"`).
 * @returns A frozen {@link CronExpression}.
 * @throws {TypeError} If `expression` is not a string or `options` fields have invalid types.
 * @throws {RangeError} If `expression` is malformed, has out-of-range values, specifies an impossible month/day combination (e.g., Feb 31), or `timeZone`/`disambiguation` is invalid.
 * @example
 * ```ts
 * import { parseCron } from "stellar-time/cron";
 *
 * const schedule = parseCron("0 9 * * MON-FRI", {
 *     timeZone: "America/New_York",
 * });
 * ```
 */
export function parseCron(
    expression: string,
    options?: ParseCronOptions
): CronExpression {
    assertString(expression, "expression");
    assertOptionsObject(options);

    const timeZone = options?.timeZone ?? "UTC";
    assertValidTimeZone(timeZone, "options.timeZone");

    const disambiguation = options?.disambiguation ?? "compatible";
    assertString(disambiguation, "options.disambiguation");
    if (!VALID_DISAMBIGUATIONS.has(disambiguation)) {
        throw new RangeError(
            `Invalid disambiguation "${disambiguation}". Expected "compatible", "earlier", "later", or "reject".`
        );
    }

    const trimmed = expression.trim();
    if (trimmed.length === 0) {
        throw new RangeError("Cron expression cannot be empty.");
    }

    let expanded = trimmed;
    if (trimmed.startsWith("@")) {
        const preset = PRESETS[trimmed.toLowerCase()];
        if (preset === undefined) {
            throw new RangeError(`Unknown cron preset "${trimmed}".`);
        }
        expanded = preset;
    }

    const fields = expanded.split(/\s+/);
    if (fields.length !== 5 && fields.length !== 6) {
        throw new RangeError(
            `Expected 5 or 6 cron fields, received ${String(fields.length)} in "${trimmed}".`
        );
    }

    const hasSeconds = fields.length === 6;
    const offset = hasSeconds ? 1 : 0;

    const secParsed = hasSeconds
        ? parseCronField(fields[0]!, 0, 59, null, "second")
        : {
              values: Object.freeze([0]),
              set: new Set([0]),
              isWildcard: false,
          };
    const minParsed = parseCronField(fields[offset]!, 0, 59, null, "minute");
    const hourParsed = parseCronField(fields[offset + 1]!, 0, 23, null, "hour");
    const domParsed = parseCronField(
        fields[offset + 2]!,
        1,
        31,
        null,
        "dayOfMonth"
    );
    const monthParsed = parseCronField(
        fields[offset + 3]!,
        1,
        12,
        MONTH_NAMES,
        "month"
    );
    const dowParsed = parseCronField(
        fields[offset + 4]!,
        0,
        7,
        DOW_NAMES,
        "dayOfWeek",
        (v) => (v === 7 ? 0 : v)
    );

    // Reject statically impossible month + dayOfMonth combinations when dayOfWeek is wildcard.
    if (dowParsed.isWildcard && !domParsed.isWildcard) {
        let possible = false;
        for (const m of monthParsed.values) {
            const maxDay = MAX_DAYS_IN_MONTH[m]!;
            for (const d of domParsed.values) {
                if (d <= maxDay) {
                    possible = true;
                    break;
                }
            }
            if (possible) {
                break;
            }
        }
        if (!possible) {
            throw new RangeError(
                `Cron expression "${trimmed}" specifies an impossible month/day combination.`
            );
        }
    }

    const cron: CronExpression = Object.freeze({
        expression: trimmed,
        timeZone,
        disambiguation: disambiguation as CronDisambiguation,
        hasSeconds,
        seconds: secParsed.values,
        minutes: minParsed.values,
        hours: hourParsed.values,
        daysOfMonth: domParsed.values,
        months: monthParsed.values,
        daysOfWeek: dowParsed.values,
    });

    cronInternals.set(cron, {
        secondSet: secParsed.set,
        minuteSet: minParsed.set,
        hourSet: hourParsed.set,
        domSet: domParsed.set,
        monthSet: monthParsed.set,
        dowSet: dowParsed.set,
        domWildcard: domParsed.isWildcard,
        dowWildcard: dowParsed.isWildcard,
    });

    return cron;
}

/**
 * Returns `true` if `value` falls on a wall-clock timestamp matching `cron` in
 * `cron.timeZone` (with zero sub-second components).
 *
 * @param cron - A {@link CronExpression} created by {@link parseCron}.
 * @param value - A `Temporal.Instant` or `Temporal.ZonedDateTime`.
 * @returns `true` if `value` matches `cron`.
 * @throws {TypeError} If `cron` or `value` has an invalid type.
 * @example
 * ```ts
 * import { matchesCron, parseCron } from "stellar-time/cron";
 *
 * const cron = parseCron("0 9 * * MON-FRI", { timeZone: "America/New_York" });
 * matchesCron(
 *     cron,
 *     Temporal.ZonedDateTime.from("2026-06-15T09:00:00[America/New_York]")
 * ); // true
 * ```
 */
export function matchesCron(
    cron: CronExpression,
    value: Temporal.Instant | Temporal.ZonedDateTime
): boolean {
    assertCronExpression(cron);
    assertInstantOrZoned(value, "value");
    const internal = cronInternals.get(cron)!;
    const zdt = toZonedInCronZone(value, cron.timeZone);
    if (
        zdt.millisecond !== 0 ||
        zdt.microsecond !== 0 ||
        zdt.nanosecond !== 0
    ) {
        return false;
    }
    if (
        !internal.secondSet.has(zdt.second) ||
        !internal.minuteSet.has(zdt.minute) ||
        !internal.hourSet.has(zdt.hour) ||
        !internal.monthSet.has(zdt.month)
    ) {
        return false;
    }
    return dayMatches(zdt.year, zdt.month, zdt.day, internal);
}

/**
 * Returns the next execution of `cron` after `after` (or at `after` when
 * `options.inclusive` is `true`), or `null` if no run occurs within 400 years.
 *
 * Uses field-level jumping (month → day → hour → minute → second) for fast
 * traversal across sparse schedules such as Feb 29.
 *
 * @param cron - A {@link CronExpression} created by {@link parseCron}.
 * @param after - Lower boundary `Temporal.Instant` or `Temporal.ZonedDateTime`.
 * @param options - Optional `{ inclusive?: boolean }` (default `false`).
 * @returns The next matching `Temporal.ZonedDateTime` in `cron.timeZone`, or `null`.
 * @throws {TypeError} If `cron`, `after`, or `options` has an invalid type.
 * @throws {RangeError} If `cron.disambiguation === "reject"` encounters an ambiguous or skipped DST wall-clock time.
 * @example
 * ```ts
 * import { nextCronRun, parseCron } from "stellar-time/cron";
 *
 * const cron = parseCron("30 9 * * MON-FRI", { timeZone: "America/New_York" });
 * nextCronRun(
 *     cron,
 *     Temporal.ZonedDateTime.from("2026-06-12T10:00:00[America/New_York]")
 * ); // 2026-06-15T09:30:00-04:00[America/New_York]
 * ```
 */
export function nextCronRun(
    cron: CronExpression,
    after: Temporal.Instant | Temporal.ZonedDateTime,
    options?: CronBoundaryOptions
): Temporal.ZonedDateTime | null {
    assertCronExpression(cron);
    assertInstantOrZoned(after, "after");
    const inclusive = resolveBoundaryInclusive(options);
    const internal = cronInternals.get(cron)!;

    const targetNs = after.epochNanoseconds;
    const afterZdt = toZonedInCronZone(after, cron.timeZone);

    // If a DST transition occurred within the last 24h, rewind the wall-clock
    // cursor by 3 hours so a skipped wall time shifted forward past `after`
    // (e.g., 02:30 -> 03:30 when `after` is 03:15) is never missed.
    const prevTransition = afterZdt.getTimeZoneTransition("previous");
    const cursorZdt =
        prevTransition !== null &&
        targetNs - prevTransition.epochNanoseconds <= ONE_DAY_NS
            ? afterZdt.subtract({ hours: 3 })
            : afterZdt;

    const firstMonth = cron.months[0]!;
    const firstHour = cron.hours[0]!;
    const firstMinute = cron.minutes[0]!;
    const firstSecond = cron.seconds[0]!;

    let year = cursorZdt.year;
    let month = cursorZdt.month;
    let day = cursorZdt.day;
    let hour = cursorZdt.hour;
    let minute = cursorZdt.minute;
    let second = cursorZdt.second;

    const maxYear = year + MAX_SEARCH_YEARS;

    while (year <= maxYear) {
        const nextMonth = findFirstGte(cron.months, month);
        if (nextMonth === -1) {
            year++;
            month = firstMonth;
            day = 1;
            hour = firstHour;
            minute = firstMinute;
            second = firstSecond;
            continue;
        }
        if (nextMonth > month) {
            month = nextMonth;
            day = 1;
            hour = firstHour;
            minute = firstMinute;
            second = firstSecond;
        }

        const dim = daysInIsoMonth(year, month);
        const startDay = day;
        while (day <= dim && !dayMatches(year, month, day, internal)) {
            day++;
        }
        if (day > dim) {
            month++;
            if (month > 12) {
                year++;
                month = firstMonth;
            }
            day = 1;
            hour = firstHour;
            minute = firstMinute;
            second = firstSecond;
            continue;
        }
        if (day > startDay) {
            hour = firstHour;
            minute = firstMinute;
            second = firstSecond;
        }

        const nextHour = findFirstGte(cron.hours, hour);
        if (nextHour === -1) {
            day++;
            hour = firstHour;
            minute = firstMinute;
            second = firstSecond;
            continue;
        }
        if (nextHour > hour) {
            hour = nextHour;
            minute = firstMinute;
            second = firstSecond;
        }

        const nextMinute = findFirstGte(cron.minutes, minute);
        if (nextMinute === -1) {
            hour++;
            minute = firstMinute;
            second = firstSecond;
            continue;
        }
        if (nextMinute > minute) {
            minute = nextMinute;
            second = firstSecond;
        }

        const nextSecond = findFirstGte(cron.seconds, second);
        if (nextSecond === -1) {
            minute++;
            second = firstSecond;
            continue;
        }
        second = nextSecond;

        const candidate = Temporal.PlainDateTime.from({
            year,
            month,
            day,
            hour,
            minute,
            second,
        }).toZonedDateTime(cron.timeZone, {
            disambiguation: cron.disambiguation,
        });

        const candNs = candidate.epochNanoseconds;
        if (inclusive ? candNs >= targetNs : candNs > targetNs) {
            return candidate;
        }

        second++;
        if (second > 59) {
            second = firstSecond;
            minute++;
        }
    }

    return null;
}

/**
 * Returns the previous execution of `cron` before `before` (or at `before` when
 * `options.inclusive` is `true`), or `null` if no run occurs within 400 years.
 *
 * Uses reverse field-level jumping (month → day → hour → minute → second).
 *
 * @param cron - A {@link CronExpression} created by {@link parseCron}.
 * @param before - Upper boundary `Temporal.Instant` or `Temporal.ZonedDateTime`.
 * @param options - Optional `{ inclusive?: boolean }` (default `false`).
 * @returns The previous matching `Temporal.ZonedDateTime` in `cron.timeZone`, or `null`.
 * @throws {TypeError} If `cron`, `before`, or `options` has an invalid type.
 * @throws {RangeError} If `cron.disambiguation === "reject"` encounters an ambiguous or skipped DST wall-clock time.
 * @example
 * ```ts
 * import { parseCron, previousCronRun } from "stellar-time/cron";
 *
 * const cron = parseCron("30 9 * * MON-FRI", { timeZone: "America/New_York" });
 * previousCronRun(
 *     cron,
 *     Temporal.ZonedDateTime.from("2026-06-15T09:00:00[America/New_York]")
 * ); // 2026-06-12T09:30:00-04:00[America/New_York]
 * ```
 */
export function previousCronRun(
    cron: CronExpression,
    before: Temporal.Instant | Temporal.ZonedDateTime,
    options?: CronBoundaryOptions
): Temporal.ZonedDateTime | null {
    assertCronExpression(cron);
    assertInstantOrZoned(before, "before");
    const inclusive = resolveBoundaryInclusive(options);
    const internal = cronInternals.get(cron)!;

    const targetNs = before.epochNanoseconds;
    const beforeZdt = toZonedInCronZone(before, cron.timeZone);

    // If a DST transition occurs within the next 24h, look ahead 3 hours on
    // wall clock so an "earlier"-disambiguated run shifted backward before
    // `before` is never missed.
    const nextTransition = beforeZdt.getTimeZoneTransition("next");
    const cursorZdt =
        nextTransition !== null &&
        nextTransition.epochNanoseconds - targetNs <= ONE_DAY_NS
            ? beforeZdt.add({ hours: 3 })
            : beforeZdt;

    const lastMonth = cron.months[cron.months.length - 1]!;
    const lastHour = cron.hours[cron.hours.length - 1]!;
    const lastMinute = cron.minutes[cron.minutes.length - 1]!;
    const lastSecond = cron.seconds[cron.seconds.length - 1]!;

    let year = cursorZdt.year;
    let month = cursorZdt.month;
    let day = cursorZdt.day;
    let hour = cursorZdt.hour;
    let minute = cursorZdt.minute;
    let second = cursorZdt.second;

    const minYear = year - MAX_SEARCH_YEARS;

    while (year >= minYear) {
        const prevMonth = findLastLte(cron.months, month);
        if (prevMonth === -1) {
            year--;
            month = lastMonth;
            day = daysInIsoMonth(year, month);
            hour = lastHour;
            minute = lastMinute;
            second = lastSecond;
            continue;
        }
        if (prevMonth < month) {
            month = prevMonth;
            day = daysInIsoMonth(year, month);
            hour = lastHour;
            minute = lastMinute;
            second = lastSecond;
        }

        const startDay = day;
        while (day >= 1 && !dayMatches(year, month, day, internal)) {
            day--;
        }
        if (day < 1) {
            month--;
            if (month < 1) {
                year--;
                month = lastMonth;
            }
            day = daysInIsoMonth(year, month);
            hour = lastHour;
            minute = lastMinute;
            second = lastSecond;
            continue;
        }
        if (day < startDay) {
            hour = lastHour;
            minute = lastMinute;
            second = lastSecond;
        }

        const prevHour = findLastLte(cron.hours, hour);
        if (prevHour === -1) {
            day--;
            hour = lastHour;
            minute = lastMinute;
            second = lastSecond;
            continue;
        }
        if (prevHour < hour) {
            hour = prevHour;
            minute = lastMinute;
            second = lastSecond;
        }

        const prevMinute = findLastLte(cron.minutes, minute);
        if (prevMinute === -1) {
            hour--;
            minute = lastMinute;
            second = lastSecond;
            continue;
        }
        if (prevMinute < minute) {
            minute = prevMinute;
            second = lastSecond;
        }

        const prevSecond = findLastLte(cron.seconds, second);
        if (prevSecond === -1) {
            minute--;
            second = lastSecond;
            continue;
        }
        second = prevSecond;

        const candidate = Temporal.PlainDateTime.from({
            year,
            month,
            day,
            hour,
            minute,
            second,
        }).toZonedDateTime(cron.timeZone, {
            disambiguation: cron.disambiguation,
        });

        const candNs = candidate.epochNanoseconds;
        if (inclusive ? candNs <= targetNs : candNs < targetNs) {
            return candidate;
        }

        second--;
        if (second < 0) {
            second = lastSecond;
            minute--;
        }
    }

    return null;
}

/**
 * Lazily yields every execution of `cron` within `[start, end]` inclusive in
 * ascending chronological order.
 *
 * @param cron - A {@link CronExpression} created by {@link parseCron}.
 * @param start - Inclusive lower bound (`Temporal.Instant` or `Temporal.ZonedDateTime`).
 * @param end - Inclusive upper bound (`Temporal.Instant` or `Temporal.ZonedDateTime`).
 * @returns A generator yielding each matching `Temporal.ZonedDateTime` in `cron.timeZone`.
 * @throws {TypeError} If `cron`, `start`, or `end` has an invalid type.
 * @throws {RangeError} If `start` is after `end`.
 * @example
 * ```ts
 * import { cronRunsBetween, parseCron } from "stellar-time/cron";
 *
 * const cron = parseCron("0 9 * * *", { timeZone: "UTC" });
 * const runs = Array.from(
 *     cronRunsBetween(
 *         cron,
 *         Temporal.Instant.from("2026-06-01T00:00:00Z"),
 *         Temporal.Instant.from("2026-06-03T23:59:59Z")
 *     )
 * ); // 3 runs: Jun 1, Jun 2, Jun 3 at 09:00 UTC
 * ```
 */
export function cronRunsBetween(
    cron: CronExpression,
    start: Temporal.Instant | Temporal.ZonedDateTime,
    end: Temporal.Instant | Temporal.ZonedDateTime
): Generator<Temporal.ZonedDateTime, void, undefined> {
    assertCronExpression(cron);
    assertInstantOrZoned(start, "start");
    assertInstantOrZoned(end, "end");
    if (start.epochNanoseconds > end.epochNanoseconds) {
        throw new RangeError("Expected start to be on or before end.");
    }

    const endNs = end.epochNanoseconds;
    return (function* iterateCronRuns(): Generator<
        Temporal.ZonedDateTime,
        void,
        undefined
    > {
        let next = nextCronRun(cron, start, { inclusive: true });
        while (next !== null && next.epochNanoseconds <= endNs) {
            yield next;
            next = nextCronRun(cron, next, { inclusive: false });
        }
    })();
}
