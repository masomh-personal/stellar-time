import { getOrCreateCached } from "./internal/cache.js";
import {
    type FormatterCache,
    monthName,
    weekdayName,
    zoneName,
} from "./internal/names.js";
import {
    hasToken,
    TOKEN_PATTERN,
    validateBrackets,
} from "./internal/pattern.js";
import {
    assertBoolean,
    assertOptionsObject,
    assertNotAfter,
    assertNumber,
    assertPlainDate,
    assertString,
    assertValidTimeZone,
    isInstant,
    isPlainDate,
    isPlainDateTime,
    isPlainTime,
    isPlainYearMonth,
    isZonedDateTime,
} from "./internal/validation.js";

/**
 * Union of `Temporal` types accepted by {@link format}.
 */
export type FormattableTemporal =
    | Temporal.PlainDate
    | Temporal.PlainTime
    | Temporal.PlainDateTime
    | Temporal.ZonedDateTime
    | Temporal.Instant
    | Temporal.PlainYearMonth;

/**
 * Options for {@link format}.
 */
export interface FormatOptions {
    /**
     * BCP 47 locale tag for localized month, weekday, and time zone names. Defaults to `"en-US"`.
     * The value's calendar overrides any locale calendar extension.
     */
    readonly locale?: string;
    /**
     * IANA time zone identifier. Required when formatting a `Temporal.Instant`;
     * optional for `Temporal.ZonedDateTime` (converts to the specified zone before formatting).
     * Validated but ignored for plain values.
     */
    readonly timeZone?: string;
    /**
     * Throw on any unescaped letter that is not a token, such as `yyyy`, and on
     * runs such as `DDD`. Defaults to `false`, which prints them unchanged.
     * Note that `dd` is a valid token (the narrow weekday), not the day.
     */
    readonly strict?: boolean;
}

const intlFormatCache: FormatterCache = new Map();

function pad(n: number, width: number): string {
    return String(n).padStart(width, "0");
}

function formatYear4(year: number): string {
    if (year < 0) {
        return `-${String(Math.abs(year)).padStart(4, "0")}`;
    }
    return String(year).padStart(4, "0");
}

type Dated =
    | Temporal.PlainDate
    | Temporal.PlainDateTime
    | Temporal.ZonedDateTime;
type Timed =
    | Temporal.PlainTime
    | Temporal.PlainDateTime
    | Temporal.ZonedDateTime;

interface NameContext {
    readonly locale: string;
    /** Whether the pattern puts a day number next to the month name. */
    readonly withDay: () => boolean;
}

type Tokens<T> = Readonly<
    Record<string, (value: T, context: NameContext) => string>
>;

function toPlainDate(value: Dated): Temporal.PlainDate {
    return isPlainDate(value) ? value : value.toPlainDate();
}

function monthSource(
    value: Dated | Temporal.PlainYearMonth
): number | Temporal.PlainDate {
    if (value.calendarId === "iso8601") return value.month;
    if (isPlainYearMonth(value)) return value.toPlainDate({ day: 1 });
    return toPlainDate(value);
}

function localizedMonth(
    value: Dated | Temporal.PlainYearMonth,
    { locale, withDay }: NameContext,
    style: "long" | "short"
): string {
    const source = monthSource(value);
    return monthName(
        intlFormatCache,
        source,
        locale,
        style,
        withDay() ? "day" : undefined
    );
}

const MONTH_TOKENS: Tokens<Dated | Temporal.PlainYearMonth> = {
    YYYY: (d) => formatYear4(d.year),
    YY: (d) => pad(Math.abs(d.year) % 100, 2),
    MMMM: (d, context) => localizedMonth(d, context, "long"),
    MMM: (d, context) => localizedMonth(d, context, "short"),
    MM: (d) => pad(d.month, 2),
    M: (d) => String(d.month),
};

const DAY_TOKENS: Tokens<Dated> = {
    DD: (d) => pad(d.day, 2),
    D: (d) => String(d.day),
    dddd: (d, { locale }) =>
        weekdayName(intlFormatCache, toPlainDate(d), locale, "long"),
    ddd: (d, { locale }) =>
        weekdayName(intlFormatCache, toPlainDate(d), locale, "short"),
    dd: (d, { locale }) =>
        weekdayName(intlFormatCache, toPlainDate(d), locale, "narrow"),
};

function fraction(t: Timed): string {
    return pad(t.millisecond, 3) + pad(t.microsecond, 3);
}

const TIME_TOKENS: Tokens<Timed> = {
    HH: (t) => pad(t.hour, 2),
    H: (t) => String(t.hour),
    hh: (t) => pad(t.hour % 12 || 12, 2),
    h: (t) => String(t.hour % 12 || 12),
    mm: (t) => pad(t.minute, 2),
    m: (t) => String(t.minute),
    ss: (t) => pad(t.second, 2),
    s: (t) => String(t.second),
    SSS: (t) => pad(t.millisecond, 3),
    SSSSSS: fraction,
    SSSSSSSSS: (t) => fraction(t) + pad(t.nanosecond, 3),
    A: (t) => (t.hour < 12 ? "AM" : "PM"),
    a: (t) => (t.hour < 12 ? "am" : "pm"),
};

const ZONE_TOKENS: Tokens<Temporal.ZonedDateTime> = {
    Z: (z) => z.offset,
    ZZ: (z) => z.offset.replace(/:/g, ""),
    zzz: (z, { locale }) => zoneName(intlFormatCache, z, locale, "short"),
};

function incompatible(kind: string, token: string, type: string): RangeError {
    return new RangeError(
        `${kind} token "${token}" cannot be used when formatting Temporal.${type}.`
    );
}

function renderToken(
    token: string,
    value:
        | Temporal.PlainDate
        | Temporal.PlainTime
        | Temporal.PlainDateTime
        | Temporal.ZonedDateTime
        | Temporal.PlainYearMonth,
    context: NameContext
): string {
    const month = MONTH_TOKENS[token];
    if (month) {
        if (isPlainTime(value)) {
            throw incompatible("Date", token, "PlainTime");
        }
        return month(value, context);
    }
    const day = DAY_TOKENS[token];
    if (day) {
        if (isPlainTime(value)) {
            throw incompatible("Date", token, "PlainTime");
        }
        if (isPlainYearMonth(value)) {
            throw incompatible("Date", token, "PlainYearMonth");
        }
        return day(value, context);
    }
    const time = TIME_TOKENS[token];
    if (time) {
        if (isPlainDate(value)) {
            throw incompatible("Time", token, "PlainDate");
        }
        if (isPlainYearMonth(value)) {
            throw incompatible("Time", token, "PlainYearMonth");
        }
        return time(value, context);
    }
    if (!isZonedDateTime(value)) {
        throw new RangeError(
            `Time zone token "${token}" requires a Temporal.ZonedDateTime or Temporal.Instant with options.timeZone.`
        );
    }
    // The token grammar has no other tokens.
    return ZONE_TOKENS[token]!(value, context);
}

// Tokens of date-fns, Luxon and others, mapped to this grammar.
const TOKEN_HINTS: Readonly<Record<string, string>> = {
    y: "YYYY",
    yy: "YY",
    yyyy: "YYYY",
    u: "YYYY",
    uuuu: "YYYY",
    EEE: "ddd",
    EEEE: "dddd",
    T: "[T]",
    z: "zzz",
    zz: "zzz",
    S: "SSS",
    SS: "SSS",
};

// The pattern with known foreign tokens translated, when that changes anything.
function suggestPattern(pattern: string): string | undefined {
    // `d` means the day of the month only in grammars that spell years `y`.
    const foreignDays = /y/.test(pattern.replace(/\[[^\]]*\]/g, ""));
    const suggestion = pattern.replace(
        /\[[^\]]*\]|([A-Za-z])\1*/g,
        (run: string): string => {
            if (run.startsWith("[")) return run;
            if (foreignDays && (run === "d" || run === "dd")) {
                return run.toUpperCase();
            }
            return TOKEN_HINTS[run] ?? run;
        }
    );
    return suggestion === pattern ? undefined : suggestion;
}

function unknownToken(pattern: string, text: string): RangeError {
    const suggestion = suggestPattern(pattern);
    const hint =
        suggestion === undefined
            ? "Escape literal text with [...]."
            : `Did you mean "${suggestion}"?`;
    return new RangeError(
        `Unknown format token "${text}" in "${pattern}". ${hint}`
    );
}

// Every letter outside `[...]` must belong to exactly one well-formed token.
function assertKnownTokens(pattern: string): void {
    let end = 0;
    let previous = "";
    const literal = (to: number): void => {
        const letters = /\p{L}+/u.exec(pattern.slice(end, to));
        if (letters) throw unknownToken(pattern, letters[0]);
    };
    for (const match of pattern.matchAll(TOKEN_PATTERN)) {
        literal(match.index);
        const [token, escaped] = match;
        // "DDD" tokenizes as "DD" then "D"; report it instead.
        if (
            escaped === undefined &&
            match.index === end &&
            previous[0] === token[0]
        ) {
            throw unknownToken(pattern, previous + token);
        }
        previous = escaped === undefined ? token : "";
        end = match.index + token.length;
    }
    literal(pattern.length);
}

/**
 * Formats a `Temporal` value using a token pattern string.
 *
 * Supported tokens:
 * - Year: `YYYY`, `YY`
 * - Month: `MMMM`, `MMM`, `MM`, `M`
 * - Day: `DD`, `D`
 * - Weekday: `dddd`, `ddd`, `dd`
 * - Hour: `HH`, `H` (24-hour), `hh`, `h` (12-hour)
 * - Minute: `mm`, `m`
 * - Second: `ss`, `s`
 * - Fractional seconds: `SSS`, `SSSSSS`, `SSSSSSSSS` (3, 6, 9 digits;
 *   longest match, zero-padded and truncated without rounding)
 * - Meridiem: `A` (`AM`/`PM`), `a` (`am`/`pm`)
 * - Offset / Zone: `Z` (`+05:30`), `ZZ` (`+0530`), `zzz` (localized short zone name)
 * - Escaped literal text: `[...]`
 *
 * A pattern with `D` or `DD` uses the month name form that goes next to a day
 * where a locale has one (Russian "15 июня", but "июнь 2026"). A
 * `PlainYearMonth` accepts year, month and literal tokens only.
 *
 * Unknown letters pass through unchanged: years are `YYYY` and days `DD`, so
 * `yyyy-MM-dd` does not do what it does in date-fns or Luxon. Pass
 * `strict: true` to throw on them instead. That covers letters in every
 * script, so put text such as `年` in `[...]`.
 *
 * Uses a bounded `Intl.DateTimeFormat` cache (max 64 entries) for localized
 * month, weekday, and time zone names. Numeric fields and localized date
 * names use the input calendar (ISO for instants), regardless of locale.
 * Plain dates and times are independent of the host time zone. Formatting
 * accepts display-only patterns; for parsing, separate variable-width
 * numeric fields with non-digits or use fixed widths.
 *
 * @param value - A `PlainDate`, `PlainTime`, `PlainDateTime`, `ZonedDateTime`, `Instant`, or `PlainYearMonth`.
 * @param pattern - Format pattern string.
 * @param options - Optional `locale` (default `"en-US"`), `timeZone` (required for `Instant`) and `strict`.
 * @returns The formatted string.
 * @throws {TypeError} If `value` is not a formattable `Temporal` value, `pattern` is not a string, or option types are invalid.
 * @throws {RangeError} If `pattern` has an unclosed `[`, if `Instant` is formatted without `options.timeZone`, if the locale or time zone is invalid, if `strict` finds an unknown token, or if a token is incompatible with `value`'s type.
 * @example
 * ```ts
 * import { format } from "stellar-time/format";
 *
 * format(Temporal.PlainDate.from("2026-06-15"), "dddd, MMMM D, YYYY");
 * // "Monday, June 15, 2026"
 * format(Temporal.PlainTime.from("12:34:56.123456789"), "ss.SSSSSS");
 * // "56.123456"
 * format(Temporal.PlainYearMonth.from("2026-06"), "MMMM YYYY"); // "June 2026"
 * ```
 */
export function format(
    value: FormattableTemporal,
    pattern: string,
    options?: FormatOptions
): string {
    assertString(pattern, "pattern");
    validateBrackets(pattern, "format");
    assertOptionsObject(options);

    const { locale = "en-US", timeZone, strict = false } = options ?? {};
    assertBoolean(strict, "options.strict");
    if (strict) assertKnownTokens(pattern);
    assertString(locale, "options.locale");
    if (locale !== "en-US") {
        Intl.getCanonicalLocales(locale);
    }
    if (timeZone !== undefined) {
        assertValidTimeZone(timeZone, "options.timeZone");
    }

    let resolved: Parameters<typeof renderToken>[1];

    if (isInstant(value)) {
        if (timeZone === undefined) {
            throw new RangeError(
                "Formatting a Temporal.Instant requires options.timeZone."
            );
        }
        resolved = value.toZonedDateTimeISO(timeZone);
    } else if (isZonedDateTime(value)) {
        resolved =
            timeZone === undefined ? value : value.withTimeZone(timeZone);
    } else if (
        isPlainDate(value) ||
        isPlainTime(value) ||
        isPlainDateTime(value) ||
        isPlainYearMonth(value)
    ) {
        resolved = value;
    } else {
        throw new TypeError(
            "Expected value to be a Temporal.PlainDate, Temporal.PlainTime, Temporal.PlainDateTime, Temporal.ZonedDateTime, Temporal.Instant, or Temporal.PlainYearMonth."
        );
    }

    // Scan lazily, and only once however many month names the pattern has.
    let hasDay: boolean | undefined;
    const context: NameContext = {
        locale,
        withDay: () => (hasDay ??= hasToken(pattern, ["D", "DD"])),
    };
    return pattern.replace(
        TOKEN_PATTERN,
        (token: string, escaped: string | undefined): string =>
            escaped ?? renderToken(token, resolved, context)
    );
}

/**
 * Formats an ISO 8601 calendar date as an ISO week date. The week year can
 * differ from the calendar year near January 1. O(1).
 *
 * @param date - ISO-calendar date whose week year is in `0000..9999`.
 * @returns `YYYY-Www-D`, where `D` is `1` (Monday) through `7` (Sunday).
 * @throws {TypeError} If `date` is not a `Temporal.PlainDate`.
 * @throws {RangeError} If `date` uses another calendar or its week year needs
 * more than four digits.
 * @example
 * ```ts
 * import { formatIsoWeekDate } from "stellar-time/format";
 *
 * formatIsoWeekDate(Temporal.PlainDate.from("2027-01-01")); // "2026-W53-5"
 * ```
 */
export function formatIsoWeekDate(date: Temporal.PlainDate): string {
    assertPlainDate(date, "date");
    if (date.calendarId !== "iso8601") {
        throw new RangeError(
            'Expected an ISO 8601 calendar date; call date.withCalendar("iso8601") first.'
        );
    }
    const year = date.yearOfWeek ?? -1;
    if (year < 0 || year > 9999) {
        throw new RangeError(
            "Expected an ISO week year from 0000 through 9999."
        );
    }
    return `${pad(year, 4)}-W${pad(date.weekOfYear ?? 0, 2)}-${date.dayOfWeek}`;
}

/**
 * Options for {@link formatRange}: a locale, a time zone, and the usual
 * `Intl.DateTimeFormat` styles or fields.
 */
export interface FormatRangeOptions extends Pick<
    Intl.DateTimeFormatOptions,
    | "dateStyle"
    | "timeStyle"
    | "weekday"
    | "era"
    | "year"
    | "month"
    | "day"
    | "dayPeriod"
    | "hour"
    | "minute"
    | "second"
    | "fractionalSecondDigits"
    | "timeZoneName"
    | "hour12"
    | "hourCycle"
> {
    /** BCP 47 locale tag. Defaults to `"en-US"`. */
    readonly locale?: string;
    /**
     * IANA time zone to show. Required for `Temporal.Instant` values and for
     * zoned values in different zones. Ignored for plain values.
     */
    readonly timeZone?: string;
}

type RangeKind =
    | "PlainDate"
    | "PlainTime"
    | "PlainDateTime"
    | "ZonedDateTime"
    | "Instant"
    | "PlainYearMonth";

type RangeField = Exclude<keyof FormatRangeOptions, "locale" | "timeZone">;

const TIME_FIELDS = [
    "hour",
    "minute",
    "second",
    "dayPeriod",
    "fractionalSecondDigits",
    "timeStyle",
] as const;
const DATE_FIELDS = [
    "weekday",
    "era",
    "year",
    "month",
    "day",
    "dateStyle",
] as const;
const RANGE_FIELDS: readonly RangeField[] = [
    ...DATE_FIELDS,
    ...TIME_FIELDS,
    "timeZoneName",
    "hour12",
    "hourCycle",
];

const ZONELESS: readonly RangeField[] = ["timeZoneName"];
const INCOMPATIBLE: Readonly<Record<RangeKind, readonly RangeField[]>> = {
    PlainDate: [...TIME_FIELDS, ...ZONELESS, "hour12", "hourCycle"],
    PlainTime: [...DATE_FIELDS, ...ZONELESS],
    PlainDateTime: ZONELESS,
    PlainYearMonth: [
        ...TIME_FIELDS,
        ...ZONELESS,
        "weekday",
        "day",
        "dateStyle",
        "hour12",
        "hourCycle",
    ],
    ZonedDateTime: [],
    Instant: [],
};

const rangeCache: Map<string, Intl.DateTimeFormat> = new Map();

function rangeKind(value: unknown, name: string): RangeKind {
    if (isPlainDate(value)) return "PlainDate";
    if (isPlainTime(value)) return "PlainTime";
    if (isPlainDateTime(value)) return "PlainDateTime";
    if (isZonedDateTime(value)) return "ZonedDateTime";
    if (isInstant(value)) return "Instant";
    if (isPlainYearMonth(value)) return "PlainYearMonth";
    throw new TypeError(`Expected ${name} to be a formattable Temporal value.`);
}

function defaultFields(kind: RangeKind): Intl.DateTimeFormatOptions {
    const date: Intl.DateTimeFormatOptions = {
        year: "numeric",
        month: "numeric",
        day: "numeric",
    };
    const time: Intl.DateTimeFormatOptions = {
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit",
    };
    if (kind === "PlainDate") return date;
    if (kind === "PlainTime") return time;
    if (kind === "PlainYearMonth") return { year: "numeric", month: "numeric" };
    return { ...date, ...time };
}

function readFields(
    options: FormatRangeOptions,
    kind: RangeKind
): Intl.DateTimeFormatOptions {
    const fields: Record<string, unknown> = {};
    for (const key of RANGE_FIELDS) {
        const value: unknown = options[key];
        if (value === undefined) continue;
        if (key === "hour12") assertBoolean(value, `options.${key}`);
        else if (key === "fractionalSecondDigits") {
            assertNumber(value, `options.${key}`);
        } else assertString(value, `options.${key}`);
        if (INCOMPATIBLE[kind].includes(key)) {
            throw new RangeError(
                `options.${key} cannot be used when formatting Temporal.${kind}.`
            );
        }
        fields[key] = value;
    }
    const { timeStyle } = fields;
    if (
        kind.startsWith("Plain") &&
        (timeStyle === "full" || timeStyle === "long")
    ) {
        throw new RangeError(
            `options.timeStyle "${timeStyle}" names a time zone, which Temporal.${kind} does not have.`
        );
    }
    const shown = [...DATE_FIELDS, ...TIME_FIELDS].some((key) => key in fields);
    return shown ? fields : { ...defaultFields(kind), ...fields };
}

function wallClockOf(
    value: unknown
): Temporal.PlainDate | Temporal.PlainDateTime {
    if (isPlainTime(value)) {
        return new Temporal.PlainDate(2000, 1, 1).toPlainDateTime(value);
    }
    if (isPlainYearMonth(value)) return value.toPlainDate({ day: 1 });
    return value as Temporal.PlainDate | Temporal.PlainDateTime;
}

// The same wall clock in UTC, so plain values ignore the host time zone.
function epochOfPlain(value: unknown): number {
    const wall = wallClockOf(value);
    return wall.toZonedDateTime("UTC").epochMilliseconds;
}

function assertSameCalendar(start: unknown, end: unknown): string {
    const id = (value: unknown): string =>
        (value as { readonly calendarId?: string }).calendarId ?? "iso8601";
    if (id(start) !== id(end)) {
        throw new RangeError(
            `Expected start and end to use the same calendar, received "${id(start)}" and "${id(end)}".`
        );
    }
    // ISO dates are Gregorian ones, and some ICU builds name no ISO months.
    return id(start) === "iso8601" ? "gregory" : id(start);
}

function rangeFormatter(
    locale: string,
    options: Intl.DateTimeFormatOptions
): Intl.DateTimeFormat {
    return getOrCreateCached(
        rangeCache,
        JSON.stringify([locale, options]),
        () => new Intl.DateTimeFormat(locale, options)
    );
}

// Each end in full with its own zone name, because a shared label would be
// wrong for one of them.
function bothInFull(
    start: Temporal.ZonedDateTime,
    end: Temporal.ZonedDateTime,
    locale: string,
    options: Intl.DateTimeFormatOptions
): string {
    const { timeZoneName = "short", ...rest } = options;
    const formatter = rangeFormatter(locale, rest);
    // Generic names ("ET") are the same on both sides of a transition.
    let style =
        timeZoneName === "shortGeneric" || timeZoneName === "longGeneric"
            ? "short"
            : timeZoneName;
    if (
        zoneName(intlFormatCache, start, locale, style) ===
        zoneName(intlFormatCache, end, locale, style)
    ) {
        style = "shortOffset";
    }
    const named = rest.timeStyle === "full" || rest.timeStyle === "long";
    const full = (value: Temporal.ZonedDateTime): string => {
        const text = formatter.format(value.epochMilliseconds);
        return named
            ? text
            : `${text} ${zoneName(intlFormatCache, value, locale, style)}`;
    };
    return `${full(start)} – ${full(end)}`;
}

/**
 * Formats a range between two `Temporal` values of the same class, sharing the
 * parts both ends have in common ("Jun 15 – 18, 2026").
 *
 * Plain values are independent of the host time zone. ISO values use Gregorian
 * names. When a time is shown and the UTC offset differs between the ends, both
 * are written in full with their own zone name, joined by an en dash. Without
 * date or time options, the fields that the value has are shown numerically.
 * Uses a bounded formatter cache.
 *
 * @param start - A `PlainDate`, `PlainTime`, `PlainDateTime`, `ZonedDateTime`, `Instant` or `PlainYearMonth`.
 * @param end - A value of the same class and calendar, not before `start`.
 * @param options - Optional `locale`, `timeZone`, `dateStyle`, `timeStyle` and `Intl.DateTimeFormat` fields.
 * @returns The formatted range.
 * @throws {TypeError} If the values are not `Temporal` values of one class, or an option has the wrong type.
 * @throws {RangeError} If `start` is after `end`, calendars differ, an `Instant` or zoned values in different zones lack `options.timeZone`, or an option is invalid or does not fit the value type.
 * @example
 * ```ts
 * import { formatRange } from "stellar-time/format";
 *
 * formatRange(
 *     Temporal.PlainDate.from("2026-06-15"),
 *     Temporal.PlainDate.from("2026-06-18"),
 *     { dateStyle: "medium" }
 * ); // Jun 15 – 18, 2026 (with thin spaces around the dash)
 * ```
 */
export function formatRange<T extends FormattableTemporal>(
    start: T,
    end: T,
    options?: FormatRangeOptions
): string {
    const kind = rangeKind(start, "start");
    if (rangeKind(end, "end") !== kind) {
        throw new TypeError(
            "Expected start and end to be the same Temporal class."
        );
    }
    assertOptionsObject(options);
    const { locale = "en-US", timeZone } = options ?? {};
    assertString(locale, "options.locale");
    if (timeZone !== undefined) {
        assertValidTimeZone(timeZone, "options.timeZone");
    }
    const fields = readFields(options ?? {}, kind);
    const calendar =
        kind === "Instant" || kind === "PlainTime"
            ? "gregory"
            : assertSameCalendar(start, end);

    if (kind === "Instant" || kind === "ZonedDateTime") {
        // Only the epoch is read from an `Instant`, which has no time zone.
        const from = start as unknown as Temporal.ZonedDateTime;
        const to = end as unknown as Temporal.ZonedDateTime;
        const zone =
            timeZone ??
            (kind === "ZonedDateTime" && from.timeZoneId === to.timeZoneId
                ? from.timeZoneId
                : undefined);
        if (zone === undefined) {
            throw new RangeError(
                kind === "Instant"
                    ? "Formatting a Temporal.Instant range requires options.timeZone."
                    : "Formatting a range across time zones requires options.timeZone."
            );
        }
        assertNotAfter(from.epochNanoseconds > to.epochNanoseconds);
        const zoned = (value: Temporal.ZonedDateTime): Temporal.ZonedDateTime =>
            new Temporal.ZonedDateTime(value.epochNanoseconds, zone);
        const [first, last] = [zoned(from), zoned(to)];
        const intl = { ...fields, calendar, timeZone: zone };
        const timed = TIME_FIELDS.some((key) => key in fields);
        // Built first, so conflicting options throw whether or not the
        // offset changes.
        const formatter = rangeFormatter(locale, intl);
        if (timed && first.offset !== last.offset) {
            return bothInFull(first, last, locale, intl);
        }
        return formatter.formatRange(
            first.epochMilliseconds,
            last.epochMilliseconds
        );
    }

    const from = epochOfPlain(start);
    const to = epochOfPlain(end);
    // Milliseconds cannot order values that differ by less.
    const compare = (start as unknown as { constructor: unknown })
        .constructor as { compare(a: unknown, b: unknown): number };
    assertNotAfter(compare.compare(start, end) > 0);
    return rangeFormatter(locale, {
        ...fields,
        calendar,
        timeZone: "UTC",
    }).formatRange(from, to);
}
