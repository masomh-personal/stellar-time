import type { DayOfWeek } from "./calendar.js";
import {
    assertBoolean,
    assertDayOfWeek,
    assertInstantOrZoned,
    assertOptionsObject,
    assertString,
    assertZonedDateTime,
    isPlainDate,
    isZonedDateTime,
} from "./internal/validation.js";

export type { DayOfWeek };

/**
 * Recurrence frequency supported by {@link createRecurrenceRule}.
 */
export type RecurrenceFrequency = "daily" | "weekly" | "monthly" | "yearly";

/**
 * DST wall-clock disambiguation strategy for recurring occurrences.
 */
export type RecurrenceDisambiguation =
    | "compatible"
    | "earlier"
    | "later"
    | "reject";

/**
 * Nth occurrence of a weekday within a month (`1`–`5`, or `-1` for last).
 */
export type RecurrenceNth = 1 | 2 | 3 | 4 | 5 | -1;

/**
 * Selector for an nth weekday of a month (e.g., 3rd Tuesday or last Friday).
 */
export interface NthWeekdaySelector {
    readonly weekday: DayOfWeek;
    readonly nth: RecurrenceNth;
}

/**
 * Configuration options for {@link createRecurrenceRule}.
 */
export interface RecurrenceRuleOptions {
    /**
     * Anchor date, wall-clock time, and IANA time zone for the series.
     */
    readonly dtstart: Temporal.ZonedDateTime;
    /**
     * Recurrence frequency (`"daily"`, `"weekly"`, `"monthly"`, `"yearly"`).
     */
    readonly frequency: RecurrenceFrequency;
    /**
     * Positive integer interval between frequency periods. Defaults to `1`.
     */
    readonly interval?: number;
    /**
     * Maximum number of candidate rule occurrences to generate before `exdates`
     * filtering (RFC 5545 §3.8.5.1; mutually exclusive with `until`).
     */
    readonly count?: number;
    /**
     * Inclusive upper bound for generated occurrences (mutually exclusive with `count`).
     */
    readonly until?: Temporal.ZonedDateTime | Temporal.Instant;
    /**
     * ISO weekdays (`1` = Mon ... `7` = Sun). Expands `"weekly"`, `"monthly"`, and `"yearly"` rules,
     * and filters `"daily"` rules (cannot be combined with `nthWeekday`).
     */
    readonly byWeekday?: readonly DayOfWeek[];
    /**
     * Days of the month (`1..31` or `-31..-1` from month end). Expands `"monthly"` and `"yearly"` rules,
     * and filters `"daily"` and `"weekly"` rules (cannot be combined with `nthWeekday`).
     */
    readonly byMonthDay?: readonly number[];
    /**
     * Calendar months (`1..12`). Expands `"yearly"` rules and filters `"daily"`, `"weekly"`, and `"monthly"` rules.
     */
    readonly byMonth?: readonly number[];
    /**
     * Nth weekday of a month (e.g., `{ weekday: 2, nth: 3 }` for 3rd Tuesday),
     * supported with `"monthly"` and `"yearly"` rules (cannot be combined with `byMonthDay` or `byWeekday`).
     */
    readonly nthWeekday?: NthWeekdaySelector;
    /**
     * Excluded occurrence dates (`PlainDate` excludes the whole calendar day in `dtstart.timeZoneId`)
     * or exact excluded timestamps (`ZonedDateTime`).
     */
    readonly exdates?: readonly (Temporal.ZonedDateTime | Temporal.PlainDate)[];
    /**
     * DST disambiguation policy when projecting wall-clock times. Defaults to `"compatible"`.
     */
    readonly disambiguation?: RecurrenceDisambiguation;
    /**
     * ISO weekday that starts each week (`1` = Monday ... `7` = Sunday). Defaults to `1`.
     */
    readonly weekStartsOn?: DayOfWeek;
}

/**
 * Immutable validated recurrence rule created by {@link createRecurrenceRule} or {@link parseRRule}.
 */
export interface RecurrenceRule {
    readonly dtstart: Temporal.ZonedDateTime;
    readonly frequency: RecurrenceFrequency;
    readonly interval: number;
    readonly count?: number;
    readonly until?: Temporal.Instant;
    readonly byWeekday?: readonly DayOfWeek[];
    readonly byMonthDay?: readonly number[];
    readonly byMonth?: readonly number[];
    readonly nthWeekday?: NthWeekdaySelector;
    readonly exdates: readonly (Temporal.ZonedDateTime | Temporal.PlainDate)[];
    readonly disambiguation: RecurrenceDisambiguation;
    readonly weekStartsOn: DayOfWeek;
}

/**
 * Options for {@link occurrencesBetween}, {@link nextOccurrence}, and {@link previousOccurrence}.
 */
export interface OccurrenceBoundaryOptions {
    /**
     * Controls boundary endpoint inclusion:
     * - For {@link occurrencesBetween}: defaults to `true` (closed `[start, end]`); when `false`, uses half-open `[start, end)`.
     * - For {@link nextOccurrence}: defaults to `false` (strictly `> after`); when `true`, uses `>= after`.
     * - For {@link previousOccurrence}: defaults to `false` (strictly `< before`); when `true`, uses `<= before`.
     */
    readonly inclusive?: boolean;
}

/**
 * Options for {@link parseRRule}.
 */
export interface ParseRRuleOptions {
    readonly disambiguation?: RecurrenceDisambiguation;
    readonly exdates?: readonly (Temporal.ZonedDateTime | Temporal.PlainDate)[];
}

const VALID_FREQUENCIES = new Set<string>([
    "daily",
    "weekly",
    "monthly",
    "yearly",
]);

const VALID_DISAMBIGUATION = new Set<string>([
    "compatible",
    "earlier",
    "later",
    "reject",
]);

const VALID_NTH = new Set<number>([1, 2, 3, 4, 5, -1]);

const MAX_DAYS_IN_MONTH = [
    0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31,
] as const;

const recurrenceRules = new WeakSet<RecurrenceRule>();

const RFC_WEEKDAYS: readonly string[] = [
    "",
    "MO",
    "TU",
    "WE",
    "TH",
    "FR",
    "SA",
    "SU",
];

const RFC_WEEKDAY_TO_ISO: Record<string, DayOfWeek> = {
    MO: 1,
    TU: 2,
    WE: 3,
    TH: 4,
    FR: 5,
    SA: 6,
    SU: 7,
};

function assertPositiveInt(
    value: unknown,
    name: string
): asserts value is number {
    if (typeof value !== "number") {
        throw new TypeError(`Expected ${name} to be a number.`);
    }
    if (!Number.isInteger(value) || value < 1) {
        throw new RangeError(
            `Expected ${name} to be a positive integer, received ${String(value)}.`
        );
    }
}

function assertRecurrenceRule(rule: unknown): asserts rule is RecurrenceRule {
    if (
        typeof rule !== "object" ||
        rule === null ||
        !recurrenceRules.has(rule as RecurrenceRule)
    ) {
        throw new TypeError(
            "Expected rule to be a RecurrenceRule created by createRecurrenceRule() or parseRRule()."
        );
    }
}

/**
 * Creates a validated, immutable DST-safe {@link RecurrenceRule}.
 *
 * @param options - Recurrence rule configuration anchored by `dtstart`.
 * @returns A frozen `RecurrenceRule`.
 * @throws {TypeError} If `options` or any field has an invalid type.
 * @throws {RangeError} If `frequency`, `interval`, `count`, `until`, selectors, or `disambiguation` are invalid, or both `count` and `until` are specified.
 * @example
 * ```ts
 * import { createRecurrenceRule, occurrencesBetween } from "stellar-time/recurrence";
 *
 * const rule = createRecurrenceRule({
 *     dtstart: Temporal.ZonedDateTime.from("2026-01-01T09:00[America/New_York]"),
 *     frequency: "monthly",
 *     nthWeekday: { weekday: 2, nth: 3 }, // 3rd Tuesday
 *     count: 6,
 * });
 * ```
 */
export function createRecurrenceRule(
    options: RecurrenceRuleOptions
): RecurrenceRule {
    if (
        typeof options !== "object" ||
        options === null ||
        Array.isArray(options)
    ) {
        throw new TypeError("Expected options to be an object.");
    }
    assertZonedDateTime(options.dtstart, "options.dtstart");
    assertString(options.frequency, "options.frequency");
    if (!VALID_FREQUENCIES.has(options.frequency)) {
        throw new RangeError(
            `Invalid frequency "${String(options.frequency)}". Expected "daily", "weekly", "monthly", or "yearly".`
        );
    }

    const interval = options.interval ?? 1;
    assertPositiveInt(interval, "options.interval");

    if (options.count !== undefined && options.until !== undefined) {
        throw new RangeError(
            "Cannot specify both options.count and options.until on the same recurrence rule."
        );
    }
    let count: number | undefined;
    if (options.count !== undefined) {
        assertPositiveInt(options.count, "options.count");
        count = options.count;
    }
    let until: Temporal.Instant | undefined;
    if (options.until !== undefined) {
        assertInstantOrZoned(options.until, "options.until");
        until =
            options.until instanceof Temporal.Instant
                ? options.until
                : options.until.toInstant();
    }

    let byWeekday: readonly DayOfWeek[] | undefined;
    if (options.byWeekday !== undefined) {
        if (
            !Array.isArray(options.byWeekday) ||
            options.byWeekday.length === 0
        ) {
            throw new RangeError(
                "Expected options.byWeekday to be a non-empty array of weekdays (1..7)."
            );
        }
        const unique = new Set<DayOfWeek>();
        for (let i = 0; i < options.byWeekday.length; i++) {
            const d = options.byWeekday[i];
            assertDayOfWeek(d, `options.byWeekday[${i}]`);
            unique.add(d);
        }
        byWeekday = Object.freeze([...unique].sort((a, b) => a - b));
    }

    let byMonthDay: readonly number[] | undefined;
    if (options.byMonthDay !== undefined) {
        if (
            !Array.isArray(options.byMonthDay) ||
            options.byMonthDay.length === 0
        ) {
            throw new RangeError(
                "Expected options.byMonthDay to be a non-empty array of integers (-31..-1 or 1..31)."
            );
        }
        const unique = new Set<number>();
        for (let i = 0; i < options.byMonthDay.length; i++) {
            const md = options.byMonthDay[i];
            if (
                typeof md !== "number" ||
                !Number.isInteger(md) ||
                md === 0 ||
                md < -31 ||
                md > 31
            ) {
                throw new RangeError(
                    `Invalid options.byMonthDay[${i}] "${String(md)}". Expected an integer in -31..-1 or 1..31.`
                );
            }
            unique.add(md);
        }
        byMonthDay = Object.freeze([...unique]);
    }

    let byMonth: readonly number[] | undefined;
    if (options.byMonth !== undefined) {
        if (!Array.isArray(options.byMonth) || options.byMonth.length === 0) {
            throw new RangeError(
                "Expected options.byMonth to be a non-empty array of months (1..12)."
            );
        }
        const unique = new Set<number>();
        for (let i = 0; i < options.byMonth.length; i++) {
            const m = options.byMonth[i];
            if (
                typeof m !== "number" ||
                !Number.isInteger(m) ||
                m < 1 ||
                m > 12
            ) {
                throw new RangeError(
                    `Invalid options.byMonth[${i}] "${String(m)}". Expected an integer between 1 and 12.`
                );
            }
            unique.add(m);
        }
        byMonth = Object.freeze([...unique].sort((a, b) => a - b));
    }

    let nthWeekday: NthWeekdaySelector | undefined;
    if (options.nthWeekday !== undefined) {
        if (
            typeof options.nthWeekday !== "object" ||
            options.nthWeekday === null
        ) {
            throw new TypeError("Expected options.nthWeekday to be an object.");
        }
        assertDayOfWeek(
            options.nthWeekday.weekday,
            "options.nthWeekday.weekday"
        );
        if (
            typeof options.nthWeekday.nth !== "number" ||
            !VALID_NTH.has(options.nthWeekday.nth)
        ) {
            throw new RangeError(
                "Expected options.nthWeekday.nth to be 1, 2, 3, 4, 5, or -1."
            );
        }
        nthWeekday = Object.freeze({
            weekday: options.nthWeekday.weekday,
            nth: options.nthWeekday.nth,
        });
    }

    // Validate cross-frequency selector compatibility
    if (
        nthWeekday !== undefined &&
        options.frequency !== "monthly" &&
        options.frequency !== "yearly"
    ) {
        throw new RangeError(
            `options.nthWeekday is only supported with "monthly" or "yearly" frequency (received "${options.frequency}").`
        );
    }
    if (nthWeekday !== undefined && byMonthDay !== undefined) {
        throw new RangeError(
            "Cannot specify both options.nthWeekday and options.byMonthDay on the same recurrence rule."
        );
    }
    if (nthWeekday !== undefined && byWeekday !== undefined) {
        throw new RangeError(
            "Cannot specify both options.nthWeekday and options.byWeekday on the same recurrence rule."
        );
    }

    // Reject statically impossible byMonth + byMonthDay combinations
    const effectiveMonths =
        byMonth ??
        (options.frequency === "yearly"
            ? [options.dtstart.toPlainDate().withCalendar("iso8601").month]
            : undefined);
    if (effectiveMonths !== undefined && byMonthDay !== undefined) {
        const hasValidPair = effectiveMonths.some((m) => {
            const maxDay = MAX_DAYS_IN_MONTH[m]!;
            return byMonthDay.some((md) => Math.abs(md) <= maxDay);
        });
        if (!hasValidPair) {
            throw new RangeError(
                "No month in options.byMonth can ever contain any day in options.byMonthDay."
            );
        }
    }

    const exdateInput = options.exdates ?? [];
    if (!Array.isArray(exdateInput)) {
        throw new TypeError("Expected options.exdates to be an array.");
    }
    for (let i = 0; i < exdateInput.length; i++) {
        const ex = exdateInput[i];
        if (!isPlainDate(ex) && !isZonedDateTime(ex)) {
            throw new TypeError(
                `Expected options.exdates[${i}] to be a Temporal.PlainDate or Temporal.ZonedDateTime.`
            );
        }
    }
    const exdates = Object.freeze([...exdateInput]);

    const disambiguation = options.disambiguation ?? "compatible";
    assertString(disambiguation, "options.disambiguation");
    if (!VALID_DISAMBIGUATION.has(disambiguation)) {
        throw new RangeError(
            `Invalid disambiguation "${String(disambiguation)}". Expected "compatible", "earlier", "later", or "reject".`
        );
    }

    const weekStartsOn = options.weekStartsOn ?? 1;
    assertDayOfWeek(weekStartsOn, "options.weekStartsOn");

    const rule: RecurrenceRule = Object.freeze({
        dtstart: options.dtstart,
        frequency: options.frequency,
        interval,
        ...(count !== undefined ? { count } : {}),
        ...(until !== undefined ? { until } : {}),
        ...(byWeekday !== undefined ? { byWeekday } : {}),
        ...(byMonthDay !== undefined ? { byMonthDay } : {}),
        ...(byMonth !== undefined ? { byMonth } : {}),
        ...(nthWeekday !== undefined ? { nthWeekday } : {}),
        exdates,
        disambiguation,
        weekStartsOn,
    });
    recurrenceRules.add(rule);
    return rule;
}

function resolveNthWeekdayInMonth(
    year: number,
    month: number,
    selector: NthWeekdaySelector
): Temporal.PlainDate | null {
    const ym = Temporal.PlainYearMonth.from({ year, month });
    if (selector.nth === -1) {
        const last = Temporal.PlainDate.from({
            year,
            month,
            day: ym.daysInMonth,
        });
        const diff = (last.dayOfWeek - selector.weekday + 7) % 7;
        return last.subtract({ days: diff });
    }
    const first = Temporal.PlainDate.from({ year, month, day: 1 });
    const offset = (selector.weekday - first.dayOfWeek + 7) % 7;
    const day = 1 + offset + (selector.nth - 1) * 7;
    if (day > ym.daysInMonth) {
        return null;
    }
    return Temporal.PlainDate.from({ year, month, day });
}

function resolveMonthDays(
    year: number,
    month: number,
    monthDays: readonly number[]
): Temporal.PlainDate[] {
    const daysInMonth = Temporal.PlainYearMonth.from({
        year,
        month,
    }).daysInMonth;
    const resolved = new Set<number>();
    for (const md of monthDays) {
        const day = md > 0 ? md : daysInMonth + 1 + md;
        if (day >= 1 && day <= daysInMonth) {
            resolved.add(day);
        }
    }
    return [...resolved]
        .sort((a, b) => a - b)
        .map((day) => Temporal.PlainDate.from({ year, month, day }));
}

function matchesMonthDay(
    date: Temporal.PlainDate,
    monthDays: readonly number[]
): boolean {
    const dim = date.daysInMonth;
    for (const md of monthDays) {
        const target = md > 0 ? md : dim + 1 + md;
        if (target === date.day) {
            return true;
        }
    }
    return false;
}

function resolveWeekdaysInMonth(
    year: number,
    month: number,
    weekdays: readonly DayOfWeek[]
): Temporal.PlainDate[] {
    const wdSet = new Set<DayOfWeek>(weekdays);
    const daysInMonth = Temporal.PlainYearMonth.from({
        year,
        month,
    }).daysInMonth;
    const dates: Temporal.PlainDate[] = [];
    for (let day = 1; day <= daysInMonth; day++) {
        const d = Temporal.PlainDate.from({ year, month, day });
        if (wdSet.has(d.dayOfWeek as DayOfWeek)) {
            dates.push(d);
        }
    }
    return dates;
}

function resolveMonthCandidates(
    year: number,
    month: number,
    rule: RecurrenceRule,
    defaultDay: number
): Temporal.PlainDate[] {
    if (rule.nthWeekday !== undefined) {
        const d = resolveNthWeekdayInMonth(year, month, rule.nthWeekday);
        return d !== null ? [d] : [];
    }
    if (rule.byMonthDay !== undefined && rule.byWeekday !== undefined) {
        const wdSet = new Set<DayOfWeek>(rule.byWeekday);
        return resolveMonthDays(year, month, rule.byMonthDay).filter((d) =>
            wdSet.has(d.dayOfWeek as DayOfWeek)
        );
    }
    if (rule.byWeekday !== undefined) {
        return resolveWeekdaysInMonth(year, month, rule.byWeekday);
    }
    return resolveMonthDays(year, month, rule.byMonthDay ?? [defaultDay]);
}

function* candidateDates(
    rule: RecurrenceRule,
    maxDate?: Temporal.PlainDate,
    seekAfterDate?: Temporal.PlainDate
): Generator<Temporal.PlainDate, void, undefined> {
    const startDate = rule.dtstart.toPlainDate().withCalendar("iso8601");

    if (rule.frequency === "daily") {
        let cursor = startDate;
        if (
            seekAfterDate !== undefined &&
            Temporal.PlainDate.compare(seekAfterDate, startDate) > 0
        ) {
            const deltaDays = startDate.until(seekAfterDate, {
                largestUnit: "day",
            }).days;
            const steps = Math.max(
                0,
                Math.floor(deltaDays / rule.interval) - 1
            );
            if (steps > 0) {
                cursor = startDate.add({ days: steps * rule.interval });
            }
        }
        const monthSet =
            rule.byMonth !== undefined ? new Set(rule.byMonth) : null;
        const weekdaySet =
            rule.byWeekday !== undefined ? new Set(rule.byWeekday) : null;
        let emptyPeriods = 0;
        const maxEmpty = 146_097; // 400 Gregorian years in days

        for (;;) {
            if (
                maxDate !== undefined &&
                Temporal.PlainDate.compare(cursor, maxDate) > 0
            ) {
                return;
            }
            const matches =
                (monthSet === null || monthSet.has(cursor.month)) &&
                (weekdaySet === null ||
                    weekdaySet.has(cursor.dayOfWeek as DayOfWeek)) &&
                (rule.byMonthDay === undefined ||
                    matchesMonthDay(cursor, rule.byMonthDay));
            if (matches) {
                emptyPeriods = 0;
                yield cursor;
            } else {
                emptyPeriods++;
                if (emptyPeriods >= maxEmpty) {
                    return;
                }
            }
            cursor = cursor.add({ days: rule.interval });
        }
    }

    if (rule.frequency === "weekly") {
        const weekdays = rule.byWeekday ?? [startDate.dayOfWeek as DayOfWeek];
        const diffToWeekStart =
            (startDate.dayOfWeek - rule.weekStartsOn + 7) % 7;
        let weekStart = startDate.subtract({ days: diffToWeekStart });
        if (
            seekAfterDate !== undefined &&
            Temporal.PlainDate.compare(seekAfterDate, startDate) > 0
        ) {
            const deltaDays = weekStart.until(seekAfterDate, {
                largestUnit: "day",
            }).days;
            const periodDays = rule.interval * 7;
            const steps = Math.max(0, Math.floor(deltaDays / periodDays) - 1);
            if (steps > 0) {
                weekStart = weekStart.add({ days: steps * periodDays });
            }
        }
        const orderedOffsets = weekdays
            .map((d) => (d - rule.weekStartsOn + 7) % 7)
            .sort((a, b) => a - b);
        const monthSet =
            rule.byMonth !== undefined ? new Set(rule.byMonth) : null;
        let emptyPeriods = 0;
        const maxEmpty = 20_872; // 400 Gregorian years in weeks

        for (;;) {
            if (
                maxDate !== undefined &&
                Temporal.PlainDate.compare(weekStart, maxDate) > 0
            ) {
                return;
            }
            let yieldedInPeriod = false;
            for (const offset of orderedOffsets) {
                const candidate = weekStart.add({ days: offset });
                if (Temporal.PlainDate.compare(candidate, startDate) < 0) {
                    continue;
                }
                if (
                    maxDate !== undefined &&
                    Temporal.PlainDate.compare(candidate, maxDate) > 0
                ) {
                    return;
                }
                if (monthSet !== null && !monthSet.has(candidate.month)) {
                    continue;
                }
                if (
                    rule.byMonthDay !== undefined &&
                    !matchesMonthDay(candidate, rule.byMonthDay)
                ) {
                    continue;
                }
                yieldedInPeriod = true;
                yield candidate;
            }
            if (yieldedInPeriod) {
                emptyPeriods = 0;
            } else {
                emptyPeriods++;
                if (emptyPeriods >= maxEmpty) {
                    return;
                }
            }
            weekStart = weekStart.add({ weeks: rule.interval });
        }
    }

    if (rule.frequency === "monthly") {
        let ym = startDate.toPlainYearMonth();
        if (
            seekAfterDate !== undefined &&
            Temporal.PlainDate.compare(seekAfterDate, startDate) > 0
        ) {
            const totalMonths =
                (seekAfterDate.year - ym.year) * 12 +
                (seekAfterDate.month - ym.month);
            const steps = Math.max(
                0,
                Math.floor(totalMonths / rule.interval) - 1
            );
            if (steps > 0) {
                ym = ym.add({ months: steps * rule.interval });
            }
        }
        const monthSet =
            rule.byMonth !== undefined ? new Set(rule.byMonth) : null;
        let emptyPeriods = 0;
        const maxEmpty = 4800; // 400 Gregorian years in months

        for (;;) {
            const periodStart = Temporal.PlainDate.from({
                year: ym.year,
                month: ym.month,
                day: 1,
            });
            if (
                maxDate !== undefined &&
                Temporal.PlainDate.compare(periodStart, maxDate) > 0
            ) {
                return;
            }
            let yieldedInPeriod = false;
            if (monthSet === null || monthSet.has(ym.month)) {
                const dates = resolveMonthCandidates(
                    ym.year,
                    ym.month,
                    rule,
                    startDate.day
                );
                for (const candidate of dates) {
                    if (Temporal.PlainDate.compare(candidate, startDate) < 0) {
                        continue;
                    }
                    if (
                        maxDate !== undefined &&
                        Temporal.PlainDate.compare(candidate, maxDate) > 0
                    ) {
                        return;
                    }
                    yieldedInPeriod = true;
                    yield candidate;
                }
            }
            if (yieldedInPeriod) {
                emptyPeriods = 0;
            } else {
                emptyPeriods++;
                if (emptyPeriods >= maxEmpty) {
                    return;
                }
            }
            ym = ym.add({ months: rule.interval });
        }
    }

    // yearly
    let year = startDate.year;
    if (seekAfterDate !== undefined && seekAfterDate.year > year) {
        const steps = Math.max(
            0,
            Math.floor((seekAfterDate.year - year) / rule.interval) - 1
        );
        if (steps > 0) {
            year += steps * rule.interval;
        }
    }
    const months = rule.byMonth ?? [startDate.month];
    let emptyPeriods = 0;
    const maxEmpty = 400; // Full proleptic Gregorian calendar cycle

    for (;;) {
        if (maxDate !== undefined && year > maxDate.year) {
            return;
        }
        let yieldedInPeriod = false;
        for (const month of months) {
            const dates = resolveMonthCandidates(
                year,
                month,
                rule,
                startDate.day
            );
            for (const candidate of dates) {
                if (Temporal.PlainDate.compare(candidate, startDate) < 0) {
                    continue;
                }
                if (
                    maxDate !== undefined &&
                    Temporal.PlainDate.compare(candidate, maxDate) > 0
                ) {
                    return;
                }
                yieldedInPeriod = true;
                yield candidate;
            }
        }
        if (yieldedInPeriod) {
            emptyPeriods = 0;
        } else {
            emptyPeriods++;
            if (emptyPeriods >= maxEmpty) {
                return;
            }
        }
        year += rule.interval;
    }
}

function buildExdateLookup(rule: RecurrenceRule): {
    readonly dates: ReadonlySet<string>;
    readonly instants: ReadonlySet<bigint>;
} {
    const dates = new Set<string>();
    const instants = new Set<bigint>();
    for (const ex of rule.exdates) {
        if (isPlainDate(ex)) {
            dates.add(ex.withCalendar("iso8601").toString());
        } else {
            instants.add(ex.epochNanoseconds);
        }
    }
    return { dates, instants };
}

function* iterateOccurrences(
    rule: RecurrenceRule,
    seekAfterDate?: Temporal.PlainDate,
    maxUntilNs?: bigint
): Generator<Temporal.ZonedDateTime, void, undefined> {
    const tz = rule.dtstart.timeZoneId;
    const startDate = rule.dtstart.toPlainDate().withCalendar("iso8601");
    const plainTime = rule.dtstart.toPlainTime();
    const startNs = rule.dtstart.epochNanoseconds;
    const ruleUntilNs = rule.until?.epochNanoseconds;
    let untilNs: bigint | undefined;
    if (ruleUntilNs !== undefined && maxUntilNs !== undefined) {
        untilNs = ruleUntilNs < maxUntilNs ? ruleUntilNs : maxUntilNs;
    } else {
        untilNs = ruleUntilNs ?? maxUntilNs;
    }
    const maxDate =
        untilNs !== undefined
            ? Temporal.Instant.fromEpochNanoseconds(untilNs)
                  .toZonedDateTimeISO(tz)
                  .toPlainDate()
                  .withCalendar("iso8601")
                  .add({ days: 1 })
            : undefined;
    const ex = buildExdateLookup(rule);
    let generated = 0;

    for (const date of candidateDates(rule, maxDate, seekAfterDate)) {
        const zdt = date.equals(startDate)
            ? rule.dtstart
            : date.toPlainDateTime(plainTime).toZonedDateTime(tz, {
                  disambiguation: rule.disambiguation,
              });
        const ns = zdt.epochNanoseconds;
        if (ns < startNs) {
            continue;
        }
        if (untilNs !== undefined && ns > untilNs) {
            return;
        }
        // RFC 5545 §3.8.5.1: COUNT bounds candidate instances before EXDATE filtering.
        generated++;
        const isExcluded =
            ex.dates.has(
                zdt.toPlainDate().withCalendar("iso8601").toString()
            ) ||
            ex.dates.has(date.toString()) ||
            ex.instants.has(ns);
        if (!isExcluded) {
            yield zdt;
        }
        if (rule.count !== undefined && generated >= rule.count) {
            return;
        }
    }
}

/**
 * Lazily yields all occurrences generated by `rule` in chronological order,
 * respecting `count`, `until`, `exdates` (per RFC 5545 §3.8.5.1), and DST
 * `disambiguation`.
 *
 * Note: For unbounded rules (no `count` and no `until`), this generator is
 * infinite—consume it with `break`, `occurrencesBetween`, or `nextOccurrence`.
 *
 * @param rule - A validated `RecurrenceRule`.
 * @yields Each `Temporal.ZonedDateTime` occurrence in `rule.dtstart.timeZoneId`.
 * @throws {TypeError} If `rule` is not a valid `RecurrenceRule`.
 * @throws {RangeError} If `rule.disambiguation === "reject"` encounters a DST gap or fold.
 */
export function occurrences(
    rule: RecurrenceRule
): Generator<Temporal.ZonedDateTime, void, undefined> {
    assertRecurrenceRule(rule);
    return iterateOccurrences(rule);
}

/**
 * Lazily yields occurrences of `rule` falling between `start` and `end`
 * (inclusive `[start, end]` by default, or half-open `[start, end)` when
 * `options.inclusive === false`).
 *
 * @param rule - A validated `RecurrenceRule`.
 * @param start - Lower bound (`Temporal.Instant` or `Temporal.ZonedDateTime`).
 * @param end - Upper bound (`Temporal.Instant` or `Temporal.ZonedDateTime`, `start <= end`).
 * @param options - Optional `{ inclusive?: boolean }` (defaults to `true`).
 * @yields Each matching `Temporal.ZonedDateTime` occurrence in `[start, end]`.
 * @throws {TypeError} If `rule`, `start`, or `end` has an invalid type.
 * @throws {RangeError} If `start > end`.
 */
export function occurrencesBetween(
    rule: RecurrenceRule,
    start: Temporal.ZonedDateTime | Temporal.Instant,
    end: Temporal.ZonedDateTime | Temporal.Instant,
    options?: OccurrenceBoundaryOptions
): Generator<Temporal.ZonedDateTime, void, undefined> {
    assertRecurrenceRule(rule);
    assertInstantOrZoned(start, "start");
    assertInstantOrZoned(end, "end");
    assertOptionsObject(options);
    const startNs = start.epochNanoseconds;
    const endNs = end.epochNanoseconds;
    if (startNs > endNs) {
        throw new RangeError("Expected start to be less than or equal to end.");
    }
    const inclusive = options?.inclusive ?? true;
    assertBoolean(inclusive, "options.inclusive");
    const tz = rule.dtstart.timeZoneId;
    const seekAfterDate =
        rule.count === undefined
            ? Temporal.Instant.fromEpochNanoseconds(startNs)
                  .toZonedDateTimeISO(tz)
                  .toPlainDate()
                  .withCalendar("iso8601")
                  .subtract({ days: 1 })
            : undefined;

    return (function* filterBetween(): Generator<
        Temporal.ZonedDateTime,
        void,
        undefined
    > {
        for (const occ of iterateOccurrences(rule, seekAfterDate, endNs)) {
            const ns = occ.epochNanoseconds;
            if (inclusive ? ns > endNs : ns >= endNs) {
                return;
            }
            if (ns >= startNs) {
                yield occ;
            }
        }
    })();
}

/**
 * Returns the first occurrence of `rule` after `after` (strictly `>` by default,
 * or `>=` when `options.inclusive === true`), or `null` if no future occurrence exists.
 *
 * @param rule - A validated `RecurrenceRule`.
 * @param after - Reference timestamp (`Temporal.Instant` or `Temporal.ZonedDateTime`).
 * @param options - Optional `{ inclusive?: boolean }` (defaults to `false`).
 * @returns The next `Temporal.ZonedDateTime` occurrence, or `null`.
 * @throws {TypeError} If `rule` or `after` has an invalid type.
 */
export function nextOccurrence(
    rule: RecurrenceRule,
    after: Temporal.ZonedDateTime | Temporal.Instant,
    options?: OccurrenceBoundaryOptions
): Temporal.ZonedDateTime | null {
    assertRecurrenceRule(rule);
    assertInstantOrZoned(after, "after");
    assertOptionsObject(options);
    const afterNs = after.epochNanoseconds;
    const inclusive = options?.inclusive ?? false;
    assertBoolean(inclusive, "options.inclusive");
    const tz = rule.dtstart.timeZoneId;
    const seekAfterDate =
        rule.count === undefined
            ? Temporal.Instant.fromEpochNanoseconds(afterNs)
                  .toZonedDateTimeISO(tz)
                  .toPlainDate()
                  .withCalendar("iso8601")
                  .subtract({ days: 1 })
            : undefined;

    for (const occ of iterateOccurrences(rule, seekAfterDate)) {
        const ns = occ.epochNanoseconds;
        if (inclusive ? ns >= afterNs : ns > afterNs) {
            return occ;
        }
    }
    return null;
}

/**
 * Returns the last occurrence of `rule` before `before` (strictly `<` by default,
 * or `<=` when `options.inclusive === true`), or `null` if no earlier occurrence exists.
 *
 * @param rule - A validated `RecurrenceRule`.
 * @param before - Reference timestamp (`Temporal.Instant` or `Temporal.ZonedDateTime`).
 * @param options - Optional `{ inclusive?: boolean }` (defaults to `false`).
 * @returns The previous `Temporal.ZonedDateTime` occurrence, or `null`.
 * @throws {TypeError} If `rule` or `before` has an invalid type.
 */
export function previousOccurrence(
    rule: RecurrenceRule,
    before: Temporal.ZonedDateTime | Temporal.Instant,
    options?: OccurrenceBoundaryOptions
): Temporal.ZonedDateTime | null {
    assertRecurrenceRule(rule);
    assertInstantOrZoned(before, "before");
    assertOptionsObject(options);
    const beforeNs = before.epochNanoseconds;
    const inclusive = options?.inclusive ?? false;
    assertBoolean(inclusive, "options.inclusive");
    const startNs = rule.dtstart.epochNanoseconds;
    if (inclusive ? beforeNs < startNs : beforeNs <= startNs) {
        return null;
    }

    const scanLast = (
        seekDate?: Temporal.PlainDate
    ): Temporal.ZonedDateTime | null => {
        let prev: Temporal.ZonedDateTime | null = null;
        for (const occ of iterateOccurrences(rule, seekDate, beforeNs)) {
            const ns = occ.epochNanoseconds;
            if (inclusive ? ns > beforeNs : ns >= beforeNs) {
                return prev;
            }
            prev = occ;
        }
        return prev;
    };

    if (rule.count === undefined) {
        const beforeDate = Temporal.Instant.fromEpochNanoseconds(beforeNs)
            .toZonedDateTimeISO(rule.dtstart.timeZoneId)
            .toPlainDate()
            .withCalendar("iso8601");
        const fast = scanLast(beforeDate.subtract({ days: 1 }));
        if (fast !== null) {
            return fast;
        }
    }
    return scanLast();
}

function parseRRuleUntil(raw: string, timeZone: string): Temporal.Instant {
    const utcMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(raw);
    if (utcMatch !== null) {
        const [, y, m, d, h, min, s] = utcMatch;
        return Temporal.PlainDateTime.from(
            {
                year: Number(y),
                month: Number(m),
                day: Number(d),
                hour: Number(h),
                minute: Number(min),
                second: Number(s),
            },
            { overflow: "reject" }
        )
            .toZonedDateTime("UTC")
            .toInstant();
    }
    const dateMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(raw);
    if (dateMatch !== null) {
        const [, y, m, d] = dateMatch;
        return Temporal.PlainDate.from(
            { year: Number(y), month: Number(m), day: Number(d) },
            { overflow: "reject" }
        )
            .add({ days: 1 })
            .toZonedDateTime(timeZone)
            .subtract({ nanoseconds: 1 })
            .toInstant();
    }
    throw new RangeError(
        `Invalid RRULE UNTIL value "${raw}". Expected YYYYMMDDTHHMMSSZ or YYYYMMDD.`
    );
}

/**
 * Parses a lightweight RFC 5545 `RRULE` string (with or without leading `"RRULE:"`)
 * into a validated {@link RecurrenceRule} anchored at `dtstart`.
 *
 * Supported properties: `FREQ`, `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY` (including
 * nth prefixes like `3TU` or `-1FR`), `BYMONTHDAY`, `BYMONTH`, and `WKST`.
 *
 * @param rrule - RFC 5545 `RRULE` string.
 * @param dtstart - Anchor `Temporal.ZonedDateTime`.
 * @param options - Optional `disambiguation` and `exdates`.
 * @returns A frozen `RecurrenceRule`.
 * @throws {TypeError} If `rrule` is not a string or `dtstart` is not a `Temporal.ZonedDateTime`.
 * @throws {RangeError} If the `RRULE` string is malformed or contains unsupported/invalid properties.
 * @example
 * ```ts
 * import { parseRRule } from "stellar-time/recurrence";
 *
 * const rule = parseRRule(
 *     "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR;COUNT=10",
 *     Temporal.ZonedDateTime.from("2026-06-01T09:00[America/New_York]")
 * );
 * ```
 */
export function parseRRule(
    rrule: string,
    dtstart: Temporal.ZonedDateTime,
    options?: ParseRRuleOptions
): RecurrenceRule {
    assertString(rrule, "rrule");
    assertZonedDateTime(dtstart, "dtstart");
    assertOptionsObject(options);

    const trimmed = rrule.trim().replace(/^RRULE:/i, "");
    if (trimmed.length === 0) {
        throw new RangeError("Expected a non-empty RRULE string.");
    }

    let frequency: RecurrenceFrequency | undefined;
    let interval: number | undefined;
    let count: number | undefined;
    let until: Temporal.Instant | undefined;
    let byWeekday: DayOfWeek[] | undefined;
    let nthWeekday: NthWeekdaySelector | undefined;
    let byMonthDay: number[] | undefined;
    let byMonth: number[] | undefined;
    let weekStartsOn: DayOfWeek | undefined;

    const seenKeys = new Set<string>();

    for (const part of trimmed.split(";")) {
        if (part.length === 0) {
            continue;
        }
        const eqIdx = part.indexOf("=");
        if (eqIdx <= 0 || eqIdx === part.length - 1) {
            throw new RangeError(`Malformed RRULE segment "${part}".`);
        }
        const key = part.slice(0, eqIdx).toUpperCase();
        const val = part.slice(eqIdx + 1);
        if (seenKeys.has(key)) {
            throw new RangeError(`Duplicate RRULE property "${key}".`);
        }
        seenKeys.add(key);

        if (key === "FREQ") {
            const lower = val.toLowerCase();
            if (!VALID_FREQUENCIES.has(lower)) {
                throw new RangeError(`Unsupported RRULE FREQ "${val}".`);
            }
            frequency = lower as RecurrenceFrequency;
        } else if (key === "INTERVAL") {
            if (!/^\d+$/.test(val)) {
                throw new RangeError(`Invalid RRULE INTERVAL "${val}".`);
            }
            interval = Number(val);
        } else if (key === "COUNT") {
            if (!/^\d+$/.test(val)) {
                throw new RangeError(`Invalid RRULE COUNT "${val}".`);
            }
            count = Number(val);
        } else if (key === "UNTIL") {
            until = parseRRuleUntil(val, dtstart.timeZoneId);
        } else if (key === "BYDAY") {
            const tokens = val.split(",");
            const nthMatch = /^(\+?[1-5]|-1)(MO|TU|WE|TH|FR|SA|SU)$/i.exec(
                tokens[0] ?? ""
            );
            if (tokens.length === 1 && nthMatch !== null) {
                const nth = Number(nthMatch[1]) as RecurrenceNth;
                const wd = RFC_WEEKDAY_TO_ISO[nthMatch[2]!.toUpperCase()]!;
                nthWeekday = { weekday: wd, nth };
            } else {
                byWeekday = tokens.map((tok) => {
                    const wd = RFC_WEEKDAY_TO_ISO[tok.toUpperCase()];
                    if (wd === undefined) {
                        throw new RangeError(
                            `Invalid RRULE BYDAY token "${tok}".`
                        );
                    }
                    return wd;
                });
            }
        } else if (key === "BYMONTHDAY") {
            byMonthDay = val.split(",").map((tok) => {
                if (!/^-?\d+$/.test(tok)) {
                    throw new RangeError(
                        `Invalid RRULE BYMONTHDAY token "${tok}".`
                    );
                }
                return Number(tok);
            });
        } else if (key === "BYMONTH") {
            byMonth = val.split(",").map((tok) => {
                if (!/^\d+$/.test(tok)) {
                    throw new RangeError(
                        `Invalid RRULE BYMONTH token "${tok}".`
                    );
                }
                return Number(tok);
            });
        } else if (key === "WKST") {
            const wd = RFC_WEEKDAY_TO_ISO[val.toUpperCase()];
            if (wd === undefined) {
                throw new RangeError(`Invalid RRULE WKST "${val}".`);
            }
            weekStartsOn = wd;
        } else {
            throw new RangeError(`Unsupported RRULE property "${key}".`);
        }
    }

    if (frequency === undefined) {
        throw new RangeError("RRULE is missing required FREQ property.");
    }

    return createRecurrenceRule({
        dtstart,
        frequency,
        ...(interval !== undefined ? { interval } : {}),
        ...(count !== undefined ? { count } : {}),
        ...(until !== undefined ? { until } : {}),
        ...(byWeekday !== undefined ? { byWeekday } : {}),
        ...(nthWeekday !== undefined ? { nthWeekday } : {}),
        ...(byMonthDay !== undefined ? { byMonthDay } : {}),
        ...(byMonth !== undefined ? { byMonth } : {}),
        ...(weekStartsOn !== undefined ? { weekStartsOn } : {}),
        ...(options?.disambiguation !== undefined
            ? { disambiguation: options.disambiguation }
            : {}),
        ...(options?.exdates !== undefined ? { exdates: options.exdates } : {}),
    });
}

function formatRRuleUntil(instant: Temporal.Instant): string {
    const z = instant.toZonedDateTimeISO("UTC");
    const pad2 = (n: number): string => String(n).padStart(2, "0");
    const pad4 = (n: number): string => String(n).padStart(4, "0");
    return `${pad4(z.year)}${pad2(z.month)}${pad2(z.day)}T${pad2(z.hour)}${pad2(z.minute)}${pad2(z.second)}Z`;
}

/**
 * Serializes a {@link RecurrenceRule} into an RFC 5545 `RRULE` string
 * (without the `"RRULE:"` prefix).
 *
 * @param rule - A validated `RecurrenceRule`.
 * @returns The RFC 5545 `RRULE` string (e.g., `"FREQ=MONTHLY;BYDAY=3TU;COUNT=6"`).
 * @throws {TypeError} If `rule` is not a valid `RecurrenceRule`.
 */
export function toRRule(rule: RecurrenceRule): string {
    assertRecurrenceRule(rule);
    const parts: string[] = [`FREQ=${rule.frequency.toUpperCase()}`];
    if (rule.interval !== 1) {
        parts.push(`INTERVAL=${rule.interval}`);
    }
    if (rule.byMonth !== undefined) {
        parts.push(`BYMONTH=${rule.byMonth.join(",")}`);
    }
    if (rule.byMonthDay !== undefined) {
        parts.push(`BYMONTHDAY=${rule.byMonthDay.join(",")}`);
    }
    if (rule.nthWeekday !== undefined) {
        parts.push(
            `BYDAY=${rule.nthWeekday.nth}${RFC_WEEKDAYS[rule.nthWeekday.weekday]}`
        );
    } else if (rule.byWeekday !== undefined) {
        parts.push(
            `BYDAY=${rule.byWeekday.map((d) => RFC_WEEKDAYS[d]).join(",")}`
        );
    }
    if (rule.count !== undefined) {
        parts.push(`COUNT=${rule.count}`);
    }
    if (rule.until !== undefined) {
        parts.push(`UNTIL=${formatRRuleUntil(rule.until)}`);
    }
    if (rule.weekStartsOn !== 1) {
        parts.push(`WKST=${RFC_WEEKDAYS[rule.weekStartsOn]}`);
    }
    return parts.join(";");
}
