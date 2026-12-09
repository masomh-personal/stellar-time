import { getOrCreateCached } from "./internal/cache.js";
import {
    assertDuration,
    assertOptionsObject,
    assertString,
    isInstant,
    isPlainDate,
    isPlainDateTime,
    isZonedDateTime,
} from "./internal/validation.js";

/**
 * `Temporal` types accepted as `target` and `now` by {@link formatRelative}.
 */
export type RelativeTimeTarget =
    | Temporal.Instant
    | Temporal.ZonedDateTime
    | Temporal.PlainDate
    | Temporal.PlainDateTime;

/**
 * Units supported by {@link formatRelative}.
 */
export type RelativeTimeUnit =
    | "year"
    | "quarter"
    | "month"
    | "week"
    | "day"
    | "hour"
    | "minute"
    | "second";

/**
 * Formatting style for {@link formatRelative}.
 */
export type RelativeTimeStyle = "long" | "short" | "narrow";

/**
 * Numeric output behavior for {@link formatRelative}.
 */
export type RelativeTimeNumeric = "always" | "auto";

/**
 * Options for {@link formatRelative}.
 */
export interface RelativeTimeOptions {
    /**
     * Reference timestamp ("now"). Inject explicitly for 100% deterministic output.
     */
    readonly now?: RelativeTimeTarget;
    /**
     * BCP 47 locale tag (e.g., `"en-US"`, `"de-DE"`). Defaults to `"en-US"`.
     */
    readonly locale?: string;
    /**
     * Output length style. Defaults to `"long"`.
     */
    readonly style?: RelativeTimeStyle;
    /**
     * Whether to prefer natural phrases like `"yesterday"` (`"auto"`) or always use digits (`"always"`).
     * Defaults to `"auto"`.
     */
    readonly numeric?: RelativeTimeNumeric;
    /**
     * Explicit output unit. When omitted, the best unit is selected automatically.
     */
    readonly unit?: RelativeTimeUnit;
}

/**
 * Formatting style for {@link formatDuration}.
 */
export type DurationFormatStyle = "long" | "short" | "narrow" | "digital";

/**
 * Options for {@link formatDuration}.
 */
export interface DurationFormatOptions {
    /**
     * BCP 47 locale tag (e.g., `"en-US"`, `"fr-FR"`). Defaults to `"en-US"`.
     */
    readonly locale?: string;
    /**
     * Output length style. Defaults to `"long"`.
     */
    readonly style?: DurationFormatStyle;
}

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86400;
const SECONDS_PER_WEEK = 7 * SECONDS_PER_DAY;
const SECONDS_PER_MONTH = 30 * SECONDS_PER_DAY;
const SECONDS_PER_QUARTER = 91 * SECONDS_PER_DAY;
const SECONDS_PER_YEAR = 365 * SECONDS_PER_DAY;

const UNIT_DIVISORS: Record<RelativeTimeUnit, number> = {
    second: 1,
    minute: SECONDS_PER_MINUTE,
    hour: SECONDS_PER_HOUR,
    day: SECONDS_PER_DAY,
    week: SECONDS_PER_WEEK,
    month: SECONDS_PER_MONTH,
    quarter: SECONDS_PER_QUARTER,
    year: SECONDS_PER_YEAR,
};

const VALID_RELATIVE_STYLES = new Set<string>(["long", "short", "narrow"]);
const VALID_RELATIVE_NUMERIC = new Set<string>(["always", "auto"]);
const VALID_RELATIVE_UNITS = new Set<string>(Object.keys(UNIT_DIVISORS));
const VALID_DURATION_STYLES = new Set<string>([
    "long",
    "short",
    "narrow",
    "digital",
]);

const relativeFormatCache = new Map<string, Intl.RelativeTimeFormat>();

interface DurationFormatterLike {
    format(duration: Temporal.Duration): string;
}

type DurationFormatConstructor = new (
    locale: string,
    options: {
        style: DurationFormatStyle;
        secondsDisplay?: "always" | "auto";
    }
) => DurationFormatterLike;

const durationFormatCache = new Map<string, DurationFormatterLike>();

const DURATION_UNITS = [
    "year",
    "month",
    "week",
    "day",
    "hour",
    "minute",
    "second",
    "millisecond",
    "microsecond",
    "nanosecond",
] as const;

type DurationUnit = (typeof DURATION_UNITS)[number];

const NANOSECONDS_PER_SECOND_BIGINT = 1_000_000_000n;

function createFallbackDurationFormatter(
    locale: string,
    style: DurationFormatStyle
): DurationFormatterLike {
    const listFormat = new Intl.ListFormat(locale, {
        style: style === "digital" ? "short" : style,
        type: "unit",
    });
    const unitDisplay = style === "digital" ? "short" : style;
    const unitFormatters = new Map<DurationUnit, Intl.NumberFormat>();
    const fmtUnit = (value: number, unit: DurationUnit): string => {
        let nf = unitFormatters.get(unit);
        if (nf === undefined) {
            nf = new Intl.NumberFormat(locale, {
                style: "unit",
                unit,
                unitDisplay,
            });
            unitFormatters.set(unit, nf);
        }
        return nf.format(value);
    };

    const twoDigit =
        style === "digital"
            ? new Intl.NumberFormat(locale, {
                  minimumIntegerDigits: 2,
                  useGrouping: false,
              })
            : null;
    const hoursFormat =
        style === "digital"
            ? new Intl.NumberFormat(locale, { useGrouping: false })
            : null;

    return {
        format(duration: Temporal.Duration): string {
            const parts: string[] = [];
            let signed = false;
            const limit = style === "digital" ? 4 : DURATION_UNITS.length;
            for (let i = 0; i < limit; i++) {
                const unit = DURATION_UNITS[i]!;
                const raw = duration[`${unit}s`];
                if (raw !== 0) {
                    parts.push(fmtUnit(signed ? Math.abs(raw) : raw, unit));
                    signed = true;
                }
            }
            if (style === "digital") {
                const totalSubNs =
                    BigInt(Math.abs(duration.milliseconds)) * 1_000_000n +
                    BigInt(Math.abs(duration.microseconds)) * 1_000n +
                    BigInt(Math.abs(duration.nanoseconds));
                const carrySec = totalSubNs / NANOSECONDS_PER_SECOND_BIGINT;
                const remNs = totalSubNs % NANOSECONDS_PER_SECOND_BIGINT;
                const totalSeconds =
                    BigInt(Math.abs(duration.seconds)) + carrySec;

                const h = hoursFormat!.format(Math.abs(duration.hours));
                const m = twoDigit!.format(Math.abs(duration.minutes));
                const s = twoDigit!.format(totalSeconds);
                const frac =
                    remNs > 0n
                        ? `.${remNs.toString().padStart(9, "0").replace(/0+$/, "")}`
                        : "";
                const prefix = !signed && duration.sign < 0 ? "-" : "";
                parts.push(`${prefix}${h}:${m}:${s}${frac}`);
                return listFormat.format(parts);
            }
            return parts.length === 0
                ? fmtUnit(0, "second")
                : listFormat.format(parts);
        },
    };
}

function computeDeltaSeconds(
    target: RelativeTimeTarget,
    now: RelativeTimeTarget | undefined
): { readonly seconds: number; readonly isDateOnly: boolean } {
    if (isInstant(target) || isZonedDateTime(target)) {
        let ref: Temporal.Instant | Temporal.ZonedDateTime;
        if (now === undefined) {
            ref = Temporal.Now.instant();
        } else if (isInstant(now) || isZonedDateTime(now)) {
            ref = now;
        } else {
            throw new TypeError(
                "Expected options.now to be a Temporal.Instant or Temporal.ZonedDateTime when target is an Instant or ZonedDateTime."
            );
        }
        return {
            seconds:
                Number(target.epochNanoseconds - ref.epochNanoseconds) / 1e9,
            isDateOnly: false,
        };
    }

    if (isPlainDate(target)) {
        let ref: Temporal.PlainDate;
        if (now === undefined) {
            ref = Temporal.Now.plainDateISO();
        } else if (isPlainDate(now)) {
            ref = now;
        } else {
            throw new TypeError(
                "Expected options.now to be a Temporal.PlainDate when target is a Temporal.PlainDate."
            );
        }
        const days = ref.until(target, { largestUnit: "day" }).days;
        return { seconds: days * SECONDS_PER_DAY, isDateOnly: true };
    }

    if (isPlainDateTime(target)) {
        let ref: Temporal.PlainDateTime;
        if (now === undefined) {
            ref = Temporal.Now.plainDateTimeISO();
        } else if (isPlainDateTime(now)) {
            ref = now;
        } else {
            throw new TypeError(
                "Expected options.now to be a Temporal.PlainDateTime when target is a Temporal.PlainDateTime."
            );
        }
        const diff = ref.until(target, { largestUnit: "second" });
        const seconds =
            diff.seconds +
            diff.milliseconds / 1e3 +
            diff.microseconds / 1e6 +
            diff.nanoseconds / 1e9;
        return { seconds, isDateOnly: false };
    }

    throw new TypeError(
        "Expected target to be a Temporal.Instant, Temporal.ZonedDateTime, Temporal.PlainDate, or Temporal.PlainDateTime."
    );
}

function selectAutoUnit(
    seconds: number,
    isDateOnly: boolean
): RelativeTimeUnit {
    const abs = Math.abs(seconds);
    if (!isDateOnly) {
        if (abs < SECONDS_PER_MINUTE) {
            return "second";
        }
        if (abs < SECONDS_PER_HOUR) {
            return "minute";
        }
        if (abs < SECONDS_PER_DAY) {
            return "hour";
        }
    }
    if (abs < SECONDS_PER_WEEK) {
        return "day";
    }
    if (abs < SECONDS_PER_MONTH) {
        return "week";
    }
    if (abs < SECONDS_PER_YEAR) {
        return "month";
    }
    return "year";
}

function roundSymmetric(n: number): number {
    return n === 0 ? 0 : Math.sign(n) * Math.round(Math.abs(n));
}

const AUTO_UNIT_ROLLOVER: Partial<
    Record<
        RelativeTimeUnit,
        { readonly threshold: number; readonly next: RelativeTimeUnit }
    >
> = {
    second: { threshold: 60, next: "minute" },
    minute: { threshold: 60, next: "hour" },
    hour: { threshold: 24, next: "day" },
    day: { threshold: 7, next: "week" },
    month: { threshold: 12, next: "year" },
};

function selectAutoUnitAndValue(
    seconds: number,
    isDateOnly: boolean
): { readonly unit: RelativeTimeUnit; readonly value: number } {
    let unit = selectAutoUnit(seconds, isDateOnly);
    let value = roundSymmetric(seconds / UNIT_DIVISORS[unit]);

    let rule = AUTO_UNIT_ROLLOVER[unit];
    while (rule !== undefined && Math.abs(value) >= rule.threshold) {
        unit = rule.next;
        value = roundSymmetric(seconds / UNIT_DIVISORS[unit]);
        rule = AUTO_UNIT_ROLLOVER[unit];
    }

    return { unit, value: value === 0 ? 0 : value };
}

/**
 * Formats the relative time between `target` and `now` using
 * `Intl.RelativeTimeFormat` with automatic unit selection and injectable `now`
 * for deterministic output.
 *
 * @param target - Target `Instant`, `ZonedDateTime`, `PlainDate`, or `PlainDateTime`.
 * @param options - Optional `now`, `locale` (default `"en-US"`), `style` (default `"long"`), `numeric` (default `"auto"`), and explicit `unit`.
 * @returns The localized relative time string (e.g., `"in 3 hours"`, `"2 days ago"`, `"yesterday"`).
 * @throws {TypeError} If `target` or `options.now` has an invalid or incompatible type, or `locale` is not a string.
 * @throws {RangeError} If `style`, `numeric`, `unit`, or `locale` is invalid.
 * @example
 * ```ts
 * import { formatRelative } from "stellar-time/relative";
 *
 * const now = Temporal.Instant.from("2026-06-15T12:00:00Z");
 * const target = Temporal.Instant.from("2026-06-15T15:00:00Z");
 * formatRelative(target, { now, locale: "en-US" }); // "in 3 hours"
 * ```
 */
export function formatRelative(
    target: RelativeTimeTarget,
    options?: RelativeTimeOptions
): string {
    assertOptionsObject(options);
    const { seconds, isDateOnly } = computeDeltaSeconds(target, options?.now);

    const locale = options?.locale ?? "en-US";
    assertString(locale, "options.locale");
    const style = options?.style ?? "long";
    assertString(style, "options.style");
    if (!VALID_RELATIVE_STYLES.has(style)) {
        throw new RangeError(
            `Invalid style "${String(style)}". Expected "long", "short", or "narrow".`
        );
    }
    const numeric = options?.numeric ?? "auto";
    assertString(numeric, "options.numeric");
    if (!VALID_RELATIVE_NUMERIC.has(numeric)) {
        throw new RangeError(
            `Invalid numeric option "${String(numeric)}". Expected "always" or "auto".`
        );
    }

    let unit: RelativeTimeUnit;
    let value: number;
    if (options?.unit !== undefined) {
        assertString(options.unit, "options.unit");
        if (!VALID_RELATIVE_UNITS.has(options.unit)) {
            throw new RangeError(
                `Invalid unit "${String(options.unit)}". Expected one of: year, quarter, month, week, day, hour, minute, second.`
            );
        }
        unit = options.unit;
        const rawValue = roundSymmetric(seconds / UNIT_DIVISORS[unit]);
        value = rawValue === 0 ? 0 : rawValue;
    } else {
        const selected = selectAutoUnitAndValue(seconds, isDateOnly);
        unit = selected.unit;
        value = selected.value;
    }

    const cacheKey = `${locale}|${style}|${numeric}`;
    const formatter = getOrCreateCached(
        relativeFormatCache,
        cacheKey,
        () => new Intl.RelativeTimeFormat(locale, { style, numeric })
    );

    return formatter.format(value, unit);
}

/**
 * Formats a `Temporal.Duration` into a localized human-readable string using
 * `Intl.DurationFormat`, with a zero-dependency `Intl.NumberFormat` /
 * `Intl.ListFormat` fallback on runtimes where `Intl.DurationFormat` is unavailable
 * (such as Node 22).
 *
 * @param duration - A `Temporal.Duration` instance.
 * @param options - Optional `locale` (default `"en-US"`) and `style` (`"long" | "short" | "narrow" | "digital"`, default `"long"`).
 * @returns The localized duration string (e.g., `"2 hours, 30 minutes"`).
 * @throws {TypeError} If `duration` is not a `Temporal.Duration` or `locale` is not a string.
 * @throws {RangeError} If `style` or `locale` is invalid.
 * @example
 * ```ts
 * import { formatDuration } from "stellar-time/relative";
 *
 * formatDuration(Temporal.Duration.from({ hours: 2, minutes: 30 }), {
 *     locale: "en-US",
 *     style: "short",
 * }); // "2 hr, 30 min"
 * ```
 */
export function formatDuration(
    duration: Temporal.Duration,
    options?: DurationFormatOptions
): string {
    assertDuration(duration, "duration");
    assertOptionsObject(options);

    const locale = options?.locale ?? "en-US";
    assertString(locale, "options.locale");
    const style = options?.style ?? "long";
    assertString(style, "options.style");
    if (!VALID_DURATION_STYLES.has(style)) {
        throw new RangeError(
            `Invalid style "${String(style)}". Expected "long", "short", "narrow", or "digital".`
        );
    }

    const DurationFormatCtor = (
        Intl as unknown as { DurationFormat?: DurationFormatConstructor }
    ).DurationFormat;
    const hasNative = typeof DurationFormatCtor === "function";
    const alwaysShowZeroSeconds = duration.blank && style !== "digital";
    const cacheKey = `${hasNative ? (alwaysShowZeroSeconds ? "native-zero" : "native") : "fallback"}|${locale}|${style}`;
    const formatter = getOrCreateCached(durationFormatCache, cacheKey, () =>
        hasNative
            ? new DurationFormatCtor(
                  locale,
                  alwaysShowZeroSeconds
                      ? { style, secondsDisplay: "always" }
                      : { style }
              )
            : createFallbackDurationFormatter(locale, style)
    );

    return formatter.format(duration);
}
