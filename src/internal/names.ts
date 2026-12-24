import { getOrCreateCached } from "./cache.js";

/** Each caller owns its bounded formatter cache. */
export type FormatterCache = Map<string, Intl.DateTimeFormat>;

function formatter(
    cache: FormatterCache,
    key: string,
    locale: string,
    options: Intl.DateTimeFormatOptions
): Intl.DateTimeFormat {
    return getOrCreateCached(
        cache,
        key,
        () => new Intl.DateTimeFormat(locale, options)
    );
}

// ISO 8601 month and weekday names are the proleptic Gregorian ones. Some ICU
// builds (e.g. official Bun 1.4.5) return empty month names for "iso8601".
const ISO_NAMES_CALENDAR = "gregory";

/**
 * Localized month name. `source` is an ISO month number, or a date in a
 * non-ISO calendar. `beside` asks for the form used next to a day or year
 * number, falling back to the standalone name when that form is numeric or carries a
 * preposition (Catalan "de juny").
 */
export function monthName(
    cache: FormatterCache,
    source: number | Temporal.PlainDate,
    locale: string,
    style: "long" | "short",
    beside?: "day" | "year"
): string {
    const iso = typeof source === "number";
    const calendar = iso ? ISO_NAMES_CALENDAR : source.calendarId;
    const value = iso ? new Date(Date.UTC(2000, source - 1, 15, 12)) : source;
    const base: Intl.DateTimeFormatOptions = {
        month: style,
        calendar,
        timeZone: "UTC",
    };
    const key = `month|${locale}|${style}|${calendar}`;
    if (beside) {
        const part = formatter(cache, `${key}|${beside}`, locale, {
            ...base,
            [beside]: "numeric",
        })
            .formatToParts(value)
            .find(({ type }) => type === "month")?.value;
        if (part && !/[\p{Nd}\s]/u.test(part)) return part;
    }
    return formatter(cache, key, locale, base).format(value);
}

/** Localized weekday name of an ISO day of week in `calendar`. */
export function weekdayName(
    cache: FormatterCache,
    date: Temporal.PlainDate,
    locale: string,
    style: "long" | "short" | "narrow"
): string {
    const iso = date.calendarId === "iso8601";
    const calendar = iso ? ISO_NAMES_CALENDAR : date.calendarId;
    // 2024-01-01 is a Monday (dayOfWeek === 1), so day 1..7 maps Monday..Sunday.
    return formatter(cache, `weekday|${locale}|${style}|${calendar}`, locale, {
        weekday: style,
        calendar,
        timeZone: "UTC",
    }).format(iso ? new Date(Date.UTC(2024, 0, date.dayOfWeek, 12)) : date);
}

/** Localized time zone name at the instant of `zdt`, or its offset. */
export function zoneName(
    cache: FormatterCache,
    zdt: Temporal.ZonedDateTime,
    locale: string,
    style: "short" | "long" | "shortOffset" | "longOffset"
): string {
    return (
        formatter(cache, `zone|${locale}|${zdt.timeZoneId}|${style}`, locale, {
            timeZone: zdt.timeZoneId,
            timeZoneName: style,
        })
            .formatToParts(new Date(zdt.epochMilliseconds))
            .find(({ type }) => type === "timeZoneName")?.value ?? zdt.offset
    );
}
