import { getOrCreateCached } from "./internal/cache.js";
import {
    assertOptionsObject,
    assertPlainDate,
    assertString,
    assertValidTimeZone,
    isInstant,
    isPlainDate,
    isPlainDateTime,
    isPlainTime,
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
    | Temporal.Instant;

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
}

const TOKEN_PATTERN =
    /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|dd|HH|H|hh|h|mm|m|ss|s|SSSSSSSSS|SSSSSS|SSS|A|a|ZZ|Z|zzz/g;

const DATE_TOKENS = new Set([
    "YYYY",
    "YY",
    "MMMM",
    "MMM",
    "MM",
    "M",
    "DD",
    "D",
    "dddd",
    "ddd",
    "dd",
]);

const TIME_TOKENS = new Set([
    "HH",
    "H",
    "hh",
    "h",
    "mm",
    "m",
    "ss",
    "s",
    "SSS",
    "SSSSSS",
    "SSSSSSSSS",
    "A",
    "a",
]);

const ZONE_TOKENS = new Set(["Z", "ZZ", "zzz"]);

const intlFormatCache = new Map<string, Intl.DateTimeFormat>();

function pad(n: number, width: number): string {
    return String(n).padStart(width, "0");
}

function formatYear4(year: number): string {
    if (year < 0) {
        return `-${String(Math.abs(year)).padStart(4, "0")}`;
    }
    return String(year).padStart(4, "0");
}

type DateBearingTemporal =
    | Temporal.PlainDate
    | Temporal.PlainDateTime
    | Temporal.ZonedDateTime;

function formatLocalizedMonth(
    d: DateBearingTemporal,
    locale: string,
    style: "long" | "short"
): string {
    if (d.calendarId === "iso8601") {
        const key = `month|${locale}|${style}`;
        const formatter = getOrCreateCached(
            intlFormatCache,
            key,
            () =>
                new Intl.DateTimeFormat(locale, {
                    month: style,
                    calendar: "iso8601",
                    timeZone: "UTC",
                })
        );
        return formatter.format(new Date(Date.UTC(2000, d.month - 1, 15, 12)));
    }
    const key = `month|${locale}|${style}|${d.calendarId}`;
    const formatter = getOrCreateCached(
        intlFormatCache,
        key,
        () =>
            new Intl.DateTimeFormat(locale, {
                month: style,
                calendar: d.calendarId,
                timeZone: "UTC",
            })
    );
    const plainDate = isPlainDate(d) ? d : d.toPlainDate();
    return (
        formatter as unknown as { format(value: Temporal.PlainDate): string }
    ).format(plainDate);
}

function formatLocalizedWeekday(
    d: DateBearingTemporal,
    locale: string,
    style: "long" | "short" | "narrow"
): string {
    if (d.calendarId === "iso8601") {
        const key = `weekday|${locale}|${style}`;
        const formatter = getOrCreateCached(
            intlFormatCache,
            key,
            () =>
                new Intl.DateTimeFormat(locale, {
                    weekday: style,
                    calendar: "iso8601",
                    timeZone: "UTC",
                })
        );
        // 2024-01-01 is a Monday (dayOfWeek === 1), so day 1..7 maps Monday..Sunday.
        return formatter.format(new Date(Date.UTC(2024, 0, d.dayOfWeek, 12)));
    }
    const key = `weekday|${locale}|${style}|${d.calendarId}`;
    const formatter = getOrCreateCached(
        intlFormatCache,
        key,
        () =>
            new Intl.DateTimeFormat(locale, {
                weekday: style,
                calendar: d.calendarId,
                timeZone: "UTC",
            })
    );
    const plainDate = isPlainDate(d) ? d : d.toPlainDate();
    return (
        formatter as unknown as { format(value: Temporal.PlainDate): string }
    ).format(plainDate);
}

function formatShortZoneName(
    zdt: Temporal.ZonedDateTime,
    locale: string
): string {
    const key = `tz|${locale}|${zdt.timeZoneId}`;
    const formatter = getOrCreateCached(
        intlFormatCache,
        key,
        () =>
            new Intl.DateTimeFormat(locale, {
                timeZone: zdt.timeZoneId,
                timeZoneName: "short",
            })
    );
    const parts = formatter.formatToParts(new Date(zdt.epochMilliseconds));
    const tzPart = parts.find((part) => part.type === "timeZoneName");
    return tzPart?.value ?? zdt.offset;
}

function validateBrackets(pattern: string): void {
    let inEscape = false;
    for (let i = 0; i < pattern.length; i += 1) {
        const ch = pattern[i];
        if (ch === "[" && !inEscape) {
            inEscape = true;
        } else if (ch === "]" && inEscape) {
            inEscape = false;
        }
    }
    if (inEscape) {
        throw new RangeError(
            `Unclosed escape bracket "[" in format pattern: "${pattern}".`
        );
    }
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
 * Uses a bounded `Intl.DateTimeFormat` cache (max 64 entries) for localized
 * month, weekday, and time zone names. Numeric fields and localized date
 * names use the input calendar (ISO for instants), regardless of locale.
 * Plain dates and times are independent of the host time zone. Formatting
 * accepts display-only patterns; for parsing, separate variable-width
 * numeric fields with non-digits or use fixed widths.
 *
 * @param value - A `PlainDate`, `PlainTime`, `PlainDateTime`, `ZonedDateTime`, or `Instant`.
 * @param pattern - Format pattern string.
 * @param options - Optional `locale` (default `"en-US"`) and `timeZone` (required for `Instant`).
 * @returns The formatted string.
 * @throws {TypeError} If `value` is not a formattable `Temporal` value, `pattern` is not a string, or option types are invalid.
 * @throws {RangeError} If `pattern` has an unclosed `[`, if `Instant` is formatted without `options.timeZone`, if the locale or time zone is invalid, or if a token is incompatible with `value`'s type.
 * @example
 * ```ts
 * import { format } from "stellar-time/format";
 *
 * format(Temporal.PlainDate.from("2026-06-15"), "dddd, MMMM D, YYYY");
 * // "Monday, June 15, 2026"
 * format(Temporal.PlainTime.from("12:34:56.123456789"), "ss.SSSSSS");
 * // "56.123456"
 * ```
 */
export function format(
    value: FormattableTemporal,
    pattern: string,
    options?: FormatOptions
): string {
    assertString(pattern, "pattern");
    validateBrackets(pattern);
    assertOptionsObject(options);

    const { locale = "en-US", timeZone } = options ?? {};
    assertString(locale, "options.locale");
    if (locale !== "en-US") {
        Intl.getCanonicalLocales(locale);
    }
    if (timeZone !== undefined) {
        assertValidTimeZone(timeZone, "options.timeZone");
    }

    let resolved:
        | Temporal.PlainDate
        | Temporal.PlainTime
        | Temporal.PlainDateTime
        | Temporal.ZonedDateTime;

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
        isPlainDateTime(value)
    ) {
        resolved = value;
    } else {
        throw new TypeError(
            "Expected value to be a Temporal.PlainDate, Temporal.PlainTime, Temporal.PlainDateTime, Temporal.ZonedDateTime, or Temporal.Instant."
        );
    }

    const hasDate = !isPlainTime(resolved);
    const hasTime = !isPlainDate(resolved);
    const hasZone = isZonedDateTime(resolved);

    return pattern.replace(
        TOKEN_PATTERN,
        (token: string, escaped: string | undefined): string => {
            if (escaped !== undefined) {
                return escaped;
            }
            if (DATE_TOKENS.has(token) && !hasDate) {
                throw new RangeError(
                    `Date token "${token}" cannot be used when formatting Temporal.PlainTime.`
                );
            }
            if (TIME_TOKENS.has(token) && !hasTime) {
                throw new RangeError(
                    `Time token "${token}" cannot be used when formatting Temporal.PlainDate.`
                );
            }
            if (ZONE_TOKENS.has(token) && !hasZone) {
                throw new RangeError(
                    `Time zone token "${token}" requires a Temporal.ZonedDateTime or Temporal.Instant with options.timeZone.`
                );
            }

            switch (token) {
                case "YYYY":
                    return formatYear4((resolved as Temporal.PlainDate).year);
                case "YY":
                    return pad(
                        Math.abs((resolved as Temporal.PlainDate).year) % 100,
                        2
                    );
                case "MMMM":
                    return formatLocalizedMonth(
                        resolved as DateBearingTemporal,
                        locale,
                        "long"
                    );
                case "MMM":
                    return formatLocalizedMonth(
                        resolved as DateBearingTemporal,
                        locale,
                        "short"
                    );
                case "MM":
                    return pad((resolved as Temporal.PlainDate).month, 2);
                case "M":
                    return String((resolved as Temporal.PlainDate).month);
                case "DD":
                    return pad((resolved as Temporal.PlainDate).day, 2);
                case "D":
                    return String((resolved as Temporal.PlainDate).day);
                case "dddd":
                    return formatLocalizedWeekday(
                        resolved as DateBearingTemporal,
                        locale,
                        "long"
                    );
                case "ddd":
                    return formatLocalizedWeekday(
                        resolved as DateBearingTemporal,
                        locale,
                        "short"
                    );
                case "dd":
                    return formatLocalizedWeekday(
                        resolved as DateBearingTemporal,
                        locale,
                        "narrow"
                    );
                case "HH":
                    return pad((resolved as Temporal.PlainTime).hour, 2);
                case "H":
                    return String((resolved as Temporal.PlainTime).hour);
                case "hh": {
                    const h12 =
                        (resolved as Temporal.PlainTime).hour % 12 || 12;
                    return pad(h12, 2);
                }
                case "h": {
                    const h12 =
                        (resolved as Temporal.PlainTime).hour % 12 || 12;
                    return String(h12);
                }
                case "mm":
                    return pad((resolved as Temporal.PlainTime).minute, 2);
                case "m":
                    return String((resolved as Temporal.PlainTime).minute);
                case "ss":
                    return pad((resolved as Temporal.PlainTime).second, 2);
                case "s":
                    return String((resolved as Temporal.PlainTime).second);
                case "SSS":
                    return pad((resolved as Temporal.PlainTime).millisecond, 3);
                case "SSSSSS":
                case "SSSSSSSSS": {
                    const time = resolved as Temporal.PlainTime;
                    const micros =
                        pad(time.millisecond, 3) + pad(time.microsecond, 3);
                    return token === "SSSSSS"
                        ? micros
                        : micros + pad(time.nanosecond, 3);
                }
                case "A":
                    return (resolved as Temporal.PlainTime).hour < 12
                        ? "AM"
                        : "PM";
                case "a":
                    return (resolved as Temporal.PlainTime).hour < 12
                        ? "am"
                        : "pm";
                case "Z":
                    return (resolved as Temporal.ZonedDateTime).offset;
                case "ZZ":
                    return (resolved as Temporal.ZonedDateTime).offset.replace(
                        /:/g,
                        ""
                    );
                case "zzz":
                    return formatShortZoneName(
                        resolved as Temporal.ZonedDateTime,
                        locale
                    );
                default:
                    return token;
            }
        }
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
