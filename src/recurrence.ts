import type { DayOfWeek } from "./calendar.js";
import {
    completeYear,
    isRepresentableDay,
    nthWeekdayOfMonth,
} from "./internal/dates.js";
import { MAX_DAYS_IN_MONTH, MAX_NS, VALID_NTH } from "./internal/limits.js";
import {
    assertBoolean,
    assertDayOfWeek,
    assertDisambiguation,
    assertInstantOrZoned,
    assertNonEmptyArray,
    assertNotAfter,
    assertNumber,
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
 * `"reject"` checks both fold instants and the forward projection of a gap.
 * Earlier candidates outside a query use compatible projection for COUNT.
 */
export type RecurrenceDisambiguation =
    | "compatible"
    | "earlier"
    | "later"
    | "reject";

/**
 * Weekday ordinal within a month or year (`1`–`5`, or `-1` for last).
 */
export type RecurrenceNth = 1 | 2 | 3 | 4 | 5 | -1;

/**
 * Selector for an nth weekday (e.g., 3rd Tuesday or last Friday).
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
     * Positive safe integer interval between frequency periods. Defaults to `1`.
     */
    readonly interval?: number;
    /**
     * Positive safe integer limiting distinct projected instants before `exdates`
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
     * Nth weekday of the year for yearly rules without `byMonth`, otherwise of each month,
     * supported with `"monthly"` and `"yearly"` rules (cannot be combined with `byMonthDay` or `byWeekday`).
     */
    readonly nthWeekday?: NthWeekdaySelector;
    /**
     * RFC 5545 `BYSETPOS`: positions (`1..366`, or `-366..-1` from the end) kept
     * from each period's complete set of dates, before `dtstart`, `until`,
     * `count` and `exdates` apply. Requires `byWeekday`, `byMonthDay`, `byMonth`
     * or `nthWeekday`.
     */
    readonly bySetPosition?: readonly number[];
    /**
     * Excluded occurrence dates (`PlainDate` excludes the projected ISO day in `dtstart.timeZoneId`)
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
    readonly bySetPosition?: readonly number[];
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

interface ExdateLookup {
    readonly dates: ReadonlySet<string>;
    readonly instants: ReadonlySet<bigint>;
}

// Keys brand rules created here; values are built once per rule.
const recurrenceRules = new WeakMap<RecurrenceRule, ExdateLookup>();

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
    if (!Number.isSafeInteger(value) || value < 1) {
        throw new RangeError(
            `Expected ${name} to be a positive safe integer, received ${String(value)}.`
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
 * Selectors use ISO calendar fields. DTSTART is an inclusive lower bound,
 * not an extra occurrence. Yearly day selectors span all months by default.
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
    // Read each configuration field once, including accessor-backed options.
    const {
        dtstart,
        frequency,
        interval = 1,
        count,
        until: limit,
        byWeekday: weekdays,
        byMonthDay: monthDays,
        byMonth: months,
        nthWeekday: selector,
        bySetPosition: positions,
        disambiguation = "compatible",
        weekStartsOn = 1,
        exdates: exdateInput = [],
    } = options;
    assertZonedDateTime(dtstart, "options.dtstart");
    assertString(frequency, "options.frequency");
    if (!VALID_FREQUENCIES.has(frequency)) {
        throw new RangeError(
            `Invalid frequency "${String(frequency)}". Expected "daily", "weekly", "monthly", or "yearly".`
        );
    }

    assertPositiveInt(interval, "options.interval");

    if (count !== undefined && limit !== undefined) {
        throw new RangeError(
            "Cannot specify both options.count and options.until on the same recurrence rule."
        );
    }
    if (count !== undefined) {
        assertPositiveInt(count, "options.count");
    }
    let until: Temporal.Instant | undefined;
    if (limit !== undefined) {
        assertInstantOrZoned(limit, "options.until");
        until = Temporal.Instant.from(
            limit instanceof Temporal.Instant ? limit : limit.toInstant()
        );
    }

    let byWeekday: readonly DayOfWeek[] | undefined;
    if (weekdays !== undefined) {
        assertNonEmptyArray(weekdays, "options.byWeekday", "weekdays (1..7)");
        const unique = new Set<DayOfWeek>();
        for (let i = 0; i < weekdays.length; i++) {
            const d = weekdays[i];
            assertDayOfWeek(d, `options.byWeekday[${i}]`);
            unique.add(d);
        }
        byWeekday = Object.freeze([...unique].sort((a, b) => a - b));
    }

    let byMonthDay: readonly number[] | undefined;
    if (monthDays !== undefined) {
        assertNonEmptyArray(
            monthDays,
            "options.byMonthDay",
            "integers (-31..-1 or 1..31)"
        );
        const unique = new Set<number>();
        for (let i = 0; i < monthDays.length; i++) {
            const md = monthDays[i];
            assertNumber(md, `options.byMonthDay[${i}]`);
            if (!Number.isInteger(md) || md === 0 || md < -31 || md > 31) {
                throw new RangeError(
                    `Invalid options.byMonthDay[${i}] "${String(md)}". Expected an integer in -31..-1 or 1..31.`
                );
            }
            unique.add(md);
        }
        byMonthDay = Object.freeze([...unique]);
    }

    let byMonth: readonly number[] | undefined;
    if (months !== undefined) {
        assertNonEmptyArray(months, "options.byMonth", "months (1..12)");
        const unique = new Set<number>();
        for (let i = 0; i < months.length; i++) {
            const m = months[i];
            assertNumber(m, `options.byMonth[${i}]`);
            if (!Number.isInteger(m) || m < 1 || m > 12) {
                throw new RangeError(
                    `Invalid options.byMonth[${i}] "${String(m)}". Expected an integer between 1 and 12.`
                );
            }
            unique.add(m);
        }
        byMonth = Object.freeze([...unique].sort((a, b) => a - b));
    }

    let nthWeekday: NthWeekdaySelector | undefined;
    if (selector !== undefined) {
        if (
            typeof selector !== "object" ||
            selector === null ||
            Array.isArray(selector)
        ) {
            throw new TypeError("Expected options.nthWeekday to be an object.");
        }
        const { weekday, nth } = selector;
        assertDayOfWeek(weekday, "options.nthWeekday.weekday");
        assertNumber(nth, "options.nthWeekday.nth");
        if (!VALID_NTH.has(nth)) {
            throw new RangeError(
                "Expected options.nthWeekday.nth to be 1, 2, 3, 4, 5, or -1."
            );
        }
        nthWeekday = Object.freeze({
            weekday,
            nth,
        });
    }

    let bySetPosition: readonly number[] | undefined;
    if (positions !== undefined) {
        assertNonEmptyArray(
            positions,
            "options.bySetPosition",
            "integers (-366..-1 or 1..366)"
        );
        const unique = new Set<number>();
        for (let i = 0; i < positions.length; i++) {
            const position = positions[i];
            assertNumber(position, `options.bySetPosition[${i}]`);
            if (
                !Number.isInteger(position) ||
                position === 0 ||
                Math.abs(position) > 366
            ) {
                throw new RangeError(
                    `Invalid options.bySetPosition[${i}] "${String(position)}". Expected an integer in -366..-1 or 1..366.`
                );
            }
            unique.add(position);
        }
        bySetPosition = Object.freeze([...unique]);
        if (!byWeekday && !byMonthDay && !byMonth && !nthWeekday) {
            throw new RangeError(
                "options.bySetPosition requires byWeekday, byMonthDay, byMonth or nthWeekday."
            );
        }
    }

    // Validate cross-frequency selector compatibility
    if (
        nthWeekday !== undefined &&
        frequency !== "monthly" &&
        frequency !== "yearly"
    ) {
        throw new RangeError(
            `options.nthWeekday is only supported with "monthly" or "yearly" frequency (received "${frequency}").`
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
    if (byMonth !== undefined && byMonthDay !== undefined) {
        const hasValidPair = byMonth.some((m) => {
            const maxDay = MAX_DAYS_IN_MONTH[m]!;
            return byMonthDay.some((md) => Math.abs(md) <= maxDay);
        });
        if (!hasValidPair) {
            throw new RangeError(
                "No month in options.byMonth can ever contain any day in options.byMonthDay."
            );
        }
    }

    if (!Array.isArray(exdateInput)) {
        throw new TypeError("Expected options.exdates to be an array.");
    }
    const exdates = Object.freeze([...exdateInput]);
    for (let i = 0; i < exdates.length; i++) {
        const ex = exdates[i];
        if (!isPlainDate(ex) && !isZonedDateTime(ex)) {
            throw new TypeError(
                `Expected options.exdates[${i}] to be a Temporal.PlainDate or Temporal.ZonedDateTime.`
            );
        }
    }

    assertDisambiguation(disambiguation);

    assertDayOfWeek(weekStartsOn, "options.weekStartsOn");

    const rule: RecurrenceRule = Object.freeze({
        // Snapshot as the base class so derived occurrences never mix classes.
        dtstart: Temporal.ZonedDateTime.from(dtstart),
        frequency,
        interval,
        ...(count !== undefined ? { count } : {}),
        ...(until !== undefined ? { until } : {}),
        ...(byWeekday !== undefined ? { byWeekday } : {}),
        ...(byMonthDay !== undefined ? { byMonthDay } : {}),
        ...(byMonth !== undefined ? { byMonth } : {}),
        ...(nthWeekday !== undefined ? { nthWeekday } : {}),
        ...(bySetPosition !== undefined ? { bySetPosition } : {}),
        exdates,
        disambiguation,
        weekStartsOn,
    });
    recurrenceRules.set(rule, buildExdateLookup(exdates));
    return rule;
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
    const first = new Temporal.PlainDate(year, month, 1);
    const days: number[] = [];
    for (const weekday of weekdays) {
        let day = 1 + ((weekday - first.dayOfWeek + 7) % 7);
        for (; day <= first.daysInMonth; day += 7) days.push(day);
    }
    return days
        .sort((a, b) => a - b)
        .map((day) => new Temporal.PlainDate(year, month, day));
}

// BYSETPOS picks from a period's complete, ascending set of dates.
function selectPositions(
    dates: Temporal.PlainDate[],
    positions: readonly number[] | undefined
): Temporal.PlainDate[] {
    if (!positions) return dates;
    const indices = new Set(
        positions.map((p) => (p > 0 ? p - 1 : dates.length + p))
    );
    return dates.filter((_, i) => indices.has(i));
}

function resolveMonthCandidates(
    year: number,
    month: number,
    rule: RecurrenceRule,
    defaultDay: number
): Temporal.PlainDate[] {
    if (rule.nthWeekday !== undefined) {
        const d = nthWeekdayOfMonth(
            year,
            month,
            rule.nthWeekday.weekday,
            rule.nthWeekday.nth
        );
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

const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const CYCLE = { daily: 146_097, weekly: 20_871, monthly: 4800, yearly: 400 };

// A stride visits cycle / gcd(cycle, stride) distinct Gregorian residues.
function cycleLength(rule: RecurrenceRule): number {
    const cycle = CYCLE[rule.frequency];
    let a = cycle;
    let b = rule.interval % cycle;
    while (b !== 0) {
        [a, b] = [b, a % b];
    }
    return cycle / a;
}

function calendarCandidates(
    rule: RecurrenceRule,
    start: Temporal.PlainDate,
    offset: number
): Temporal.PlainDate[] {
    const yearly = rule.frequency === "yearly";
    const monthIndex = start.month - 1 + offset;
    const year = start.year + (yearly ? offset : Math.floor(monthIndex / 12));
    // Expand the partial extreme years in an equivalent complete Gregorian
    // year, then restore only representable month/day pairs.
    const safeYear = completeYear(year);
    let dates: Temporal.PlainDate[] = [];
    if (!yearly) {
        const month = (monthIndex % 12) + 1;
        if (!rule.byMonth || rule.byMonth.includes(month))
            dates = resolveMonthCandidates(safeYear, month, rule, start.day);
    } else if (rule.nthWeekday && !rule.byMonth) {
        const { nth, weekday } = rule.nthWeekday;
        const last = nth === -1;
        const edge = last
            ? new Temporal.PlainDate(safeYear, 12, 31)
            : new Temporal.PlainDate(safeYear, 1, 1);
        const days = last
            ? -((edge.dayOfWeek - weekday + 7) % 7)
            : ((weekday - edge.dayOfWeek + 7) % 7) + 7 * (nth - 1);
        dates = [edge.add({ days })];
    } else {
        const months =
            rule.byMonth ??
            (rule.byMonthDay || rule.byWeekday ? ALL_MONTHS : [start.month]);
        for (const month of months)
            dates.push(
                ...resolveMonthCandidates(safeYear, month, rule, start.day)
            );
    }
    dates = selectPositions(dates, rule.bySetPosition);
    if (year === safeYear) return dates;
    return dates
        .filter((d) => isRepresentableDay(year, d.month, d.day))
        .map((d) => new Temporal.PlainDate(year, d.month, d.day));
}

function matchesFilters(
    date: Temporal.PlainDate,
    rule: RecurrenceRule,
    weekdays: readonly DayOfWeek[] | undefined
): boolean {
    return (
        (!rule.byMonth || rule.byMonth.includes(date.month)) &&
        (!weekdays || weekdays.includes(date.dayOfWeek as DayOfWeek)) &&
        (!rule.byMonthDay || matchesMonthDay(date, rule.byMonthDay))
    );
}

// BYSETPOS ranks the whole week, including days before DTSTART or outside
// Temporal's range. `days` is a representable day of that week, counted from
// DTSTART. The week is built 400 years nearer year zero, then mapped back.
function weekSet(
    rule: RecurrenceRule,
    start: Temporal.PlainDate,
    days: number
): Temporal.PlainDate[] {
    const anchor = start.add({ days });
    const shift = anchor.year > 0 ? -400 : 400;
    const moved = anchor.with({ year: anchor.year + shift });
    const first = moved.subtract({
        days: (moved.dayOfWeek - rule.weekStartsOn + 7) % 7,
    });
    const weekdays = rule.byWeekday ?? [start.dayOfWeek as DayOfWeek];
    const week = Array.from({ length: 7 }, (_, i) =>
        first.add({ days: i })
    ).filter((date) => matchesFilters(date, rule, weekdays));
    return selectPositions(week, rule.bySetPosition)
        .filter((d) => isRepresentableDay(d.year - shift, d.month, d.day))
        .map((d) => new Temporal.PlainDate(d.year - shift, d.month, d.day));
}

function* candidateDates(
    rule: RecurrenceRule,
    start: Temporal.PlainDate,
    lower: Temporal.PlainDate,
    upper: Temporal.PlainDate,
    reverse: boolean
): Generator<Temporal.PlainDate, void, undefined> {
    const { frequency, interval } = rule;
    const weekly = frequency === "weekly";
    const weekOffset = weekly
        ? (start.dayOfWeek - rule.weekStartsOn + 7) % 7
        : 0;
    const offsets = weekly
        ? (rule.byWeekday ?? [start.dayOfWeek])
              .map((d) => ((d - rule.weekStartsOn + 7) % 7) - weekOffset)
              .sort((a, b) => a - b)
        : [0];
    if (reverse) offsets.reverse();
    const maxDays = start.until(upper).days;
    const period = (date: Temporal.PlainDate): number => {
        const years = date.year - start.year;
        if (frequency === "yearly") return years;
        if (frequency === "monthly")
            return years * 12 + date.month - start.month;
        const days = start.until(date).days;
        return weekly ? Math.floor((days + weekOffset) / 7) : days;
    };
    // Bound the index before multiplying: even MAX_SAFE_INTEGER strides
    // cannot produce an unsafe offset or overflow a Temporal addition.
    const first = Math.max(0, Math.floor(period(lower) / interval));
    const last = Math.floor(period(upper) / interval);
    const limit = cycleLength(rule);
    let empty = 0;
    for (
        let i = reverse ? last : first;
        i >= first && i <= last;
        i += reverse ? -1 : 1
    ) {
        const offset = i * interval;
        let dates: Temporal.PlainDate[];
        if (weekly && rule.bySetPosition) {
            const weekStart = offset * 7 - weekOffset;
            dates = weekSet(
                rule,
                start,
                Math.min(Math.max(weekStart, 0), maxDays)
            ).filter((d) => Temporal.PlainDate.compare(d, start) >= 0);
            if (reverse) dates.reverse();
        } else if (frequency === "daily" || weekly) {
            dates = [];
            for (const relative of offsets) {
                const days = offset * (weekly ? 7 : 1) + relative;
                if (days < 0 || days > maxDays) continue;
                const date = days === 0 ? start : start.add({ days });
                if (
                    !matchesFilters(
                        date,
                        rule,
                        weekly ? undefined : rule.byWeekday
                    )
                )
                    continue;
                dates.push(date);
            }
            // A daily period holds one date.
            dates = selectPositions(dates, rule.bySetPosition);
        } else {
            dates = calendarCandidates(rule, start, offset);
            if (reverse) dates.reverse();
        }
        // The initial period can be clipped by DTSTART or the query.
        if (dates.length || i === (reverse ? last : first)) empty = 0;
        else if (++empty >= limit) return;
        for (const date of dates) {
            if (
                Temporal.PlainDate.compare(date, lower) >= 0 &&
                Temporal.PlainDate.compare(date, upper) <= 0
            )
                yield date;
        }
    }
}

function buildExdateLookup(exdates: RecurrenceRule["exdates"]): ExdateLookup {
    const dates = new Set<string>();
    const instants = new Set<bigint>();
    for (const ex of exdates) {
        if (isPlainDate(ex)) {
            dates.add(ex.withCalendar("iso8601").toString());
        } else {
            instants.add(ex.epochNanoseconds);
        }
    }
    return { dates, instants };
}

// Every Temporal offset has magnitude below one day. UTC +/- one civil
// date therefore bounds both projections, including date-line changes.
function queryDate(ns: bigint, direction: 1 | -1): Temporal.PlainDate {
    if (ns === MAX_NS && direction === 1)
        return new Temporal.PlainDate(275760, 9, 13);
    const date = new Temporal.Instant(ns)
        .toZonedDateTimeISO("UTC")
        .toPlainDate();
    return date.add({ days: direction });
}

function projectDate(
    rule: RecurrenceRule,
    wall: Temporal.PlainDateTime,
    lower: bigint,
    upper: bigint
): { value: Temporal.ZonedDateTime; rejection: RangeError | undefined } | null {
    const { dtstart, disambiguation } = rule;
    const tz = dtstart.timeZoneId;
    let projected: Temporal.ZonedDateTime;
    let rejection: RangeError | undefined;
    try {
        projected = wall.toZonedDateTime(tz, { disambiguation });
    } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        // A valid final civil date can project past the last instant.
        if (wall.year === 275760 && wall.month === 9 && wall.day >= 12)
            return null;
        if (disambiguation !== "reject") throw error;
        projected = wall.toZonedDateTime(tz);
        const later = wall.toZonedDateTime(tz, {
            disambiguation: "later",
        }).epochNanoseconds;
        if (
            (projected.epochNanoseconds >= lower &&
                projected.epochNanoseconds <= upper) ||
            (later >= lower && later <= upper)
        ) {
            rejection = new RangeError(
                `Recurrence encounters a skipped or ambiguous wall time ${wall.toString()} in ${tz}.`
            );
        }
    }
    return {
        value:
            dtstart.calendarId === "iso8601"
                ? projected
                : projected.withCalendar(dtstart.calendarId),
        rejection,
    };
}

function* iterateOccurrences(
    rule: RecurrenceRule,
    lowerNs = rule.dtstart.epochNanoseconds,
    upperNs = MAX_NS,
    findPrevious = false
): Generator<Temporal.ZonedDateTime, void, undefined> {
    const { dtstart, count } = rule;
    const reverse = findPrevious && count === undefined;
    if (rule.until && rule.until.epochNanoseconds < upperNs)
        upperNs = rule.until.epochNanoseconds;
    if (lowerNs < dtstart.epochNanoseconds) lowerNs = dtstart.epochNanoseconds;
    if (lowerNs > upperNs) return;
    const start = dtstart.toPlainDate().withCalendar("iso8601");
    const time = dtstart.toPlainTime();
    const seek = count === undefined ? queryDate(lowerNs, -1) : start;
    const lower = Temporal.PlainDate.compare(seek, start) < 0 ? start : seek;
    const upper = queryDate(upperNs, 1);
    const ex = recurrenceRules.get(rule)!;
    let generated = 0;
    let previous: bigint | undefined;
    let pending: RangeError | undefined;
    for (const date of candidateDates(rule, start, lower, upper, reverse)) {
        const projection = date.equals(start)
            ? { value: dtstart, rejection: undefined }
            : projectDate(rule, date.toPlainDateTime(time), lowerNs, upperNs);
        if (!projection) continue;
        const { value: zdt, rejection } = projection;
        // A counted previous search must scan forward. Only a rejection
        // closer than the last visible occurrence affects that search.
        if (rejection) {
            if (reverse || !findPrevious) throw rejection;
            pending = rejection;
        }
        const ns = zdt.epochNanoseconds;
        if (ns < dtstart.epochNanoseconds || ns === previous) continue;
        if (reverse ? ns < lowerNs : ns > upperNs) break;
        // At one wall time per date, a skipped date can collapse adjacent
        // candidates. Count each instant once, before applying EXDATE.
        previous = ns;
        generated++;
        if (
            !rejection &&
            ns >= lowerNs &&
            ns <= upperNs &&
            !ex.instants.has(ns) &&
            !(
                ex.dates.size &&
                ex.dates.has(
                    zdt.toPlainDate().withCalendar("iso8601").toString()
                )
            )
        ) {
            pending = undefined;
            yield zdt;
        }
        if (generated === count) break;
    }
    if (pending) throw pending;
}

/**
 * Lazily yields all occurrences generated by `rule` in chronological order,
 * respecting `count`, `until`, `exdates` (per RFC 5545 §3.8.5.1), and DST
 * `disambiguation`.
 *
 * Distinct instants count once, even across skipped dates. Expansion stops
 * at Temporal's limit or after an empty Gregorian stride cycle. Work is
 * linear in periods visited plus exclusions, with one period buffered.
 *
 * @param rule - A validated `RecurrenceRule`.
 * @returns A lazy generator in the anchor's time zone and calendar.
 * @throws {TypeError} If `rule` is not a valid `RecurrenceRule`.
 * @throws {RangeError} If `rule.disambiguation === "reject"` encounters a DST gap or fold.
 * @example
 * ```ts
 * import { occurrences, parseRRule } from "stellar-time/recurrence";
 * const start = Temporal.ZonedDateTime.from("2026-01-01T09:00[UTC]");
 * const dates = [...occurrences(parseRRule("FREQ=YEARLY;BYDAY=-1FR;COUNT=2", start))];
 * ```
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
 * @returns A lazy generator of distinct occurrences. Without COUNT the
 * search seeks directly to the first relevant period; COUNT scans from DTSTART.
 * @throws {TypeError} If `rule`, `start`, `end` or the options are invalid.
 * @throws {RangeError} If `start > end` or iteration encounters a rejected projection in range.
 * @example
 * ```ts
 * import { occurrencesBetween, parseRRule } from "stellar-time/recurrence";
 * const start = Temporal.ZonedDateTime.from("2026-01-01T09:00[UTC]");
 * const rule = parseRRule("FREQ=DAILY", start);
 * const days = [...occurrencesBetween(rule, start, start.add({ days: 2 }))];
 * ```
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
    assertNotAfter(startNs > endNs);
    const { inclusive = true } = options ?? {};
    assertBoolean(inclusive, "options.inclusive");
    return iterateOccurrences(rule, startNs, inclusive ? endNs : endNs - 1n);
}

/**
 * Returns the first occurrence of `rule` after `after` (strictly `>` by default,
 * or `>=` when `options.inclusive === true`), or `null` if no future occurrence exists.
 *
 * @param rule - A validated `RecurrenceRule`.
 * @param after - Reference timestamp (`Temporal.Instant` or `Temporal.ZonedDateTime`).
 * @param options - Optional `{ inclusive?: boolean }` (defaults to `false`).
 * @returns The next `Temporal.ZonedDateTime` occurrence, or `null`.
 * @throws {TypeError} If `rule`, `after` or the options are invalid.
 * @throws {RangeError} If the search encounters a rejected projection.
 * @example
 * ```ts
 * import { nextOccurrence, parseRRule } from "stellar-time/recurrence";
 * const start = Temporal.ZonedDateTime.from("2026-01-01T09:00[UTC]");
 * const next = nextOccurrence(parseRRule("FREQ=WEEKLY", start), start);
 * ```
 */
export function nextOccurrence(
    rule: RecurrenceRule,
    after: Temporal.ZonedDateTime | Temporal.Instant,
    options?: OccurrenceBoundaryOptions
): Temporal.ZonedDateTime | null {
    assertRecurrenceRule(rule);
    assertInstantOrZoned(after, "after");
    assertOptionsObject(options);
    const { inclusive = false } = options ?? {};
    assertBoolean(inclusive, "options.inclusive");
    const lower = after.epochNanoseconds + (inclusive ? 0n : 1n);
    return iterateOccurrences(rule, lower).next().value ?? null;
}

/**
 * Returns the last occurrence of `rule` before `before` (strictly `<` by default,
 * or `<=` when `options.inclusive === true`), or `null` if no earlier occurrence exists.
 * Searches backwards from the bound unless COUNT requires scanning from DTSTART.
 *
 * @param rule - A validated `RecurrenceRule`.
 * @param before - Reference timestamp (`Temporal.Instant` or `Temporal.ZonedDateTime`).
 * @param options - Optional `{ inclusive?: boolean }` (defaults to `false`).
 * @returns The previous `Temporal.ZonedDateTime` occurrence, or `null`.
 * @throws {TypeError} If `rule`, `before` or the options are invalid.
 * @throws {RangeError} If the search encounters a rejected projection.
 * @example
 * ```ts
 * import { previousOccurrence, parseRRule } from "stellar-time/recurrence";
 * const start = Temporal.ZonedDateTime.from("2026-01-01T09:00[UTC]");
 * const last = previousOccurrence(parseRRule("FREQ=MONTHLY", start), start.add({ years: 1 }));
 * ```
 */
export function previousOccurrence(
    rule: RecurrenceRule,
    before: Temporal.ZonedDateTime | Temporal.Instant,
    options?: OccurrenceBoundaryOptions
): Temporal.ZonedDateTime | null {
    assertRecurrenceRule(rule);
    assertInstantOrZoned(before, "before");
    assertOptionsObject(options);
    const { inclusive = false } = options ?? {};
    assertBoolean(inclusive, "options.inclusive");
    const upper = before.epochNanoseconds - (inclusive ? 0n : 1n);
    const reverse = rule.count === undefined;
    let result: Temporal.ZonedDateTime | null = null;
    for (const occurrence of iterateOccurrences(
        rule,
        rule.dtstart.epochNanoseconds,
        upper,
        true
    )) {
        if (reverse) return occurrence;
        result = occurrence;
    }
    return result;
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
 * nth prefixes like `3TU` or `-1FR`), `BYMONTHDAY`, `BYMONTH`, `BYSETPOS`, and
 * `WKST`.
 * UNTIL accepts basic UTC seconds or a local date (inclusive end of day).
 * One ordinal BYDAY (`1`–`5`, `-1`) is supported. Weekly BYMONTHDAY
 * filtering and Temporal gap/fold projection are extensions.
 *
 * @param rrule - RFC 5545 `RRULE` string.
 * @param dtstart - Anchor `Temporal.ZonedDateTime`.
 * @param options - Optional `disambiguation` and `exdates`.
 * @returns A frozen `RecurrenceRule`.
 * @throws {TypeError} If `rrule`, `dtstart` or the options have invalid types.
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

    const trimmed = rrule.replace(/^RRULE:/i, "");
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
    let bySetPosition: number[] | undefined;
    let weekStartsOn: DayOfWeek | undefined;

    const seenKeys = new Set<string>();

    for (const part of trimmed.split(";")) {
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
                if (!/^[+-]?\d{1,2}$/.test(tok)) {
                    throw new RangeError(
                        `Invalid RRULE BYMONTHDAY token "${tok}".`
                    );
                }
                return Number(tok);
            });
        } else if (key === "BYMONTH") {
            byMonth = val.split(",").map((tok) => {
                if (!/^\d{1,2}$/.test(tok)) {
                    throw new RangeError(
                        `Invalid RRULE BYMONTH token "${tok}".`
                    );
                }
                return Number(tok);
            });
        } else if (key === "BYSETPOS") {
            bySetPosition = val.split(",").map((tok) => {
                if (!/^[+-]?\d{1,3}$/.test(tok)) {
                    throw new RangeError(
                        `Invalid RRULE BYSETPOS token "${tok}".`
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

    const { disambiguation, exdates } = options ?? {};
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
        ...(bySetPosition !== undefined ? { bySetPosition } : {}),
        ...(weekStartsOn !== undefined ? { weekStartsOn } : {}),
        ...(disambiguation !== undefined ? { disambiguation } : {}),
        ...(exdates !== undefined ? { exdates } : {}),
    });
}

function formatRRuleUntil(instant: Temporal.Instant, zone: string): string {
    if (instant.epochNanoseconds % 1_000_000_000n !== 0n) {
        const date = instant
            .toZonedDateTimeISO(zone)
            .toPlainDate()
            .toString()
            .replaceAll("-", "");
        if (/^\d{8}$/.test(date) && parseRRuleUntil(date, zone).equals(instant))
            return date;
        throw new RangeError(
            "RRULE UNTIL requires whole seconds or an exact local end of day."
        );
    }
    const z = instant.toZonedDateTimeISO("UTC");
    if (z.year < 0 || z.year > 9999)
        throw new RangeError("RRULE UNTIL requires a four-digit UTC year.");
    const pad2 = (n: number): string => String(n).padStart(2, "0");
    const pad4 = (n: number): string => String(n).padStart(4, "0");
    return `${pad4(z.year)}${pad2(z.month)}${pad2(z.day)}T${pad2(z.hour)}${pad2(z.minute)}${pad2(z.second)}Z`;
}

/**
 * Serializes a {@link RecurrenceRule} into an RFC 5545 `RRULE` string
 * (without the `"RRULE:"` prefix). Supply DTSTART, EXDATE and disambiguation
 * separately when parsing. Exact local end-of-day bounds use date-only UNTIL.
 *
 * @param rule - A validated `RecurrenceRule`.
 * @returns The RFC 5545 `RRULE` string (e.g., `"FREQ=MONTHLY;BYDAY=3TU;COUNT=6"`).
 * @throws {TypeError} If `rule` is not a valid `RecurrenceRule`.
 * @throws {RangeError} If UNTIL cannot be represented by a four-digit
 * local date or whole-second UTC timestamp without precision loss.
 * @example
 * ```ts
 * import { parseRRule, toRRule } from "stellar-time/recurrence";
 * const start = Temporal.ZonedDateTime.from("2026-01-01T09:00[UTC]");
 * const text = toRRule(parseRRule("FREQ=YEARLY;BYDAY=1MO", start));
 * ```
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
    if (rule.bySetPosition !== undefined) {
        parts.push(`BYSETPOS=${rule.bySetPosition.join(",")}`);
    }
    if (rule.count !== undefined) {
        parts.push(`COUNT=${rule.count}`);
    }
    if (rule.until !== undefined) {
        parts.push(
            `UNTIL=${formatRRuleUntil(rule.until, rule.dtstart.timeZoneId)}`
        );
    }
    if (rule.weekStartsOn !== 1) {
        parts.push(`WKST=${RFC_WEEKDAYS[rule.weekStartsOn]}`);
    }
    return parts.join(";");
}
