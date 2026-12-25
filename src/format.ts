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

function localizedMonth(
    value: Dated | Temporal.PlainYearMonth,
    { locale, withDay }: NameContext,
    style: "long" | "short"
): string {
    const source =
        value.calendarId === "iso8601"
            ? value.month
            : isPlainYearMonth(value)
              ? value.toPlainDate({ day: 1 })
              : toPlainDate(value);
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
