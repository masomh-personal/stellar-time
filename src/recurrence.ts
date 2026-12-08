import {
    assertDayOfWeek,
    assertInstantOrZoned,
    assertString,
    assertZonedDateTime,
    isPlainDate,
    isZonedDateTime,
    type DayOfWeek,
} from "./internal/validation.js";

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
     * Maximum number of occurrences to generate (mutually exclusive with `until`).
     */
    readonly count?: number;
    /**
     * Inclusive upper bound for generated occurrences (mutually exclusive with `count`).
     */
    readonly until?: Temporal.ZonedDateTime | Temporal.Instant;
    /**
     * ISO weekdays (`1` = Mon ... `7` = Sun), used with `"weekly"` rules.
     */
    readonly byWeekday?: readonly DayOfWeek[];
    /**
     * Days of the month (`1..31` or `-31..-1` from month end), used with `"monthly"` or `"yearly"` rules.
     */
    readonly byMonthDay?: readonly number[];
    /**
     * Calendar months (`1..12`), used with `"yearly"` rules.
     */
    readonly byMonth?: readonly number[];
    /**
     * Nth weekday of a month (e.g., `{ weekday: 2, nth: 3 }` for 3rd Tuesday),
     * used with `"monthly"` or `"yearly"` rules.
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
     * Whether boundary endpoints are inclusive.
     * Defaults to `true` for `occurrencesBetween` and `false` for `nextOccurrence` / `previousOccurrence`.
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
        !isZonedDateTime((rule as RecurrenceRule).dtstart) ||
        !VALID_FREQUENCIES.has((rule as RecurrenceRule).frequency)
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
    if (typeof options !== "object" || options === null) {
        throw new TypeError("Expected options to be an object.");
    }
    assertZonedDateTime(options.dtstart, "options.dtstart");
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
    if (!VALID_DISAMBIGUATION.has(disambiguation)) {
        throw new RangeError(
            `Invalid disambiguation "${String(disambiguation)}". Expected "compatible", "earlier", "later", or "reject".`
        );
    }

    const weekStartsOn = options.weekStartsOn ?? 1;
    assertDayOfWeek(weekStartsOn, "options.weekStartsOn");

    return Object.freeze({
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

function* candidateDates(rule: RecurrenceRule): Generator<Temporal.PlainDate> {
    const startDate = rule.dtstart.toPlainDate();

    if (rule.frequency === "daily") {
        let cursor = startDate;
        for (;;) {
            yield cursor;
            cursor = cursor.add({ days: rule.interval });
        }
    }

    if (rule.frequency === "weekly") {
        const weekdays = rule.byWeekday ?? [startDate.dayOfWeek as DayOfWeek];
        // Align to start of dtstart's week using weekStartsOn
        const diffToWeekStart =
            (startDate.dayOfWeek - rule.weekStartsOn + 7) % 7;
        let weekStart = startDate.subtract({ days: diffToWeekStart });
        // Order weekdays relative to weekStartsOn
        const orderedOffsets = weekdays
            .map((d) => (d - rule.weekStartsOn + 7) % 7)
            .sort((a, b) => a - b);

        for (;;) {
            for (const offset of orderedOffsets) {
                const candidate = weekStart.add({ days: offset });
                if (Temporal.PlainDate.compare(candidate, startDate) >= 0) {
                    yield candidate;
                }
            }
            weekStart = weekStart.add({ weeks: rule.interval });
        }
    }

    if (rule.frequency === "monthly") {
        let ym = startDate.toPlainYearMonth();
        const monthDays = rule.byMonthDay ?? [startDate.day];
        for (;;) {
            const dates =
                rule.nthWeekday !== undefined
                    ? (() => {
                          const d = resolveNthWeekdayInMonth(
                              ym.year,
                              ym.month,
                              rule.nthWeekday
                          );
                          return d !== null ? [d] : [];
                      })()
                    : resolveMonthDays(ym.year, ym.month, monthDays);
            for (const candidate of dates) {
                if (Temporal.PlainDate.compare(candidate, startDate) >= 0) {
                    yield candidate;
                }
            }
            ym = ym.add({ months: rule.interval });
        }
    }

    // yearly
    let year = startDate.year;
    const months = rule.byMonth ?? [startDate.month];
    const monthDays = rule.byMonthDay ?? [startDate.day];
    for (;;) {
        for (const month of months) {
            const dates =
                rule.nthWeekday !== undefined
                    ? (() => {
                          const d = resolveNthWeekdayInMonth(
                              year,
                              month,
                              rule.nthWeekday
                          );
                          return d !== null ? [d] : [];
                      })()
                    : resolveMonthDays(year, month, monthDays);
            for (const candidate of dates) {
                if (Temporal.PlainDate.compare(candidate, startDate) >= 0) {
                    yield candidate;
                }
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
            dates.add(ex.toString());
        } else {
            instants.add(ex.epochNanoseconds);
        }
    }
    return { dates, instants };
}

/**
 * Lazily yields all occurrences generated by `rule` in chronological order,
 * respecting `count`, `until`, `exdates`, and DST `disambiguation`.
 *
 * Note: For unbounded rules (no `count` and no `until`), this generator is
 * infinite—consume it with `break`, `occurrencesBetween`, or `nextOccurrence`.
 *
 * @param rule - A validated `RecurrenceRule`.
 * @yields Each `Temporal.ZonedDateTime` occurrence in `rule.dtstart.timeZoneId`.
 * @throws {TypeError} If `rule` is not a valid `RecurrenceRule`.
 * @throws {RangeError} If `rule.disambiguation === "reject"` encounters a DST gap or fold.
 */
export function* occurrences(
    rule: RecurrenceRule
): Generator<Temporal.ZonedDateTime> {
    assertRecurrenceRule(rule);
    const tz = rule.dtstart.timeZoneId;
    const plainTime = rule.dtstart.toPlainTime();
    const startNs = rule.dtstart.epochNanoseconds;
    const untilNs = rule.until?.epochNanoseconds;
    const ex = buildExdateLookup(rule);
    let yielded = 0;

    for (const date of candidateDates(rule)) {
        const zdt = date.toPlainDateTime(plainTime).toZonedDateTime(tz, {
            disambiguation: rule.disambiguation,
        });
        const ns = zdt.epochNanoseconds;
        if (ns < startNs) {
            continue;
        }
        if (untilNs !== undefined && ns > untilNs) {
            return;
        }
        if (ex.dates.has(date.toString()) || ex.instants.has(ns)) {
            continue;
        }
        yield zdt;
        yielded++;
        if (rule.count !== undefined && yielded >= rule.count) {
            return;
        }
    }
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
export function* occurrencesBetween(
    rule: RecurrenceRule,
    start: Temporal.ZonedDateTime | Temporal.Instant,
    end: Temporal.ZonedDateTime | Temporal.Instant,
    options?: OccurrenceBoundaryOptions
): Generator<Temporal.ZonedDateTime> {
    assertRecurrenceRule(rule);
    assertInstantOrZoned(start, "start");
    assertInstantOrZoned(end, "end");
    const startNs = start.epochNanoseconds;
    const endNs = end.epochNanoseconds;
    if (startNs > endNs) {
        throw new RangeError("Expected start to be less than or equal to end.");
    }
    const inclusive = options?.inclusive ?? true;

    for (const occ of occurrences(rule)) {
        const ns = occ.epochNanoseconds;
        if (inclusive ? ns > endNs : ns >= endNs) {
            return;
        }
        if (ns >= startNs) {
            yield occ;
        }
    }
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
    const afterNs = after.epochNanoseconds;
    const inclusive = options?.inclusive ?? false;

    for (const occ of occurrences(rule)) {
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
    const beforeNs = before.epochNanoseconds;
    const inclusive = options?.inclusive ?? false;
    let prev: Temporal.ZonedDateTime | null = null;

    for (const occ of occurrences(rule)) {
        const ns = occ.epochNanoseconds;
        if (inclusive ? ns > beforeNs : ns >= beforeNs) {
            return prev;
        }
        prev = occ;
    }
    return prev;
}

function parseRRuleUntil(raw: string): Temporal.Instant {
    const utcMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(raw);
    if (utcMatch !== null) {
        const [, y, m, d, h, min, s] = utcMatch;
        return Temporal.Instant.from(`${y}-${m}-${d}T${h}:${min}:${s}Z`);
    }
    const dateMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(raw);
    if (dateMatch !== null) {
        const [, y, m, d] = dateMatch;
        return Temporal.Instant.from(`${y}-${m}-${d}T23:59:59Z`);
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
            until = parseRRuleUntil(val);
        } else if (key === "BYDAY") {
            const tokens = val.split(",");
            const nthMatch = /^(-?[1-5])(MO|TU|WE|TH|FR|SA|SU)$/i.exec(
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
