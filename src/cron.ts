import {
    assertCronExpression,
    cronInternals,
    type CronInternal,
} from "./internal/cron-state.js";
import {
    MAX_DAY,
    MAX_DAYS_IN_MONTH,
    NS_PER_SECOND,
} from "./internal/limits.js";
import {
    assertBoolean,
    assertDisambiguation,
    assertInstantOrZoned,
    assertOnOrBefore,
    assertOptionsObject,
    assertString,
    assertValidTimeZone,
    isInstant,
} from "./internal/validation.js";

/**
 * Temporal projection policy for cron wall-clock times. `"compatible"` picks
 * the earlier fold and shifts gaps forward. `"reject"` raises at either
 * occurrence of a fold or the forward projection of a skipped label.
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
    /**
     * What happens when the clock repeats a wall time. `"once"` (default) runs
     * each scheduled time once. `"intervals"` runs an expression whose seconds,
     * minute or hour field starts with `*` in both passes, as Vixie cron does;
     * fixed times still run once. Cannot be combined with
     * `disambiguation: "reject"`.
     */
    readonly repeatedTimes?: "once" | "intervals";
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
    /** Present when the day-of-month field includes `L`. */
    readonly lastDayOfMonth?: true;
    /** Present when the day-of-week field includes `#` or `L` items. */
    readonly nthDaysOfWeek?: readonly CronNthWeekday[];
    /** Present when parsed with `repeatedTimes: "intervals"`. */
    readonly repeatedTimes?: "intervals";
}

/** A weekday qualified by its position in the month; `-1` is the last one. */
export interface CronNthWeekday {
    /** `0` = Sunday through `6` = Saturday. */
    readonly weekday: number;
    readonly nth: 1 | 2 | 3 | 4 | 5 | -1;
}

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

const SECONDS_PER_DAY = 86_400;
const SEARCH_SECONDS = 146_097 * SECONDS_PER_DAY; // One Gregorian 400-year cycle.
const MAX_SECOND = Number(MAX_DAY) * SECONDS_PER_DAY;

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

interface ParsedField {
    readonly values: readonly number[];
    readonly set: ReadonlySet<number>;
    readonly isWildcard: boolean;
}

// `L` in the day-of-month list. The other items keep the ordinary grammar.
function parseDayOfMonth(field: string): ParsedField & { last: boolean } {
    const items = field.split(",");
    const rest = items.filter((item) => item.toUpperCase() !== "L");
    const last = rest.length !== items.length;
    const parsed: ParsedField =
        rest.length === 0
            ? { values: Object.freeze([]), set: new Set(), isWildcard: false }
            : parseCronField(rest.join(","), 1, 31, null, "dayOfMonth");
    return { ...parsed, isWildcard: field.startsWith("*"), last };
}

// `MON#1` and `5L` in the day-of-week list.
function parseDayOfWeek(
    field: string
): ParsedField & { nth: readonly CronNthWeekday[] } {
    const nth = new Map<string, CronNthWeekday>();
    const rest = field.split(",").filter((item) => {
        const match = /^([0-7]|[A-Za-z]{3})(?:#([1-5])|[Ll])$/.exec(item);
        if (!match) return true;
        const weekday =
            parseFieldAtom(match[1]!, 0, 7, DOW_NAMES, "dayOfWeek") % 7;
        const position = (
            match[2] === undefined ? -1 : Number(match[2])
        ) as CronNthWeekday["nth"];
        nth.set(
            `${weekday}#${position}`,
            Object.freeze({ weekday, nth: position })
        );
        return false;
    });
    const parsed: ParsedField =
        rest.length === 0
            ? { values: Object.freeze([]), set: new Set(), isWildcard: false }
            : parseCronField(
                  rest.join(","),
                  0,
                  7,
                  DOW_NAMES,
                  "dayOfWeek",
                  (v) => (v === 7 ? 0 : v)
              );
    return {
        ...parsed,
        isWildcard: field.startsWith("*"),
        nth: [...nth.values()].sort(
            (a, b) => a.weekday - b.weekday || a.nth - b.nth
        ),
    };
}

function parseCronField(
    field: string,
    min: number,
    max: number,
    names: Record<string, number> | null,
    fieldName: string,
    normalize?: (value: number) => number
): ParsedField {
    const isWildcard = field.startsWith("*");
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
            if (!Number.isSafeInteger(step) || step < 1) {
                throw new RangeError(
                    `Expected cron ${fieldName} step to be a positive safe integer, received ${rawStep}.`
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
            const stepEnd = normalize !== undefined ? max - 1 : max;
            rangeEnd = slashParts.length === 2 ? stepEnd : rangeStart;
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

function dayMatches(
    day: number,
    weekday: number,
    daysInMonth: number,
    internal: CronInternal
): boolean {
    const domHit =
        internal.domSet.has(day) || (internal.lastDom && day === daysInMonth);
    const dowHit =
        internal.dowSet.has(weekday % 7) ||
        internal.nthDow.some(
            (rule) =>
                rule.weekday === weekday % 7 &&
                (rule.nth === -1
                    ? day + 7 > daysInMonth
                    : Math.ceil(day / 7) === rule.nth)
        );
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
    const { inclusive = false } = options ?? {};
    assertBoolean(inclusive, "options.inclusive");
    return inclusive;
}

/**
 * Parses a standard 5-field (`min hour dom month dow`) or 6-field
 * (`sec min hour dom month dow`) cron expression (including `@yearly`,
 * `@annually`, `@monthly`, `@weekly`, `@daily`, `@midnight`, `@hourly`) into
 * an immutable, DST-safe {@link CronExpression}.
 *
 * The day-of-month field also accepts `L` (last day of the month). The
 * day-of-week field accepts `5L` or `FRIL` (last Friday) and `MON#1` (first
 * Monday, `#1`–`#5`). `?` means `*` in either day field. `W` is not supported.
 *
 * Vixie day matching requires both fields when either starts with `*`
 * (including stepped wildcards), otherwise either field suffices. Steps must be positive
 * safe integers. Parsing takes linear time in the expression length.
 *
 * @param expression - Cron expression string or preset.
 * @param options - Optional `timeZone` (default `"UTC"`), DST `disambiguation` (default `"compatible"`) and `repeatedTimes` (default `"once"`).
 * @returns A frozen {@link CronExpression}.
 * @throws {TypeError} If `expression` is not a string or `options` fields have invalid types.
 * @throws {RangeError} If `expression` is malformed, has out-of-range values, specifies an impossible month/day combination (e.g., Feb 31), `timeZone`/`disambiguation`/`repeatedTimes` is invalid, or `"intervals"` is combined with `"reject"`.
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

    const {
        timeZone = "UTC",
        disambiguation = "compatible",
        repeatedTimes = "once",
    } = options ?? {};
    assertValidTimeZone(timeZone, "options.timeZone");

    assertDisambiguation(disambiguation);
    assertString(repeatedTimes, "options.repeatedTimes");
    if (repeatedTimes !== "once" && repeatedTimes !== "intervals") {
        throw new RangeError(
            `Invalid repeatedTimes "${String(repeatedTimes)}". Expected "once" or "intervals".`
        );
    }
    if (repeatedTimes === "intervals" && disambiguation === "reject") {
        throw new RangeError(
            'Cannot combine repeatedTimes "intervals" with disambiguation "reject".'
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
    // `?` is accepted only as a whole day field, meaning `*`.
    const dayField = (index: number): string =>
        fields[offset + index] === "?" ? "*" : fields[offset + index]!;
    const domParsed = parseDayOfMonth(dayField(2));
    const monthParsed = parseCronField(
        fields[offset + 3]!,
        1,
        12,
        MONTH_NAMES,
        "month"
    );
    const dowParsed = parseDayOfWeek(dayField(4));

    // With AND semantics the selected month must contain a selected day.
    if (dowParsed.isWildcard || domParsed.isWildcard) {
        let possible = domParsed.last;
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
        disambiguation,
        hasSeconds,
        seconds: secParsed.values,
        minutes: minParsed.values,
        hours: hourParsed.values,
        daysOfMonth: domParsed.values,
        months: monthParsed.values,
        daysOfWeek: dowParsed.values,
        ...(domParsed.last ? { lastDayOfMonth: true as const } : {}),
        ...(dowParsed.nth.length > 0
            ? { nthDaysOfWeek: Object.freeze(dowParsed.nth) }
            : {}),
        ...(repeatedTimes === "intervals" ? { repeatedTimes } : {}),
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
        lastDom: domParsed.last,
        nthDow: dowParsed.nth,
        repeats:
            repeatedTimes === "intervals" &&
            fields.slice(0, offset + 2).some((field) => field.startsWith("*")),
    });

    return cron;
}

/**
 * Returns `true` if `value` falls on a wall-clock timestamp matching `cron` in
 * `cron.timeZone` (with zero sub-second components). This field predicate
 * matches both passes through a fold and does not project skipped labels.
 * For execution membership, query `cronRunsBetween(cron, value, value)`.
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
    return dayMatches(zdt.day, zdt.dayOfWeek, zdt.daysInMonth, internal);
}

type Direction = 1 | -1;

function zonedSecond(second: number, zone: string): Temporal.ZonedDateTime {
    return new Temporal.ZonedDateTime(BigInt(second) * NS_PER_SECOND, zone);
}

// Seek a clock label without enumerating earlier seconds or minutes.
function clockMatch(
    cron: CronExpression,
    from: number,
    direction: Direction
): number | null {
    const find = direction === 1 ? findFirstGte : findLastLte;
    const reset = direction === 1 ? 0 : 59;
    let hour = Math.floor(from / 3600);
    let minute = Math.floor(from / 60) % 60;
    let second = from % 60;
    while (true) {
        const h = find(cron.hours, hour);
        if (h === -1) return null;
        if (h !== hour) minute = second = reset;
        const m = find(cron.minutes, minute);
        if (m === -1) {
            hour = h + direction;
            minute = second = reset;
            continue;
        }
        const s = find(cron.seconds, m === minute ? second : reset);
        if (s !== -1) return h * 3600 + m * 60 + s;
        hour = h;
        minute = m + direction;
        second = reset;
    }
}

// On a fixed-offset segment each civil day occupies exactly 86400 seconds.
// A gap projection uses the adjacent offset on the same instant interval.
function segmentMatch(
    cron: CronExpression,
    low: number,
    high: number,
    direction: Direction,
    shift = 0
): number | null {
    if (low > high) return null;
    const start = direction === 1 ? low : high;
    const zoned = zonedSecond(start, cron.timeZone);
    const wall =
        shift === 0 ? zoned : zoned.toPlainDateTime().add({ seconds: shift });
    const internal = cronInternals.get(cron)!;
    let { year, month, day, dayOfWeek } = wall;
    let from = wall.hour * 3600 + wall.minute * 60 + wall.second;
    let midnight = start - from;
    while (midnight <= high && midnight + SECONDS_PER_DAY > low) {
        const selected = internal.monthSet.has(month);
        const length = daysInIsoMonth(year, month);
        if (selected && dayMatches(day, dayOfWeek, length, internal)) {
            const clock = clockMatch(cron, from, direction);
            if (clock !== null) {
                const result = midnight + clock;
                return result >= low && result <= high ? result : null;
            }
        }
        const toNextMonth = direction === 1 ? length - day + 1 : day;
        const jump = selected ? 1 : toNextMonth;
        day += direction * jump;
        dayOfWeek = (dayOfWeek + 7 + direction * (jump % 7)) % 7;
        midnight += direction * jump * SECONDS_PER_DAY;
        from = direction === 1 ? 0 : SECONDS_PER_DAY - 1;
        if (day > length) {
            if (++month > 12) {
                month = 1;
                year++;
            }
            day = 1;
        } else if (day < 1) {
            if (--month < 1) {
                month = 12;
                year--;
            }
            day = daysInIsoMonth(year, month);
        }
    }
    return null;
}

function offsetChange(transition: Temporal.ZonedDateTime | null): number {
    if (!transition) return 0;
    return (
        (transition.offsetNanoseconds -
            transition.subtract({ seconds: 1 }).offsetNanoseconds) /
        1e9
    );
}

// The constant-offset segment `[begin, finish)` and the offset changes at its ends.
interface Segment {
    readonly begin: number;
    readonly finish: number;
    readonly before: number;
    readonly after: number;
}

// Keeps the last segment, so consecutive runs query each transition once.
function segmentLookup(cron: CronExpression): (second: number) => Segment {
    let last: Segment | undefined;
    return (second) => {
        if (last && second >= last.begin && second < last.finish) return last;
        // Transition queries are strict. Include a transition at `second`
        // in the preceding lookup so its new offset owns that second.
        const prev = zonedSecond(
            Math.min(second + 1, MAX_SECOND),
            cron.timeZone
        ).getTimeZoneTransition("previous");
        const next = zonedSecond(second, cron.timeZone).getTimeZoneTransition(
            "next"
        );
        last = {
            begin: prev ? prev.epochMilliseconds / 1000 : -MAX_SECOND,
            finish: next ? next.epochMilliseconds / 1000 : MAX_SECOND + 1,
            before: offsetChange(prev),
            // Compatible projections use the first fold pass and forward gaps,
            // so only the transition at the start can affect this segment.
            after:
                cron.disambiguation === "compatible" ? 0 : offsetChange(next),
        };
        return last;
    };
}

function nearestHit(
    actual: number | null,
    projected: number | null,
    forward: boolean
): number | null {
    if (actual === null) return projected;
    if (projected === null) return actual;
    return forward ? Math.min(actual, projected) : Math.max(actual, projected);
}

function searchRuns(
    cron: CronExpression,
    boundary: bigint,
    inclusive: boolean,
    direction: Direction,
    end = MAX_SECOND,
    segmentAt = segmentLookup(cron)
): Temporal.ZonedDateTime | null {
    // Whole epoch seconds are exact throughout Temporal's range. Round toward
    // the search direction, including before 1970 where bigint truncates up.
    const forward = direction === 1;
    const remainder = boundary % NS_PER_SECOND;
    let cursor = Number(boundary / NS_PER_SECOND);
    const truncatedBehind = forward ? remainder > 0n : remainder < 0n;
    if (remainder === 0n ? !inclusive : truncatedBehind) {
        cursor += direction;
    }
    const limit = forward
        ? Math.min(end, cursor + SEARCH_SECONDS)
        : Math.max(-MAX_SECOND, cursor - SEARCH_SECONDS);
    const { timeZone, disambiguation } = cron;
    const reject = disambiguation === "reject";
    const { repeats } = cronInternals.get(cron)!;
    while (forward ? cursor <= limit : cursor >= limit) {
        const { begin, finish, before, after } = segmentAt(cursor);
        const low = forward ? cursor : Math.max(begin, limit);
        const high = forward ? Math.min(finish - 1, limit) : cursor;
        // A negative change repeats the end of one segment at the start
        // of the next. Clip the unselected pass in one jump.
        const secondPassEnd = begin - Math.min(before, 0);
        const firstPassStart = finish + Math.min(after, 0);
        const actual = segmentMatch(
            cron,
            repeats || reject || disambiguation === "later"
                ? low
                : Math.max(low, secondPassEnd),
            !repeats && disambiguation === "later"
                ? Math.min(high, firstPassStart - 1)
                : high,
            direction
        );
        // Positive changes add a second ordered stream of skipped labels.
        // Merge its nearest hit with the real clock, including collisions.
        const projected =
            disambiguation === "earlier"
                ? segmentMatch(
                      cron,
                      Math.max(low, finish - after),
                      high,
                      direction,
                      after
                  )
                : segmentMatch(
                      cron,
                      low,
                      Math.min(high, begin + before - 1),
                      direction,
                      -before
                  );
        const hit = nearestHit(actual, projected, forward);
        if (hit !== null) {
            if (
                reject &&
                (hit === projected ||
                    hit < secondPassEnd ||
                    hit >= firstPassStart)
            ) {
                throw new RangeError(
                    `Cron "${cron.expression}" encounters a skipped or ambiguous wall time in ${timeZone}.`
                );
            }
            return zonedSecond(hit, timeZone);
        }
        cursor = forward ? finish : begin - 1;
    }
    return null;
}

/**
 * Returns the next execution of `cron` after `after` (or at `after` when
 * `options.inclusive` is `true`), or `null` if no run occurs within 400 years.
 *
 * Searches constant-offset segments in epoch order, jumping over unselected
 * months and clock fields. Work scales with visited dates and transitions,
 * not the number of seconds in a gap or fold. Uses constant space.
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
    return searchRuns(cron, after.epochNanoseconds, inclusive, 1);
}

/**
 * Returns the previous execution of `cron` before `before` (or at `before` when
 * `options.inclusive` is `true`), or `null` if no run occurs within 400 years.
 *
 * Searches in reverse epoch order with the same field jumps, transition
 * handling and constant space bound as {@link nextCronRun}.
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
    return searchRuns(cron, before.epochNanoseconds, inclusive, -1);
}

/**
 * Lazily yields every execution of `cron` within `[start, end]` inclusive in
 * ascending chronological order. Coincident projected runs are yielded once.
 * Validation is eager; disambiguation errors arise during iteration only
 * for projections in the interval. Uses constant space.
 *
 * @param cron - A {@link CronExpression} created by {@link parseCron}.
 * @param start - Inclusive lower bound (`Temporal.Instant` or `Temporal.ZonedDateTime`).
 * @param end - Inclusive upper bound (`Temporal.Instant` or `Temporal.ZonedDateTime`).
 * @returns A generator yielding each matching `Temporal.ZonedDateTime` in `cron.timeZone`.
 * @throws {TypeError} If `cron`, `start`, or `end` has an invalid type.
 * @throws {RangeError} If `start` is after `end`, or `"reject"` encounters
 * a skipped or ambiguous scheduled time in the interval.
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
    assertOnOrBefore(start.epochNanoseconds > end.epochNanoseconds);

    const endSecond = Math.floor(end.epochMilliseconds / 1000);
    return (function* iterateCronRuns(): Generator<
        Temporal.ZonedDateTime,
        void,
        undefined
    > {
        const segmentAt = segmentLookup(cron);
        const search = (from: bigint, inclusive: boolean) =>
            searchRuns(cron, from, inclusive, 1, endSecond, segmentAt);
        let next = search(start.epochNanoseconds, true);
        while (next !== null) {
            yield next;
            next = search(next.epochNanoseconds, false);
        }
    })();
}
