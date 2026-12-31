import { getOrCreateCached } from "./internal/cache.js";
import { timeNanoseconds } from "./internal/dates.js";
import { DAY_NS, NS_PER_SECOND } from "./internal/limits.js";
import { pairWithNow } from "./internal/now.js";
import {
    assertDuration,
    assertNumber,
    assertOptionsObject,
    assertString,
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

type CalendarTarget = Exclude<RelativeTimeTarget, Temporal.Instant>;

/**
 * Required calendar reference and unit for {@link formatCalendarRelative}.
 * Locale, style and numeric display default to `"en-US"`, `"long"` and `"auto"`.
 *
 * @typeParam T - The target's Temporal class.
 * @example
 * ```ts
 * import { formatCalendarRelative, type CalendarRelativeOptions } from "stellar-time/relative";
 *
 * const now = Temporal.PlainDate.from("2024-02-01");
 * const options: CalendarRelativeOptions<Temporal.PlainDate> = { now, unit: "month" };
 * formatCalendarRelative(now.add({ days: 15 }), options); // "next month"
 * ```
 */
export interface CalendarRelativeOptions<
    T extends CalendarTarget = CalendarTarget,
> extends Pick<RelativeTimeOptions, "locale" | "style" | "numeric"> {
    /** Reference with the same class, calendar and, when zoned, time zone as the target. */
    readonly now: T;
    /** Calendar unit to count and display. `"day"` counts dates; the others round. */
    readonly unit: "year" | "month" | "week" | "day";
}

/**
 * Formatting style for {@link formatDuration}.
 */
export type DurationFormatStyle = "long" | "short" | "narrow" | "digital";

/**
 * Largest unit accepted by {@link DurationFormatOptions.largestUnit}, singular or plural.
 */
export type DurationBalanceUnit =
    | "year"
    | "month"
    | "week"
    | "day"
    | "hour"
    | "minute"
    | "second"
    | "millisecond"
    | "microsecond"
    | "nanosecond"
    | "years"
    | "months"
    | "weeks"
    | "days"
    | "hours"
    | "minutes"
    | "seconds"
    | "milliseconds"
    | "microseconds"
    | "nanoseconds";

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
    /**
     * Balance the duration up to this unit first, so that 5,400 seconds with
     * `"hour"` reads "1 hour, 30 minutes".
     */
    readonly largestUnit?: DurationBalanceUnit;
    /**
     * Show at most this many consecutive units, counting from the largest
     * nonzero one, rounding to nearest (ties away from zero). Weeks count only
     * when present or requested. Not available with `"digital"`.
     */
    readonly maxUnits?: number;
    /**
     * Reference date, required by `Temporal` to balance to or from years,
     * months or weeks.
     */
    readonly relativeTo?:
        | Temporal.PlainDate
        | Temporal.PlainDateTime
        | Temporal.ZonedDateTime;
}

const UNIT_NS: Record<RelativeTimeUnit, bigint> = {
    second: NS_PER_SECOND,
    minute: 60n * NS_PER_SECOND,
    hour: 3600n * NS_PER_SECOND,
    day: DAY_NS,
    week: 7n * DAY_NS,
    month: 30n * DAY_NS,
    quarter: 91n * DAY_NS,
    year: 365n * DAY_NS,
};

const VALID_RELATIVE_STYLES = new Set<string>(["long", "short", "narrow"]);
const VALID_RELATIVE_NUMERIC = new Set<string>(["always", "auto"]);
const VALID_RELATIVE_UNITS = new Set<string>(Object.keys(UNIT_NS));
const VALID_DURATION_STYLES = new Set<string>([
    "long",
    "short",
    "narrow",
    "digital",
]);

const relativeFormatCache = new Map<string, Intl.RelativeTimeFormat>();

type DurationFormatterLike = Pick<Intl.DurationFormat, "format">;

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

function createClockFormatter(locale: string) {
    const hours = new Intl.NumberFormat(locale, { useGrouping: false });
    const twoDigit = new Intl.NumberFormat(locale, {
        minimumIntegerDigits: 2,
        useGrouping: false,
    });
    const decimal = hours
        .formatToParts(1.5)
        .find((part) => part.type === "decimal")!.value;
    const separator =
        new Intl.DateTimeFormat(locale, {
            timeZone: "UTC",
            hourCycle: "h23",
            hour: "numeric",
            minute: "numeric",
        })
            .formatToParts(0)
            .find((part) => part.type === "literal")?.value ?? ":";

    return (duration: Temporal.Duration, signed: boolean): string => {
        const subNs =
            BigInt(Math.abs(duration.milliseconds)) * 1_000_000n +
            BigInt(Math.abs(duration.microseconds)) * 1_000n +
            BigInt(Math.abs(duration.nanoseconds));
        const seconds =
            BigInt(Math.abs(duration.seconds)) + subNs / NS_PER_SECOND;
        const remainder = subNs % NS_PER_SECOND;
        const fraction =
            remainder === 0n
                ? ""
                : decimal +
                  remainder
                      .toString()
                      .padStart(9, "0")
                      .replace(/0+$/, "")
                      .replace(/\d/g, (digit) => hours.format(Number(digit)));
        const sign = !signed && duration.sign < 0 ? -1 : 1;
        return [
            hours.format(sign * Math.abs(duration.hours)),
            twoDigit.format(Math.abs(duration.minutes)),
            twoDigit.format(seconds) + fraction,
        ].join(separator);
    };
}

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

    const clock =
        style === "digital" ? createClockFormatter(locale) : undefined;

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
            if (clock) {
                parts.push(clock(duration, signed));
                return listFormat.format(parts);
            }
            return parts.length === 0
                ? fmtUnit(0, "second")
                : listFormat.format(parts);
        },
    };
}

function computeDeltaNanoseconds(
    target: RelativeTimeTarget,
    now: RelativeTimeTarget | undefined
): bigint {
    const pair = pairWithNow(target, now, "target");
    if (pair.kind === "exact") {
        return pair.value.epochNanoseconds - pair.now.epochNanoseconds;
    }
    if (pair.kind === "date") {
        const days = pair.now
            .withCalendar("iso8601")
            .until(pair.value.withCalendar("iso8601")).days;
        return BigInt(days) * DAY_NS;
    }
    return timeNanoseconds(
        pair.now
            .withCalendar("iso8601")
            .until(pair.value.withCalendar("iso8601"), {
                largestUnit: "second",
            })
    );
}

function selectAutoUnit(abs: bigint, isDateOnly: boolean): RelativeTimeUnit {
    if (!isDateOnly) {
        if (abs < UNIT_NS.minute) {
            return "second";
        }
        if (abs < UNIT_NS.hour) {
            return "minute";
        }
        if (abs < UNIT_NS.day) {
            return "hour";
        }
    }
    if (abs < UNIT_NS.week) {
        return "day";
    }
    if (abs < UNIT_NS.month) {
        return "week";
    }
    if (abs < UNIT_NS.year) {
        return "month";
    }
    return "year";
}

function roundSymmetric(ns: bigint, unit: RelativeTimeUnit): number {
    const divisor = UNIT_NS[unit];
    const half = divisor / 2n;
    // BigInt division truncates toward zero. Even the full Instant span fits in safe integer seconds.
    return Number((ns + (ns < 0n ? -half : half)) / divisor);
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
    ns: bigint,
    isDateOnly: boolean
): { readonly unit: RelativeTimeUnit; readonly value: number } {
    let unit = selectAutoUnit(ns < 0n ? -ns : ns, isDateOnly);
    let value = roundSymmetric(ns, unit);

    let rule = AUTO_UNIT_ROLLOVER[unit];
    while (rule !== undefined && Math.abs(value) >= rule.threshold) {
        unit = rule.next;
        value = roundSymmetric(ns, unit);
        rule = AUTO_UNIT_ROLLOVER[unit];
    }

    return { unit, value };
}

function getRelativeFormatter({
    locale = "en-US",
    style = "long",
    numeric = "auto",
}: RelativeTimeOptions): Intl.RelativeTimeFormat {
    assertString(locale, "options.locale");
    assertString(style, "options.style");
    if (!VALID_RELATIVE_STYLES.has(style)) {
        throw new RangeError(
            `Invalid style "${String(style)}". Expected "long", "short", or "narrow".`
        );
    }
    assertString(numeric, "options.numeric");
    if (!VALID_RELATIVE_NUMERIC.has(numeric)) {
        throw new RangeError(
            `Invalid numeric option "${String(numeric)}". Expected "always" or "auto".`
        );
    }
    return getOrCreateCached(
        relativeFormatCache,
        `${locale}|${style}|${numeric}`,
        () => new Intl.RelativeTimeFormat(locale, { style, numeric })
    );
}

/**
 * Formats a calendar difference from `options.now` to `target`.
 *
 * With `unit: "day"` only the local calendar dates count, never the time of day:
 * 23:00 to 01:00 the next day is "tomorrow". For `"week"`, `"month"` and
 * `"year"`, Temporal rounds to the nearest whole unit, with ties away from zero
 * (`halfExpand`), and accounts for offset changes. Unlike {@link formatRelative},
 * this uses actual calendar days, months and years.
 *
 * @typeParam T - The target's Temporal class.
 * @param target - A `PlainDate`, `PlainDateTime` or `ZonedDateTime`.
 * @param options - Matching reference, calendar unit and optional display settings.
 * @returns A localized relative phrase in the requested unit.
 * @throws {TypeError} For missing or malformed options, unsupported or mismatched
 * Temporal classes, or non-string unit, locale, style or numeric settings.
 * @throws {RangeError} For mismatched calendars or time zones, invalid unit or
 * display settings, or a difference outside Temporal's supported range.
 * @example
 * ```ts
 * import { formatCalendarRelative } from "stellar-time/relative";
 *
 * const now = Temporal.ZonedDateTime.from("2026-06-15T23:00[America/New_York]");
 * const target = now.add({ hours: 2 }); // 01:00 on the next date.
 * formatCalendarRelative(target, { now, unit: "day" }); // "tomorrow"
 * ```
 */
export function formatCalendarRelative<T extends CalendarTarget>(
    target: T,
    options: CalendarRelativeOptions<NoInfer<T>>
): string {
    assertOptionsObject(options);
    if (options === undefined) {
        throw new TypeError("Expected options with now and unit.");
    }
    const { now, unit } = options;
    assertString(unit, "options.unit");
    if (
        unit !== "year" &&
        unit !== "month" &&
        unit !== "week" &&
        unit !== "day"
    ) {
        throw new RangeError(
            'Expected options.unit to be "year", "month", "week" or "day".'
        );
    }
    const rounding = {
        largestUnit: unit,
        smallestUnit: unit,
        roundingMode: "halfExpand",
    } as const;
    let difference: Temporal.Duration;
    if (isPlainDate(now) && isPlainDate(target)) {
        difference = now.until(target, rounding);
    } else if (isPlainDateTime(now) && isPlainDateTime(target)) {
        difference =
            unit === "day"
                ? datesBetween(now, target)
                : now.until(target, rounding);
    } else if (isZonedDateTime(now) && isZonedDateTime(target)) {
        if (now.timeZoneId !== target.timeZoneId) {
            throw new RangeError(
                "Expected target and options.now to have the same time zone."
            );
        }
        difference =
            unit === "day"
                ? datesBetween(now, target)
                : now.until(target, rounding);
    } else {
        throw new TypeError(
            "Expected target and options.now to be matching Temporal.PlainDate, PlainDateTime or ZonedDateTime values."
        );
    }
    return getRelativeFormatter(options).format(difference[`${unit}s`], unit);
}

// Calendar days ignore the clock. Mismatched calendars throw a `RangeError`.
function datesBetween(
    now: Temporal.PlainDateTime | Temporal.ZonedDateTime,
    target: Temporal.PlainDateTime | Temporal.ZonedDateTime
): Temporal.Duration {
    const from = now.toPlainDate();
    const to = target.toPlainDate();
    return from.until(to);
}

/**
 * Formats the relative time between `target` and `now` using
 * `Intl.RelativeTimeFormat` with automatic unit selection and injectable `now`
 * for deterministic output. Instants and zoned values compare elapsed time;
 * plain values compare ISO dates or wall times regardless of calendar.
 * Rounds to nearest, ties away from zero. Days are 24 hours; months, quarters
 * and years are fixed at 30, 91 and 365 days respectively.
 *
 * This measures elapsed time, not calendar days: 23:00 to 01:00 the next day is
 * "in 2 hours", or "today" with `unit: "day"`. Use
 * {@link formatCalendarRelative} to count calendar days and for calendar units
 * of variable length.
 *
 * @param target - Target `Instant`, `ZonedDateTime`, `PlainDate`, or `PlainDateTime`.
 * @param options - Optional `now`, `locale` (default `"en-US"`), `style` (default `"long"`), `numeric` (default `"auto"`), and explicit `unit`.
 * @returns The localized relative time string (e.g., `"in 3 hours"`, `"2 days ago"`, `"yesterday"`).
 * @throws {TypeError} For invalid options objects, incompatible target/reference
 * types, or non-string locale, style, numeric or unit options.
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
    const formatter = getRelativeFormatter(options ?? {});
    const { unit: explicitUnit, now } = options ?? {};

    if (explicitUnit !== undefined) {
        assertString(explicitUnit, "options.unit");
        if (!VALID_RELATIVE_UNITS.has(explicitUnit)) {
            throw new RangeError(
                `Invalid unit "${explicitUnit}". Expected one of: year, quarter, month, week, day, hour, minute, second.`
            );
        }
    }
    const ns = computeDeltaNanoseconds(target, now);
    const { unit, value } =
        explicitUnit === undefined
            ? selectAutoUnitAndValue(ns, isPlainDate(target))
            : { unit: explicitUnit, value: roundSymmetric(ns, explicitUnit) };

    return formatter.format(value, unit);
}

function toDurationUnit(value: unknown): DurationUnit {
    assertString(value, "options.largestUnit");
    const singular = value.replace(/s$/, "");
    const unit = DURATION_UNITS.find((candidate) => candidate === singular);
    if (unit === undefined) {
        throw new RangeError(
            `Invalid largestUnit "${value}". Expected one of: ${DURATION_UNITS.join(", ")}.`
        );
    }
    return unit;
}

function firstUnit(duration: Temporal.Duration): DurationUnit | undefined {
    return DURATION_UNITS.find((unit) => duration[`${unit}s`] !== 0);
}

function roundDuration(
    duration: Temporal.Duration,
    largestUnit: DurationUnit,
    smallestUnit: DurationUnit,
    relativeTo: DurationFormatOptions["relativeTo"]
): Temporal.Duration {
    try {
        return duration.round({
            largestUnit,
            smallestUnit,
            roundingMode: "halfExpand",
            ...(relativeTo === undefined ? {} : { relativeTo }),
        });
    } catch (error) {
        if (relativeTo !== undefined) throw error;
        throw new RangeError(
            "Balancing to or from years, months or weeks requires options.relativeTo."
        );
    }
}

function assertRelativeTo(value: unknown): void {
    if (
        value !== undefined &&
        !isPlainDate(value) &&
        !isPlainDateTime(value) &&
        !isZonedDateTime(value)
    ) {
        throw new TypeError(
            "Expected options.relativeTo to be a Temporal.PlainDate, PlainDateTime or ZonedDateTime."
        );
    }
}

// Applies `largestUnit`, then drops everything below the `maxUnits`th unit.
function balanceDuration(
    duration: Temporal.Duration,
    { largestUnit, maxUnits, relativeTo }: DurationFormatOptions
): Temporal.Duration {
    const largest =
        largestUnit === undefined ? undefined : toDurationUnit(largestUnit);
    const balanced =
        largest === undefined
            ? duration
            : roundDuration(duration, largest, "nanosecond", relativeTo);
    if (maxUnits === undefined) return balanced;
    assertNumber(maxUnits, "options.maxUnits");
    if (!Number.isSafeInteger(maxUnits) || maxUnits < 1) {
        throw new RangeError(
            "Expected options.maxUnits to be a positive integer."
        );
    }
    const first = firstUnit(balanced);
    if (first === undefined) return balanced;
    const chain = DURATION_UNITS.filter(
        (unit) =>
            unit !== "week" ||
            first === "week" ||
            largest === "week" ||
            balanced.weeks !== 0
    );
    const last = chain.indexOf(first) + maxUnits - 1;
    const dropped = chain.slice(last + 1);
    // Rounding only when it drops something keeps "2 weeks" free of relativeTo.
    if (dropped.every((unit) => balanced[`${unit}s`] === 0)) return balanced;
    return roundDuration(balanced, largest ?? first, chain[last]!, relativeTo);
}

/**
 * Formats a `Temporal.Duration` into a localized human-readable string using
 * `Intl.DurationFormat`, with a zero-dependency `Intl.NumberFormat` /
 * `Intl.ListFormat` fallback on runtimes where `Intl.DurationFormat` is unavailable
 * (such as Node 22). Digital fallback uses localized digits, signs, decimals
 * and clock separators; exact punctuation depends on host locale data.
 *
 * @param duration - A `Temporal.Duration` instance.
 * @param options - Optional `locale` (default `"en-US"`), `style` (`"long" | "short" | "narrow" | "digital"`, default `"long"`), `largestUnit`, `maxUnits` and `relativeTo`. Without the last three the fields are shown as they are.
 * @returns The localized duration string (e.g., `"2 hours, 30 minutes"`).
 * @throws {TypeError} For invalid durations, invalid options objects or non-string locale or style.
 * @throws {RangeError} If `style`, `locale`, `largestUnit` or `maxUnits` is invalid, `maxUnits` is combined with `"digital"`, or balancing calendar units lacks `relativeTo`.
 * @example
 * ```ts
 * import { formatDuration } from "stellar-time/relative";
 *
 * formatDuration(Temporal.Duration.from({ hours: 2, minutes: 30 }), {
 *     locale: "en-US",
 *     style: "short",
 * }); // "2 hr, 30 min"
 *
 * formatDuration(Temporal.Duration.from({ seconds: 5400 }), { largestUnit: "hour" }); // "1 hour, 30 minutes"
 * ```
 */
export function formatDuration(
    duration: Temporal.Duration,
    options?: DurationFormatOptions
): string {
    assertDuration(duration, "duration");
    assertOptionsObject(options);

    const { locale = "en-US", style = "long" } = options ?? {};
    assertString(locale, "options.locale");
    assertString(style, "options.style");
    if (!VALID_DURATION_STYLES.has(style)) {
        throw new RangeError(
            `Invalid style "${String(style)}". Expected "long", "short", "narrow", or "digital".`
        );
    }

    if (style === "digital" && options?.maxUnits !== undefined) {
        throw new RangeError(
            'options.maxUnits cannot be used with "digital" style.'
        );
    }
    assertRelativeTo(options?.relativeTo);
    const shown = balanceDuration(duration, options ?? {});

    // Node 22 lacks Intl.DurationFormat, so check at runtime.
    const DurationFormatCtor: typeof Intl.DurationFormat | undefined =
        Intl.DurationFormat;
    const hasNative = typeof DurationFormatCtor === "function";
    const alwaysShowZeroSeconds = shown.blank && style !== "digital";
    const nativeKind = alwaysShowZeroSeconds ? "native-zero" : "native";
    const cacheKey = `${hasNative ? nativeKind : "fallback"}|${locale}|${style}`;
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

    return formatter.format(shown);
}
