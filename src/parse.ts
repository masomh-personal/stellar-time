import { getOrCreateCached } from "./internal/cache.js";
import {
    assertFiniteNumber,
    assertOptionsObject,
    assertString,
} from "./internal/validation.js";

/**
 * Options for strict date parsing ({@link parsePlainDate} and {@link parsePlainDateTime}).
 */
export interface ParseDateOptions {
    /**
     * Safe integer added to two-digit `YY` tokens. Defaults to `2000` (`"26"` → `2026`).
     */
    readonly twoDigitYearBase?: number;
}

/**
 * Options for RFC 9557 {@link parseZonedDateTime}.
 */
export interface ParseZonedDateTimeOptions {
    /**
     * How to handle an offset conflict between the numeric offset and the IANA time zone annotation.
     * Defaults to `"reject"`.
     */
    readonly offset?: "ignore" | "use" | "prefer" | "reject";
    /**
     * How to resolve ambiguous or skipped local wall-clock times during DST transitions.
     * Defaults to `"compatible"`.
     */
    readonly disambiguation?: "compatible" | "earlier" | "later" | "reject";
}

type ParseToken =
    | "YYYY"
    | "YY"
    | "MM"
    | "M"
    | "DD"
    | "D"
    | "HH"
    | "H"
    | "hh"
    | "h"
    | "mm"
    | "m"
    | "ss"
    | "s"
    | "SSS"
    | "SSSSSS"
    | "SSSSSSSSS"
    | "A"
    | "a";

interface CompiledPattern {
    readonly regex: RegExp;
    readonly tokens: readonly ParseToken[];
}

interface ParsedFields {
    year?: number;
    month?: number;
    day?: number;
    hour24?: number;
    hour12?: number;
    minute?: number;
    second?: number;
    millisecond?: number;
    microsecond?: number;
    nanosecond?: number;
    meridiem?: "AM" | "PM";
}

const PARSE_TOKEN_REGEX =
    /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|dddd|ddd|dd|DD|D|HH|H|hh|h|mm|m|ss|s|SSSSSSSSS|SSSSSS|SSS|A|a|ZZ|Z|zzz/g;

const compiledPatternCache = new Map<string, CompiledPattern>();

const TOKEN_CAPTURE: Record<ParseToken, string> = {
    YYYY: "(-?\\d{4})",
    YY: "(\\d{2})",
    MM: "(\\d{2})",
    M: "(\\d{1,2})",
    DD: "(\\d{2})",
    D: "(\\d{1,2})",
    HH: "(\\d{2})",
    H: "(\\d{1,2})",
    hh: "(\\d{2})",
    h: "(\\d{1,2})",
    mm: "(\\d{2})",
    m: "(\\d{1,2})",
    ss: "(\\d{2})",
    s: "(\\d{1,2})",
    SSS: "(\\d{3})",
    SSSSSS: "(\\d{6})",
    SSSSSSSSS: "(\\d{9})",
    A: "(AM|PM)",
    a: "(am|pm)",
};

const DATE_PARSE_TOKENS = new Set<ParseToken>([
    "YYYY",
    "YY",
    "MM",
    "M",
    "DD",
    "D",
]);

const TIME_PARSE_TOKENS = new Set<ParseToken>([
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

const VALID_OFFSET_POLICIES = new Set(["ignore", "use", "prefer", "reject"]);
const VALID_DISAMBIGUATION = new Set([
    "compatible",
    "earlier",
    "later",
    "reject",
]);

function escapeRegexLiteral(literal: string): string {
    return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
            `Unclosed escape bracket "[" in parse pattern: "${pattern}".`
        );
    }
}

function compilePattern(
    pattern: string,
    allowedTokens: Set<ParseToken>,
    context: string
): CompiledPattern {
    const cacheKey = `${context}\0${pattern}`;
    return getOrCreateCached(compiledPatternCache, cacheKey, () => {
        validateBrackets(pattern);
        const tokens: ParseToken[] = [];
        let regexSource = "^";
        let lastIndex = 0;
        let variableToken: ParseToken | undefined;

        function appendLiteral(literal: string): void {
            // Empty escapes, digits and fixed-width fields cannot delimit two variable fields.
            if (/\D/.test(literal)) variableToken = undefined;
            regexSource += escapeRegexLiteral(literal);
        }

        for (const match of pattern.matchAll(PARSE_TOKEN_REGEX)) {
            const matchIndex = match.index;
            if (matchIndex > lastIndex) {
                appendLiteral(pattern.slice(lastIndex, matchIndex));
            }
            const escapedLiteral = match[1];
            if (escapedLiteral !== undefined) {
                appendLiteral(escapedLiteral);
            } else {
                const token = match[0] as ParseToken;
                if (!allowedTokens.has(token)) {
                    throw new RangeError(
                        `Token "${token}" is not supported in ${context}.`
                    );
                }
                if (token === "A" || token === "a") {
                    variableToken = undefined;
                } else if (token.length === 1) {
                    if (variableToken !== undefined) {
                        throw new RangeError(
                            `Ambiguous numeric fields "${variableToken}" and "${token}" in ${context}. Use a non-digit separator or fixed-width tokens.`
                        );
                    }
                    variableToken = token;
                }
                tokens.push(token);
                regexSource += TOKEN_CAPTURE[token];
            }
            lastIndex = matchIndex + match[0].length;
        }

        if (lastIndex < pattern.length) {
            regexSource += escapeRegexLiteral(pattern.slice(lastIndex));
        }
        regexSource += "$";

        return { regex: new RegExp(regexSource), tokens };
    });
}

function assignField<K extends keyof ParsedFields>(
    fields: ParsedFields,
    key: K,
    value: NonNullable<ParsedFields[K]>
): void {
    if (fields[key] !== undefined && fields[key] !== value) {
        throw new RangeError(
            `Conflicting values parsed for "${String(key)}": ${String(fields[key])} vs ${String(value)}.`
        );
    }
    fields[key] = value;
}

function extractFields(
    input: string,
    pattern: string,
    compiled: CompiledPattern,
    twoDigitYearBase: number
): ParsedFields {
    const match = compiled.regex.exec(input);
    if (match === null) {
        throw new RangeError(
            `Input "${input}" does not match pattern "${pattern}".`
        );
    }

    const fields: ParsedFields = {};
    for (let i = 0; i < compiled.tokens.length; i += 1) {
        const token = compiled.tokens[i] as ParseToken;
        const raw = match[i + 1] as string;

        switch (token) {
            case "YYYY":
                assignField(fields, "year", Number.parseInt(raw, 10));
                break;
            case "YY":
                assignField(
                    fields,
                    "year",
                    twoDigitYearBase + Number.parseInt(raw, 10)
                );
                break;
            case "MM":
            case "M":
                assignField(fields, "month", Number.parseInt(raw, 10));
                break;
            case "DD":
            case "D":
                assignField(fields, "day", Number.parseInt(raw, 10));
                break;
            case "HH":
            case "H":
                assignField(fields, "hour24", Number.parseInt(raw, 10));
                break;
            case "hh":
            case "h":
                assignField(fields, "hour12", Number.parseInt(raw, 10));
                break;
            case "mm":
            case "m":
                assignField(fields, "minute", Number.parseInt(raw, 10));
                break;
            case "ss":
            case "s":
                assignField(fields, "second", Number.parseInt(raw, 10));
                break;
            case "SSS":
            case "SSSSSS":
            case "SSSSSSSSS":
                assignField(fields, "millisecond", Number(raw.slice(0, 3)));
                if (raw.length >= 6) {
                    assignField(fields, "microsecond", Number(raw.slice(3, 6)));
                }
                if (raw.length === 9) {
                    assignField(fields, "nanosecond", Number(raw.slice(6)));
                }
                break;
            case "A":
            case "a":
                assignField(
                    fields,
                    "meridiem",
                    raw.toUpperCase() as "AM" | "PM"
                );
                break;
        }
    }

    return fields;
}

function resolveTwoDigitYearBase(options?: ParseDateOptions): number {
    assertOptionsObject(options);
    const { twoDigitYearBase: base = 2000 } = options ?? {};
    assertFiniteNumber(base, "options.twoDigitYearBase");
    if (!Number.isSafeInteger(base)) {
        throw new RangeError(
            "Expected options.twoDigitYearBase to be a safe integer."
        );
    }
    return base;
}

function resolveHour(fields: ParsedFields): number {
    if (fields.hour24 !== undefined && fields.hour12 !== undefined) {
        throw new RangeError(
            "Pattern cannot combine 24-hour (HH/H) and 12-hour (hh/h) tokens."
        );
    }
    if (fields.hour12 !== undefined) {
        if (fields.meridiem === undefined) {
            throw new RangeError(
                '12-hour tokens ("hh"/"h") require a meridiem token ("A" or "a").'
            );
        }
        if (fields.hour12 < 1 || fields.hour12 > 12) {
            throw new RangeError(
                `12-hour value must be between 1 and 12, received ${String(fields.hour12)}.`
            );
        }
        if (fields.meridiem === "AM") {
            return fields.hour12 === 12 ? 0 : fields.hour12;
        }
        return fields.hour12 === 12 ? 12 : fields.hour12 + 12;
    }
    if (fields.hour24 !== undefined) {
        if (fields.hour24 < 0 || fields.hour24 > 23) {
            throw new RangeError(
                `24-hour value must be between 0 and 23, received ${String(fields.hour24)}.`
            );
        }
        if (fields.meridiem !== undefined) {
            const expected = fields.hour24 < 12 ? "AM" : "PM";
            if (fields.meridiem !== expected) {
                throw new RangeError(
                    `24-hour value ${String(fields.hour24)} conflicts with meridiem "${fields.meridiem}".`
                );
            }
        }
        return fields.hour24;
    }
    throw new RangeError(
        'Time pattern must include an hour token ("HH", "H", "hh", or "h").'
    );
}

/**
 * Strictly parses a date string into a `Temporal.PlainDate` using `pattern`.
 *
 * Rejects invalid calendar dates (such as `"2026-02-30"`) with `RangeError`
 * rather than silently rolling over. Each numeric run may contain at most
 * one variable-width field: use `YYYYMMDD` or `YYYY-M-D` instead of `YYYYMD`.
 *
 * @param input - Input string to parse.
 * @param pattern - Pattern composed of `YYYY`, `YY`, `MM`, `M`, `DD`, `D`, and `[...]` literals.
 * @param options - Optional `twoDigitYearBase` (default `2000`).
 * @returns The parsed `Temporal.PlainDate`.
 * @throws {TypeError} If `input` or `pattern` is not a string or option types are invalid.
 * @throws {RangeError} If the pattern is invalid or ambiguous, the input does not match, the date is invalid, or the year base is not a safe integer.
 * @example
 * ```ts
 * import { parsePlainDate } from "stellar-time/parse";
 *
 * parsePlainDate("2026-06-15", "YYYY-MM-DD");
 * ```
 */
export function parsePlainDate(
    input: string,
    pattern: string,
    options?: ParseDateOptions
): Temporal.PlainDate {
    assertString(input, "input");
    assertString(pattern, "pattern");
    const yearBase = resolveTwoDigitYearBase(options);
    const compiled = compilePattern(
        pattern,
        DATE_PARSE_TOKENS,
        "parsePlainDate"
    );
    const fields = extractFields(input, pattern, compiled, yearBase);

    if (
        fields.year === undefined ||
        fields.month === undefined ||
        fields.day === undefined
    ) {
        throw new RangeError(
            "parsePlainDate pattern must include year, month, and day tokens."
        );
    }

    return Temporal.PlainDate.from(
        { year: fields.year, month: fields.month, day: fields.day },
        { overflow: "reject" }
    );
}

/**
 * Strictly parses a time string into a `Temporal.PlainTime` using `pattern`.
 * Use at most one variable-width field per numeric run (`Hmm` or `H:m`, not `Hm`).
 * A 12-hour clock requires a meridiem. Omitted sub-hour fields default to zero.
 * Fractional seconds use the longest matching token and require exactly
 * three, six or nine digits. Repeated fields must agree at shared precision.
 *
 * @param input - Input string to parse.
 * @param pattern - Pattern composed of `HH`, `H`, `hh`, `h`, `mm`, `m`, `ss`, `s`, `SSS`, `SSSSSS`, `SSSSSSSSS`, `A`, `a`, and `[...]` literals.
 * @returns The parsed `Temporal.PlainTime`.
 * @throws {TypeError} If `input` or `pattern` is not a string.
 * @throws {RangeError} If the pattern is invalid or ambiguous, the input does not match, or time fields are invalid.
 * @example
 * ```ts
 * import { parsePlainTime } from "stellar-time/parse";
 *
 * parsePlainTime("02:30 PM", "hh:mm A"); // 14:30:00
 * parsePlainTime("14:30:00.123456", "HH:mm:ss.SSSSSS").microsecond; // 456
 * ```
 */
export function parsePlainTime(
    input: string,
    pattern: string
): Temporal.PlainTime {
    assertString(input, "input");
    assertString(pattern, "pattern");
    const compiled = compilePattern(
        pattern,
        TIME_PARSE_TOKENS,
        "parsePlainTime"
    );
    const fields = extractFields(input, pattern, compiled, 2000);
    const hour = resolveHour(fields);

    return Temporal.PlainTime.from(
        {
            hour,
            minute: fields.minute ?? 0,
            second: fields.second ?? 0,
            millisecond: fields.millisecond ?? 0,
            microsecond: fields.microsecond ?? 0,
            nanosecond: fields.nanosecond ?? 0,
        },
        { overflow: "reject" }
    );
}

const DATETIME_PARSE_TOKENS = new Set<ParseToken>([
    ...DATE_PARSE_TOKENS,
    ...TIME_PARSE_TOKENS,
]);

/**
 * Strictly parses a date-time string into a `Temporal.PlainDateTime` using `pattern`.
 *
 * Rejects invalid calendar dates (such as `"2026-02-30 12:00"`) and invalid
 * clock times with `RangeError`. Use at most one variable-width field per
 * numeric run, including runs spanning both date and time fields.
 * Fraction tokens `SSS`, `SSSSSS` and `SSSSSSSSS` require exactly 3, 6
 * and 9 digits respectively. Omitted lower precision defaults to zero.
 *
 * @param input - Input string to parse.
 * @param pattern - Pattern composed of date, time, and `[...]` literal tokens.
 * @param options - Optional `twoDigitYearBase` (default `2000`).
 * @returns The parsed `Temporal.PlainDateTime`.
 * @throws {TypeError} If `input` or `pattern` is not a string or option types are invalid.
 * @throws {RangeError} If the pattern is invalid or ambiguous, the input does not match, date/time fields are invalid, or the year base is not a safe integer.
 * @example
 * ```ts
 * import { parsePlainDateTime } from "stellar-time/parse";
 *
 * parsePlainDateTime("2026-06-15 14:30:05", "YYYY-MM-DD HH:mm:ss");
 * parsePlainDateTime("2026-06-15 14:30:05.123456789", "YYYY-MM-DD HH:mm:ss.SSSSSSSSS").nanosecond; // 789
 * ```
 */
export function parsePlainDateTime(
    input: string,
    pattern: string,
    options?: ParseDateOptions
): Temporal.PlainDateTime {
    assertString(input, "input");
    assertString(pattern, "pattern");
    const yearBase = resolveTwoDigitYearBase(options);
    const compiled = compilePattern(
        pattern,
        DATETIME_PARSE_TOKENS,
        "parsePlainDateTime"
    );
    const fields = extractFields(input, pattern, compiled, yearBase);

    if (
        fields.year === undefined ||
        fields.month === undefined ||
        fields.day === undefined
    ) {
        throw new RangeError(
            "parsePlainDateTime pattern must include year, month, and day tokens."
        );
    }
    const hour = resolveHour(fields);

    return Temporal.PlainDateTime.from(
        {
            year: fields.year,
            month: fields.month,
            day: fields.day,
            hour,
            minute: fields.minute ?? 0,
            second: fields.second ?? 0,
            millisecond: fields.millisecond ?? 0,
            microsecond: fields.microsecond ?? 0,
            nanosecond: fields.nanosecond ?? 0,
        },
        { overflow: "reject" }
    );
}

/**
 * Parses a zoned string using `Temporal.ZonedDateTime.from` with explicit
 * `offset` and `disambiguation` policies. Accepts Temporal's full grammar.
 *
 * @param input - RFC 9557 string containing a bracketed time zone annotation (e.g., `"2026-06-15T12:00:00-04:00[America/New_York]"`).
 * @param options - Optional `offset` (`"ignore" | "use" | "prefer" | "reject"`, default `"reject"`) and `disambiguation` (`"compatible" | "earlier" | "later" | "reject"`, default `"compatible"`).
 * @returns The parsed `Temporal.ZonedDateTime`.
 * @throws {TypeError} If `input` is not a string or option types are invalid.
 * @throws {RangeError} If the input or policy is invalid, or a policy rejects the offset or wall time.
 * @example
 * ```ts
 * import { parseZonedDateTime } from "stellar-time/parse";
 *
 * parseZonedDateTime("2026-06-15T12:00:00-04:00[America/New_York]");
 * ```
 */
export function parseZonedDateTime(
    input: string,
    options?: ParseZonedDateTimeOptions
): Temporal.ZonedDateTime {
    assertString(input, "input");
    assertOptionsObject(options);
    const { offset = "reject", disambiguation = "compatible" } = options ?? {};
    assertString(offset, "options.offset");
    if (!VALID_OFFSET_POLICIES.has(offset)) {
        throw new RangeError(
            `Invalid offset option "${String(offset)}". Expected "ignore", "use", "prefer", or "reject".`
        );
    }
    assertString(disambiguation, "options.disambiguation");
    if (!VALID_DISAMBIGUATION.has(disambiguation)) {
        throw new RangeError(
            `Invalid disambiguation option "${String(disambiguation)}". Expected "compatible", "earlier", "later", or "reject".`
        );
    }
    return Temporal.ZonedDateTime.from(input, { offset, disambiguation });
}

/**
 * Parses an instant with `Z` or a numeric UTC offset using the full
 * `Temporal.Instant.from` string grammar.
 *
 * @param input - RFC 9557 / ISO 8601 instant string (e.g., `"2026-06-15T16:00:00Z"`).
 * @returns The parsed `Temporal.Instant`.
 * @throws {TypeError} If `input` is not a string.
 * @throws {RangeError} If `input` is not a valid instant string.
 * @example
 * ```ts
 * import { parseInstant } from "stellar-time/parse";
 *
 * parseInstant("2026-06-15T16:00:00Z");
 * ```
 */
export function parseInstant(input: string): Temporal.Instant {
    assertString(input, "input");
    return Temporal.Instant.from(input);
}

/**
 * Parses an ISO calendar date in the strict four-digit extended profile.
 * Rejects time components, annotations, signed years and invalid dates.
 *
 * @param input - Exactly `YYYY-MM-DD` using ASCII digits.
 * @returns The corresponding ISO `Temporal.PlainDate`.
 * @throws {TypeError} If `input` is not a string.
 * @throws {RangeError} If the syntax or calendar date is invalid.
 * @example
 * ```ts
 * import { parseIsoDate } from "stellar-time/parse";
 *
 * parseIsoDate("2024-02-29").dayOfYear; // 60
 * ```
 */
export function parseIsoDate(input: string): Temporal.PlainDate {
    assertString(input, "input");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input)) {
        throw new RangeError("Expected an ISO date in YYYY-MM-DD format.");
    }
    return Temporal.PlainDate.from(input);
}

/**
 * Parses an ISO 8601 extended week date. Week 53 is accepted only in week
 * years that have 53 weeks. O(1).
 *
 * @param input - `YYYY-Www-D` with a four-digit week year, week `01..53` and
 * weekday `1` (Monday) through `7` (Sunday).
 * @returns The ISO-calendar `Temporal.PlainDate`, which can fall in the
 * adjacent calendar year.
 * @throws {TypeError} If `input` is not a string.
 * @throws {RangeError} If the syntax is invalid or the week does not exist.
 * @example
 * ```ts
 * import { parseIsoWeekDate } from "stellar-time/parse";
 *
 * parseIsoWeekDate("2026-W53-5").toString(); // "2027-01-01"
 * ```
 */
export function parseIsoWeekDate(input: string): Temporal.PlainDate {
    assertString(input, "input");
    const match = /^(\d{4})-W(\d{2})-([1-7])$/.exec(input);
    const year = Number(match?.[1]);
    const week = Number(match?.[2]);
    if (!match || week < 1 || week > 53) {
        throw new RangeError(
            "Expected an ISO week date in YYYY-Www-D format with week 01–53 and weekday 1–7."
        );
    }
    // Week 1 contains January 4, so its Monday is January 4 minus (weekday - 1).
    const jan4 = new Temporal.PlainDate(year, 1, 4);
    const date = jan4.add({
        days: (week - 1) * 7 + Number(match[3]) - jan4.dayOfWeek,
    });
    if (date.yearOfWeek !== year) {
        throw new RangeError(`ISO week year ${match[1]} has no week 53.`);
    }
    return date;
}

/**
 * Parses a strict application profile of RFC 3339. Requires uppercase `T`,
 * seconds and a known offset. Rejects leap seconds, `-00:00` and annotations.
 *
 * @param input - `YYYY-MM-DDThh:mm:ss` with optional `.` and 1–9 fractional
 * digits, followed by uppercase `Z` or a numeric `±hh:mm` offset.
 * @returns The exact `Temporal.Instant` at nanosecond precision.
 * @throws {TypeError} If `input` is not a string.
 * @throws {RangeError} If the syntax, date, time or offset is invalid.
 * @example
 * ```ts
 * import { parseRfc3339Instant } from "stellar-time/parse";
 *
 * parseRfc3339Instant("1970-01-01T01:00:00.000000001+01:00").epochNanoseconds; // 1n
 * ```
 */
export function parseRfc3339Instant(input: string): Temporal.Instant {
    assertString(input, "input");
    if (
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(
            input
        ) ||
        input.endsWith("-00:00")
    ) {
        throw new RangeError(
            "Expected an RFC 3339 timestamp with YYYY-MM-DDThh:mm:ss, optional 1–9 fractional digits and a known Z or ±hh:mm offset."
        );
    }
    return Temporal.Instant.from(input);
}

/**
 * Parses the {@link parseRfc3339Instant} profile followed by one bracketed
 * named time zone. The offset must match the zone exactly at that instant:
 * `Z` means zero, and either matching offset selects its side of a fold.
 * Rejects gaps, numeric zone identifiers and extra annotations.
 *
 * @param input - Strict timestamp followed by a named zone such as `[America/New_York]`.
 * @returns An ISO `Temporal.ZonedDateTime` in the supplied zone.
 * @throws {TypeError} If `input` is not a string.
 * @throws {RangeError} If the timestamp or zone is invalid or their offsets disagree.
 * @example
 * ```ts
 * import { parseRfc9557ZonedDateTime } from "stellar-time/parse";
 *
 * const local = parseRfc9557ZonedDateTime("2026-11-01T01:30:00-05:00[America/New_York]");
 * local.toInstant().toString(); // "2026-11-01T06:30:00Z"
 * ```
 */
export function parseRfc9557ZonedDateTime(
    input: string
): Temporal.ZonedDateTime {
    assertString(input, "input");
    const open = input.indexOf("[");
    const zone = input.slice(open + 1, -1);
    if (
        open < 0 ||
        !input.endsWith("]") ||
        !/^[A-Za-z_][A-Za-z0-9_+/-]*$/.test(zone)
    ) {
        throw new RangeError(
            "Expected one bracketed named time zone after the RFC 3339 timestamp."
        );
    }
    const timestamp = input.slice(0, open);
    const zoned = parseRfc3339Instant(timestamp).toZonedDateTimeISO(zone);
    // ZonedDateTime.from treats Z as an instant and can round historical offsets.
    const offset = timestamp.endsWith("Z") ? "+00:00" : timestamp.slice(-6);
    if (zoned.offset !== offset) {
        throw new RangeError(
            `Offset ${offset} does not match ${zone} (${zoned.offset}) at this instant.`
        );
    }
    return zoned;
}
