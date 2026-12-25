import { MAX_NS } from "./internal/limits.js";
import { type FormatterCache, zoneName } from "./internal/names.js";
import {
    assertInstant,
    assertInstantOrZoned,
    assertOptionsObject,
    assertPlainDateTime,
    assertString,
    assertValidTimeZone,
    assertZonedDateTime,
    checkValidTimeZone,
    isInstant,
} from "./internal/validation.js";

/**
 * Classification of a wall-clock `Temporal.PlainDateTime` in a target IANA time zone.
 * - `"unique"`: Maps to exactly one instant.
 * - `"ambiguous"`: Falls within a backward offset change (occurs twice).
 * - `"skipped"`: Falls within a forward offset change (does not exist on the wall clock).
 */
export type WallTimeStatus = "unique" | "ambiguous" | "skipped";

/**
 * Result of {@link classifyWallTime}.
 */
export interface WallTimeClassification {
    /**
     * Whether the wall-clock time is `"unique"`, `"ambiguous"`, or `"skipped"`.
     */
    readonly status: WallTimeStatus;
    /**
     * Resolution using `disambiguation: "earlier"`.
     */
    readonly earlier: Temporal.ZonedDateTime;
    /**
     * Resolution using `disambiguation: "later"`.
     */
    readonly later: Temporal.ZonedDateTime;
}

/**
 * Time zone name formatting styles supported by {@link formatTimeZoneName}.
 */
export type TimeZoneNameStyle = "short" | "long" | "shortOffset" | "longOffset";

/**
 * Options for {@link formatTimeZoneName}.
 */
export interface FormatTimeZoneNameOptions {
    /**
     * BCP 47 locale tag (e.g., `"en-US"`, `"fr-FR"`). Defaults to `"en-US"`.
     */
    readonly locale?: string;
    /**
     * Output style for the time zone name. Defaults to `"short"`.
     */
    readonly style?: TimeZoneNameStyle;
}

const tzNameFormatCache: FormatterCache = new Map();

const VALID_TZ_STYLES = new Set<string>([
    "short",
    "long",
    "shortOffset",
    "longOffset",
]);

// `Intl.supportedValuesOf` still reports these under their former names.
const RENAMED_TIME_ZONES: Readonly<Record<string, string>> = {
    "Africa/Asmera": "Africa/Asmara",
    "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
    "America/Catamarca": "America/Argentina/Catamarca",
    "America/Coral_Harbour": "America/Atikokan",
    "America/Cordoba": "America/Argentina/Cordoba",
    "America/Godthab": "America/Nuuk",
    "America/Indianapolis": "America/Indiana/Indianapolis",
    "America/Jujuy": "America/Argentina/Jujuy",
    "America/Louisville": "America/Kentucky/Louisville",
    "America/Mendoza": "America/Argentina/Mendoza",
    "Asia/Calcutta": "Asia/Kolkata",
    "Asia/Katmandu": "Asia/Kathmandu",
    "Asia/Rangoon": "Asia/Yangon",
    "Asia/Saigon": "Asia/Ho_Chi_Minh",
    "Atlantic/Faeroe": "Atlantic/Faroe",
    "Europe/Kiev": "Europe/Kyiv",
    "Pacific/Enderbury": "Pacific/Kanton",
    "Pacific/Ponape": "Pacific/Pohnpei",
    "Pacific/Truk": "Pacific/Chuuk",
};

/**
 * Lists the runtime's IANA time zones under their current names, for a time
 * zone picker. Includes `"UTC"` and leaves out `Etc/*`. A name the runtime does
 * not accept yet stays under its former one.
 *
 * @returns A new sorted array without duplicates.
 * @example
 * ```ts
 * import { listTimeZones } from "stellar-time/timezone";
 *
 * listTimeZones().includes("Asia/Kolkata"); // true
 * ```
 */
export function listTimeZones(): string[] {
    const names = new Set(["UTC"]);
    for (const id of Intl.supportedValuesOf("timeZone")) {
        if (id.startsWith("Etc/")) continue;
        const modern = RENAMED_TIME_ZONES[id];
        names.add(
            modern !== undefined && checkValidTimeZone(modern) ? modern : id
        );
    }
    return [...names].sort();
}

/**
 * Returns `true` if `id` is a valid IANA time zone identifier or offset string
 * accepted by `Temporal`.
 *
 * @param id - Candidate time zone identifier.
 * @returns `true` if `id` is valid, otherwise `false`.
 * @example
 * ```ts
 * import { isValidTimeZone } from "stellar-time/timezone";
 *
 * isValidTimeZone("America/New_York"); // true
 * isValidTimeZone("Mars/Olympus_Mons"); // false
 * ```
 */
export function isValidTimeZone(id: string): boolean {
    return checkValidTimeZone(id);
}

/**
 * Converts a `Temporal.Instant` or `Temporal.ZonedDateTime` to the target IANA
 * time zone, preserving the exact underlying instant.
 *
 * @param value - Source `Temporal.Instant` or `Temporal.ZonedDateTime`.
 * @param timeZone - Target IANA time zone identifier (e.g., `"Europe/London"`).
 * @returns A `Temporal.ZonedDateTime` in `timeZone`.
 * @throws {TypeError} If `value` is not an `Instant`/`ZonedDateTime` or `timeZone` is not a string.
 * @throws {RangeError} If `timeZone` is not a valid time zone identifier.
 * @example
 * ```ts
 * import { inTimeZone } from "stellar-time/timezone";
 *
 * const zdt = inTimeZone(
 *     Temporal.Instant.from("2026-06-15T12:00:00Z"),
 *     "America/New_York"
 * );
 * ```
 */
export function inTimeZone(
    value: Temporal.Instant | Temporal.ZonedDateTime,
    timeZone: string
): Temporal.ZonedDateTime {
    assertInstantOrZoned(value, "value");
    assertValidTimeZone(timeZone, "timeZone");
    if (isInstant(value)) {
        return value.toZonedDateTimeISO(timeZone);
    }
    return value.withTimeZone(timeZone);
}

/**
 * Returns the UTC offset string (e.g., `"-05:00"`, `"+05:30"`, `"+00:00"`) for
 * `timeZone` at the specified `Temporal.Instant`.
 *
 * @param timeZone - IANA time zone identifier.
 * @param at - Instant at which to evaluate the offset. Defaults to `Temporal.Now.instant()`.
 * @returns The formatted UTC offset string.
 * @throws {TypeError} If `timeZone` is not a string or `at` is provided and not a `Temporal.Instant`.
 * @throws {RangeError} If `timeZone` is not a valid time zone identifier.
 * @example
 * ```ts
 * import { getTimeZoneOffset } from "stellar-time/timezone";
 *
 * getTimeZoneOffset(
 *     "America/New_York",
 *     Temporal.Instant.from("2026-01-15T12:00:00Z")
 * ); // "-05:00"
 * ```
 */
export function getTimeZoneOffset(
    timeZone: string,
    at?: Temporal.Instant
): string {
    assertValidTimeZone(timeZone, "timeZone");
    if (at !== undefined) {
        assertInstant(at, "at");
    }
    const instant = at ?? Temporal.Now.instant();
    return instant.toZonedDateTimeISO(timeZone).offset;
}

const ONE_YEAR_NS = 366n * 86_400_000_000_000n;

function transitionDelta(transition: Temporal.ZonedDateTime): number {
    return (
        transition.offsetNanoseconds -
        transition.subtract({ nanoseconds: 1 }).offsetNanoseconds
    );
}

/**
 * Estimates daylight saving time using an offset heuristic. This is not
 * an authoritative DST designation: Temporal does not expose tzdb's DST flag.
 *
 * Looks for opposing nearby changes and compares the current offset with
 * the minimum sampled at adjacent changes and ISO January/July anchors.
 * Isolated shifts return `false`; political changes, negative DST and
 * irregular schedules can still produce misleading results.
 *
 * @param zdt - A `Temporal.ZonedDateTime`.
 * @returns Whether the sampled offsets suggest DST.
 * @throws {TypeError} If `zdt` is not a `Temporal.ZonedDateTime`.
 * @example
 * ```ts
 * import { isDST } from "stellar-time/timezone";
 *
 * isDST(Temporal.ZonedDateTime.from("2026-07-01T12:00[America/New_York]")); // true
 * isDST(Temporal.ZonedDateTime.from("2026-01-01T12:00[America/New_York]")); // false
 * ```
 */
export function isDST(zdt: Temporal.ZonedDateTime): boolean {
    assertZonedDateTime(zdt, "zdt");
    // UTC and fixed-offset zones have no transitions.
    const id = zdt.timeZoneId;
    if (id === "UTC" || id[0] === "+" || id[0] === "-") return false;
    // The new offset applies at the transition itself; "previous" is strict.
    const inclusive =
        zdt.epochNanoseconds === MAX_NS ? zdt : zdt.add({ nanoseconds: 1 });
    const prev = inclusive.getTimeZoneTransition("previous");
    const next = zdt.getTimeZoneTransition("next");
    const zdtNs = zdt.epochNanoseconds;
    const hasPrevNear =
        prev !== null && zdtNs - prev.epochNanoseconds <= ONE_YEAR_NS;
    const hasNextNear =
        next !== null && next.epochNanoseconds - zdtNs <= ONE_YEAR_NS;

    if (!hasPrevNear && !hasNextNear) {
        return false;
    }

    // Opposite signs filter out isolated one-way shifts.
    let oscillates = false;
    if (hasPrevNear && hasNextNear) {
        oscillates = transitionDelta(prev) * transitionDelta(next) < 0;
    }
    if (!oscillates && hasPrevNear) {
        const prevPrev = prev.getTimeZoneTransition("previous");
        if (
            prevPrev !== null &&
            prev.epochNanoseconds - prevPrev.epochNanoseconds <= ONE_YEAR_NS &&
            transitionDelta(prevPrev) * transitionDelta(prev) < 0
        ) {
            oscillates = true;
        }
    }
    if (!oscillates && hasNextNear) {
        const nextNext = next.getTimeZoneTransition("next");
        if (
            nextNext !== null &&
            nextNext.epochNanoseconds - next.epochNanoseconds <= ONE_YEAR_NS &&
            transitionDelta(next) * transitionDelta(nextNext) < 0
        ) {
            oscillates = true;
        }
    }
    if (!oscillates) {
        return false;
    }

    const tz = zdt.timeZoneId;
    const isoYear = zdt.withCalendar("iso8601").year;
    const jan = Temporal.PlainDateTime.from({
        year: isoYear,
        month: 1,
        day: 1,
    }).toZonedDateTime(tz);
    const jul = Temporal.PlainDateTime.from({
        year: isoYear,
        month: 7,
        day: 1,
    }).toZonedDateTime(tz);

    let standardOffset = Math.min(jan.offsetNanoseconds, jul.offsetNanoseconds);
    if (hasPrevNear) {
        standardOffset = Math.min(
            standardOffset,
            prev.subtract({ nanoseconds: 1 }).offsetNanoseconds,
            prev.offsetNanoseconds
        );
    }
    if (hasNextNear) {
        standardOffset = Math.min(
            standardOffset,
            next.subtract({ nanoseconds: 1 }).offsetNanoseconds,
            next.offsetNanoseconds
        );
    }

    return zdt.offsetNanoseconds > standardOffset;
}

/**
 * Returns the next UTC offset change strictly after `zdt`, including
 * political changes unrelated to daylight saving time.
 *
 * @param zdt - Reference `Temporal.ZonedDateTime`.
 * @returns The next transition as a `Temporal.ZonedDateTime`, or `null`.
 * @throws {TypeError} If `zdt` is not a `Temporal.ZonedDateTime`.
 * @example
 * ```ts
 * import { nextDSTTransition } from "stellar-time/timezone";
 *
 * nextDSTTransition(
 *     Temporal.ZonedDateTime.from("2026-01-01T00:00[America/New_York]")
 * );
 * ```
 */
export function nextDSTTransition(
    zdt: Temporal.ZonedDateTime
): Temporal.ZonedDateTime | null {
    assertZonedDateTime(zdt, "zdt");
    return zdt.getTimeZoneTransition("next");
}

/**
 * Returns the previous UTC offset change strictly before `zdt`, including
 * political changes unrelated to daylight saving time.
 *
 * @param zdt - Reference `Temporal.ZonedDateTime`.
 * @returns The previous transition as a `Temporal.ZonedDateTime`, or `null`.
 * @throws {TypeError} If `zdt` is not a `Temporal.ZonedDateTime`.
 * @example
 * ```ts
 * import { previousDSTTransition } from "stellar-time/timezone";
 *
 * previousDSTTransition(
 *     Temporal.ZonedDateTime.from("2026-06-01T00:00[America/New_York]")
 * );
 * ```
 */
export function previousDSTTransition(
    zdt: Temporal.ZonedDateTime
): Temporal.ZonedDateTime | null {
    assertZonedDateTime(zdt, "zdt");
    return zdt.getTimeZoneTransition("previous");
}

/**
 * Formats the localized time zone name of `zdt` using a bounded
 * `Intl.DateTimeFormat` cache.
 *
 * @param zdt - A `Temporal.ZonedDateTime`.
 * @param options - Optional `locale` (default `"en-US"`) and `style` (default `"short"`).
 * @returns The localized time zone name (e.g., `"EDT"`, `"Eastern Daylight Time"`, `"GMT-4"`).
 * @throws {TypeError} If `zdt`, `options`, `locale` or `style` has the wrong type.
 * @throws {RangeError} If the style, locale or zone is invalid for `Intl.DateTimeFormat`.
 * @example
 * ```ts
 * import { formatTimeZoneName } from "stellar-time/timezone";
 *
 * formatTimeZoneName(
 *     Temporal.ZonedDateTime.from("2026-07-01T12:00[America/New_York]"),
 *     { locale: "en-US", style: "short" }
 * ); // "EDT"
 * ```
 */
export function formatTimeZoneName(
    zdt: Temporal.ZonedDateTime,
    options?: FormatTimeZoneNameOptions
): string {
    assertZonedDateTime(zdt, "zdt");
    assertOptionsObject(options);
    const { locale = "en-US", style = "short" } = options ?? {};
    assertString(locale, "options.locale");
    assertString(style, "options.style");
    if (!VALID_TZ_STYLES.has(style)) {
        throw new RangeError(
            `Invalid time zone name style "${String(style)}". Expected "short", "long", "shortOffset", or "longOffset".`
        );
    }

    return zoneName(tzNameFormatCache, zdt, locale, style as TimeZoneNameStyle);
}

/**
 * Compares the UTC offsets of two time zones at a given instant and returns
 * the difference in seconds (`offset(tzA) - offset(tzB)`).
 *
 * A positive result means `tzA` is ahead of `tzB` (east of `tzB`); a negative
 * result means `tzA` is behind `tzB`; `0` means identical UTC offsets at `at`.
 *
 * @param tzA - First IANA time zone identifier.
 * @param tzB - Second IANA time zone identifier.
 * @param at - Instant at which to compare offsets. Defaults to `Temporal.Now.instant()`.
 * @returns Offset difference in seconds (`offsetA - offsetB`).
 * @throws {TypeError} If `tzA` or `tzB` is not a string, or `at` is provided and not a `Temporal.Instant`.
 * @throws {RangeError} If `tzA` or `tzB` is not a valid time zone identifier.
 * @example
 * ```ts
 * import { compareTimeZones } from "stellar-time/timezone";
 *
 * compareTimeZones(
 *     "Europe/London",
 *     "America/New_York",
 *     Temporal.Instant.from("2026-01-15T12:00:00Z")
 * ); // 18000 (5 hours)
 * ```
 */
export function compareTimeZones(
    tzA: string,
    tzB: string,
    at?: Temporal.Instant
): number {
    assertValidTimeZone(tzA, "tzA");
    assertValidTimeZone(tzB, "tzB");
    if (at !== undefined) {
        assertInstant(at, "at");
    }
    const instant = at ?? Temporal.Now.instant();
    const offsetA = instant.toZonedDateTimeISO(tzA).offsetNanoseconds;
    const offsetB = instant.toZonedDateTimeISO(tzB).offsetNanoseconds;
    return (offsetA - offsetB) / 1e9;
}

/**
 * Classifies whether a wall-clock `Temporal.PlainDateTime` is `"unique"`,
 * `"ambiguous"` (fold), or `"skipped"` (gap)
 * in `timeZone`, and returns both its `"earlier"` and `"later"` disambiguated
 * `Temporal.ZonedDateTime` resolutions.
 *
 * @param plainDateTime - Local wall-clock date and time to inspect.
 * @param timeZone - Target IANA time zone identifier.
 * @returns A frozen {@link WallTimeClassification} object.
 * @throws {TypeError} If `plainDateTime` is not a `Temporal.PlainDateTime` or `timeZone` is not a string.
 * @throws {RangeError} If `timeZone` is invalid or a resolution is outside Temporal's range.
 * @example
 * ```ts
 * import { classifyWallTime } from "stellar-time/timezone";
 *
 * classifyWallTime(
 *     Temporal.PlainDateTime.from("2026-03-08T02:30:00"),
 *     "America/New_York"
 * ).status; // "skipped"
 *
 * classifyWallTime(
 *     Temporal.PlainDateTime.from("2026-11-01T01:30:00"),
 *     "America/New_York"
 * ).status; // "ambiguous"
 * ```
 */
export function classifyWallTime(
    plainDateTime: Temporal.PlainDateTime,
    timeZone: string
): WallTimeClassification {
    assertPlainDateTime(plainDateTime, "plainDateTime");
    assertValidTimeZone(timeZone, "timeZone");

    const earlier = plainDateTime.toZonedDateTime(timeZone, {
        disambiguation: "earlier",
    });
    const later = plainDateTime.toZonedDateTime(timeZone, {
        disambiguation: "later",
    });

    let status: WallTimeStatus;
    if (!later.toPlainDateTime().equals(plainDateTime)) {
        status = "skipped";
    } else if (earlier.epochNanoseconds !== later.epochNanoseconds) {
        status = "ambiguous";
    } else {
        status = "unique";
    }

    return Object.freeze({ status, earlier, later });
}
