import { getOrCreateCached } from "./internal/cache.js";
import { type FormatterCache, monthName } from "./internal/names.js";
import {
    hasToken,
    TOKEN_PATTERN,
    validateBrackets,
} from "./internal/pattern.js";
import {
    assertDisambiguation,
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
    /**
     * BCP 47 locale of `MMMM` and `MMM` month names. Defaults to `"en-US"`.
     */
    readonly locale?: string;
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
    | "MMMM"
    | "MMM"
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

type MonthNameToken = "MMMM" | "MMM";

/** Regex source, or a name token to fill in per input. An object, so that no literal can pass for one. */
type RegexPart = string | MonthNames;

interface MonthNames {
    /** Case-folded name to month number. */
    readonly byName: ReadonlyMap<string, number>;
    /** Longest input text that can fold to one of the names. */
    readonly maxLength: number;
}

interface CompiledPattern {
    /** Longest input the pattern can match, in UTF-16 code units. */
    readonly maxInputLength: number;
    /** The matcher for `input`; only month names make it depend on the input. */
    readonly regexFor: (input: string) => RegExp;
    readonly tokens: readonly ParseToken[];
    readonly locale: string;
    readonly months: ReadonlyMap<MonthNameToken, MonthNames>;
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

const nameFormatCache: FormatterCache = new Map();
const compiledPatternCache = new Map<string, CompiledPattern>();

const TOKEN_CAPTURE: Record<
    Exclude<ParseToken, MonthNameToken>,
    { readonly source: string; readonly maxLength: number }
> = {
    YYYY: { source: "(-?\\d{4})", maxLength: 5 },
    YY: { source: "(\\d{2})", maxLength: 2 },
    MM: { source: "(\\d{2})", maxLength: 2 },
    M: { source: "(\\d{1,2})", maxLength: 2 },
    DD: { source: "(\\d{2})", maxLength: 2 },
    D: { source: "(\\d{1,2})", maxLength: 2 },
    HH: { source: "(\\d{2})", maxLength: 2 },
    H: { source: "(\\d{1,2})", maxLength: 2 },
    hh: { source: "(\\d{2})", maxLength: 2 },
    h: { source: "(\\d{1,2})", maxLength: 2 },
    mm: { source: "(\\d{2})", maxLength: 2 },
    m: { source: "(\\d{1,2})", maxLength: 2 },
    ss: { source: "(\\d{2})", maxLength: 2 },
    s: { source: "(\\d{1,2})", maxLength: 2 },
    SSS: { source: "(\\d{3})", maxLength: 3 },
    SSSSSS: { source: "(\\d{6})", maxLength: 6 },
    SSSSSSSSS: { source: "(\\d{9})", maxLength: 9 },
    A: { source: "(AM|PM)", maxLength: 2 },
    a: { source: "(am|pm)", maxLength: 2 },
};

const DATE_PARSE_TOKENS = new Set<ParseToken>([
    "YYYY",
    "YY",
    "MMMM",
    "MMM",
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
const ASCII_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

function escapeRegexLiteral(literal: string): string {
    return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Uppercase text may drop differences such as Greek accents. Lowercasing,
// uppercasing and lowercasing again removes them from either case of input.
function foldCase(text: string, locale: string): string {
    return text
        .toLocaleLowerCase(locale)
        .toLocaleUpperCase(locale)
        .toLocaleLowerCase(locale)
        .normalize("NFC");
}

// Month names in the standalone, next-to-a-day and next-to-a-year forms, so
// that `format` output parses back. Some locales (Greek) only give the
// nominative next to a year.
function monthNames(token: MonthNameToken, locale: string): MonthNames {
    const style = token === "MMMM" ? "long" : "short";
    const byName = new Map<string, number>();
    let maxLength = 0;
    for (let month = 1; month <= 12; month++) {
        for (const beside of [undefined, "day", "year"] as const) {
            const name = foldCase(
                monthName(nameFormatCache, month, locale, style, beside),
                locale
            );
            if ((byName.get(name) ?? month) !== month) {
                throw new RangeError(
                    `Token "${token}" is ambiguous in locale "${locale}": two months are named "${name}".`
                );
            }
            byName.set(name, month);
            // Decomposed input is longer, and may carry accents that folding
            // removed from the name.
            maxLength = Math.max(maxLength, name.normalize("NFD").length * 2);
        }
    }
    return { byName, maxLength };
}

function isAscii(text: string): boolean {
    return !/\P{ASCII}/u.test(text);
}

// Longest first, so a name wins over its own prefix. `(?!)` never matches.
function alternation(
    names: Iterable<string>,
    toSource: (name: string) => string
): string {
    const longestFirst = [...names].sort((a, b) => b.length - a.length);
    const sources = longestFirst.map(toSource);
    return `(${sources.join("|") || "(?!)"})`;
}

// A regex cannot compare by locale, so list the parts of `input` that are
// month names. Literals around them stay case-sensitive.
function namesSource(
    input: string,
    { byName, maxLength }: MonthNames,
    locale: string
): string {
    const found = new Set<string>();
    for (let start = 0; start < input.length; start++) {
        const last = Math.min(start + maxLength, input.length);
        for (let end = start + 1; end <= last; end++) {
            const text = input.slice(start, end);
            if (byName.has(foldCase(text, locale))) found.add(text);
        }
    }
    return alternation(found, escapeRegexLiteral);
}

// The "i" flag would also ignore the case of literals.
function anyCaseSource(name: string): string {
    const chars = Array.from(name, (char) => {
        const upper = char.toUpperCase();
        return upper === char ? escapeRegexLiteral(char) : `[${char}${upper}]`;
    });
    return chars.join("");
}

// Replaces each month name part with its regex source, built once per token.
function fillNames(
    parts: readonly RegexPart[],
    sourceOf: (names: MonthNames) => string
): RegExp {
    const sources = new Map<MonthNames, string>();
    const filled = parts.map((part) => {
        if (typeof part === "string") return part;
        const source = sources.get(part) ?? sourceOf(part);
        sources.set(part, source);
        return source;
    });
    return new RegExp(filled.join(""));
}

// One regex for every ASCII input. Impossible for non-ASCII names, and for
// Turkic casing, where "I" is not the capital of "i".
function asciiNamesRegex(
    parts: readonly RegexPart[],
    months: CompiledPattern["months"],
    locale: string
): RegExp | undefined {
    const foldedLetters = foldCase(ASCII_LETTERS, locale);
    if (foldedLetters !== ASCII_LETTERS.toLowerCase()) return undefined;
    const names = [...months.values()].flatMap(({ byName }) => [
        ...byName.keys(),
    ]);
    if (!names.every(isAscii)) return undefined;
    return fillNames(parts, ({ byName }) =>
        alternation(byName.keys(), anyCaseSource)
    );
}

function buildMatcher(
    parts: readonly RegexPart[],
    months: CompiledPattern["months"],
    locale: string
): CompiledPattern["regexFor"] {
    if (months.size === 0) {
        const regex = new RegExp(parts.join(""));
        return () => regex;
    }
    const asciiRegex = asciiNamesRegex(parts, months, locale);
    return (input) => {
        // Non-ASCII text such as "ſ" can fold to an ASCII name.
        if (asciiRegex && isAscii(input)) return asciiRegex;
        return fillNames(parts, (names) => namesSource(input, names, locale));
    };
}

function compilePattern(
    pattern: string,
    allowedTokens: Set<ParseToken>,
    context: string,
    locale = "en-US"
): CompiledPattern {
    const localized =
        allowedTokens.has("MMMM") && hasToken(pattern, ["MMMM", "MMM"]);
    const cacheKey = `${context}\0${localized ? locale : ""}\0${pattern}`;
    return getOrCreateCached(compiledPatternCache, cacheKey, () => {
        validateBrackets(pattern, "parse");
        const tokens: ParseToken[] = [];
        const months = new Map<MonthNameToken, MonthNames>();
        const parts: RegexPart[] = ["^"];
        let lastIndex = 0;
        let maxInputLength = 0;
        let variableToken: ParseToken | undefined;

        function appendLiteral(literal: string): void {
            // Empty escapes, digits and fixed-width fields cannot delimit two variable fields.
            if (/\D/.test(literal)) variableToken = undefined;
            maxInputLength += literal.length;
            parts.push(escapeRegexLiteral(literal));
        }

        function setVariable(token: ParseToken): void {
            if (variableToken !== undefined) {
                throw new RangeError(
                    `Ambiguous numeric fields "${variableToken}" and "${token}" in ${context}. Use a non-digit separator or fixed-width tokens.`
                );
            }
            variableToken = token;
        }

        for (const match of pattern.matchAll(TOKEN_PATTERN)) {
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
                if (token === "MMMM" || token === "MMM") {
                    const names =
                        months.get(token) ?? monthNames(token, locale);
                    // Names such as "6月" behave like variable-width numbers.
                    if (
                        [...names.byName.keys()].some((n) => /\p{Nd}/u.test(n))
                    ) {
                        setVariable(token);
                    } else {
                        variableToken = undefined;
                    }
                    months.set(token, names);
                    maxInputLength += names.maxLength;
                    parts.push(names);
                } else {
                    if (token === "A" || token === "a") {
                        variableToken = undefined;
                    } else if (token.length === 1) {
                        setVariable(token);
                    }
                    const capture = TOKEN_CAPTURE[token];
                    maxInputLength += capture.maxLength;
                    parts.push(capture.source);
                }
                tokens.push(token);
            }
            lastIndex = matchIndex + match[0].length;
        }

        if (lastIndex < pattern.length) {
            appendLiteral(pattern.slice(lastIndex));
        }
        parts.push("$");

        const regexFor = buildMatcher(parts, months, locale);
        return { maxInputLength, regexFor, tokens, locale, months };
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
    // Longer input cannot match, so it never reaches the name comparisons.
    const canMatch = input.length <= compiled.maxInputLength;
    const match = canMatch ? compiled.regexFor(input).exec(input) : null;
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
            case "MMMM":
            case "MMM":
                assignField(
                    fields,
                    "month",
                    // The regex only matches listed names.
                    compiled.months
                        .get(token)!
                        .byName.get(foldCase(raw, compiled.locale))!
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

function resolveDateOptions(options?: ParseDateOptions): {
    readonly yearBase: number;
    readonly locale: string;
} {
    assertOptionsObject(options);
    const { twoDigitYearBase: yearBase = 2000, locale = "en-US" } =
        options ?? {};
    assertFiniteNumber(yearBase, "options.twoDigitYearBase");
    if (!Number.isSafeInteger(yearBase)) {
        throw new RangeError(
            "Expected options.twoDigitYearBase to be a safe integer."
        );
    }
    assertString(locale, "options.locale");
    if (locale !== "en-US") {
        Intl.getCanonicalLocales(locale);
    }
    return { yearBase, locale };
}

function requireDate(
    { year, month, day }: ParsedFields,
    context: string
): { year: number; month: number; day: number } {
    if (year === undefined || month === undefined || day === undefined) {
        throw new RangeError(
            `${context} pattern must include year, month, and day tokens.`
        );
    }
    return { year, month, day };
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
 * rather than silently rolling over. `MMMM` and `MMM` match Gregorian month
 * names of `options.locale`, ignoring case. Each numeric run may contain at most
 * one variable-width field: use `YYYYMMDD` or `YYYY-M-D` instead of `YYYYMD`.
 *
 * @param input - Input string to parse.
 * @param pattern - Pattern composed of `YYYY`, `YY`, `MMMM`, `MMM`, `MM`, `M`, `DD`, `D`, and `[...]` literals.
 * @param options - Optional `twoDigitYearBase` (default `2000`) and `locale` (default `"en-US"`).
 * @returns The parsed `Temporal.PlainDate`.
 * @throws {TypeError} If `input` or `pattern` is not a string or option types are invalid.
 * @throws {RangeError} If the pattern is invalid or ambiguous, the input does not match, the date is invalid, the year base is not a safe integer, or `options.locale` is invalid or names two months alike.
 * @example
 * ```ts
 * import { parsePlainDate } from "stellar-time/parse";
 *
 * parsePlainDate("2026-06-15", "YYYY-MM-DD");
 * parsePlainDate("15 juin 2026", "D MMMM YYYY", { locale: "fr-FR" });
 * ```
 */
export function parsePlainDate(
    input: string,
    pattern: string,
    options?: ParseDateOptions
): Temporal.PlainDate {
    assertString(input, "input");
    assertString(pattern, "pattern");
    const { yearBase, locale } = resolveDateOptions(options);
    const compiled = compilePattern(
        pattern,
        DATE_PARSE_TOKENS,
        "parsePlainDate",
        locale
    );
    const fields = extractFields(input, pattern, compiled, yearBase);

    return Temporal.PlainDate.from(requireDate(fields, "parsePlainDate"), {
        overflow: "reject",
    });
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
 * @param options - Optional `twoDigitYearBase` (default `2000`) and `locale` (default `"en-US"`).
 * @returns The parsed `Temporal.PlainDateTime`.
 * @throws {TypeError} If `input` or `pattern` is not a string or option types are invalid.
 * @throws {RangeError} If the pattern is invalid or ambiguous, the input does not match, date/time fields are invalid, the year base is not a safe integer, or `options.locale` is invalid or names two months alike.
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
    const { yearBase, locale } = resolveDateOptions(options);
    const compiled = compilePattern(
        pattern,
        DATETIME_PARSE_TOKENS,
        "parsePlainDateTime",
        locale
    );
    const fields = extractFields(input, pattern, compiled, yearBase);

    const date = requireDate(fields, "parsePlainDateTime");
    const hour = resolveHour(fields);

    return Temporal.PlainDateTime.from(
        {
            ...date,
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
    assertDisambiguation(disambiguation, "disambiguation option");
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

const DURATION_TERMS = [
    ["years", "y|yr|yrs|year|years"],
    ["months", "mo|mos|mth|mths|month|months"],
    ["weeks", "w|wk|wks|week|weeks"],
    ["days", "d|day|days"],
    ["hours", "h|hr|hrs|hour|hours"],
    ["minutes", "m|min|mins|minute|minutes"],
    ["seconds", "s|sec|secs|second|seconds"],
    ["milliseconds", "ms|msec|msecs|millisecond|milliseconds"],
    ["microseconds", "us|\u00b5s|\u03bcs|microsecond|microseconds"],
    ["nanoseconds", "ns|nanosecond|nanoseconds"],
] as const;

type DurationTermUnit = (typeof DURATION_TERMS)[number][0];

const DURATION_UNIT_RANKS: ReadonlyMap<string, number> = new Map(
    DURATION_TERMS.flatMap(([, aliases], rank) =>
        aliases.split("|").map((alias) => [alias, rank] as const)
    )
);

// Nanoseconds of the units that may carry a decimal fraction.
const FRACTION_UNIT_NS: Partial<Record<DurationTermUnit, bigint>> = {
    hours: 3_600_000_000_000n,
    minutes: 60_000_000_000n,
    seconds: 1_000_000_000n,
};

const SUB_UNITS = [
    ["minutes", 60_000_000_000n],
    ["seconds", 1_000_000_000n],
    ["milliseconds", 1_000_000n],
    ["microseconds", 1_000n],
    ["nanoseconds", 1n],
] as const;

// One term and the separator after it: spaces, a comma, or none before a digit.
const DURATION_TERM =
    /(\d+)(?:\.(\d{1,9}))?[ \t]*([A-Za-z\u00b5\u03bc]+)([ \t]*,[ \t]*|[ \t]+|(?=\d)|$)/y;

function invalidDuration(input: string, reason: string): RangeError {
    return new RangeError(`Invalid duration "${input}": ${reason}`);
}

// Splits a decimal fraction of `unit` into the smaller units.
function addFraction(
    fields: Partial<Record<DurationTermUnit, number>>,
    unit: DurationTermUnit,
    fraction: string,
    input: string
): void {
    const size = FRACTION_UNIT_NS[unit];
    if (size === undefined) {
        throw invalidDuration(
            input,
            "decimals are allowed only for hours, minutes and seconds."
        );
    }
    let remainder = (BigInt(fraction) * size) / 10n ** BigInt(fraction.length);
    for (const [name, ns] of SUB_UNITS) {
        if (ns >= size) continue;
        const count = remainder / ns;
        if (count > 0n) fields[name] = Number(count);
        remainder %= ns;
    }
}

/**
 * Parses an ISO 8601 duration or English units such as `"1h 30m"`, `"90 min"`
 * or `"2 days, 3 hours"`.
 *
 * `m` always means minutes; write months as `mo`, `mth` or `month` (a capital
 * `M` on its own is rejected). Units run from largest to smallest, each at most
 * once, separated by spaces, a comma or nothing (`"1h30m"`). A decimal is
 * allowed only on a final hour, minute or second. Values are not rebalanced: `"90 min"` is `PT90M`.
 * Negative durations are accepted in ISO 8601 form only.
 *
 * This reads typed input, not `formatDuration` output: narrow styles write
 * months as `m`. To store a duration and read it back, use
 * `duration.toString()`.
 *
 * @param input - The duration text.
 * @returns A `Temporal.Duration`.
 * @throws {TypeError} If `input` is not a string.
 * @throws {RangeError} For empty, unknown, repeated, out of order or out of range input.
 * @example
 * ```ts
 * import { parseDuration } from "stellar-time/parse";
 *
 * parseDuration("1h 30m").toString(); // "PT1H30M"
 * parseDuration("1.5 hours").toString(); // "PT1H30M"
 * parseDuration("P2DT4H").toString(); // "P2DT4H"
 * ```
 */
export function parseDuration(input: string): Temporal.Duration {
    assertString(input, "input");
    const text = input.trim();
    if (/^[+-]?p/i.test(text)) {
        try {
            return Temporal.Duration.from(text);
        } catch {
            throw invalidDuration(input, "not a valid ISO 8601 duration.");
        }
    }
    const fields: Partial<Record<DurationTermUnit, number>> = {};
    let index = 0;
    let previousRank = -1;
    do {
        DURATION_TERM.lastIndex = index;
        const match = DURATION_TERM.exec(text);
        if (!match) {
            throw invalidDuration(
                input,
                'expected numbers with units, such as "1h 30m", "90 min" or "PT1H30M".'
            );
        }
        const [, whole, fraction, name, separator] = match;
        if (name === "M") {
            throw invalidDuration(
                input,
                'capital "M" is ambiguous; use "m" for minutes or "mo" for months.'
            );
        }
        const rank = DURATION_UNIT_RANKS.get(name!.toLowerCase());
        if (rank === undefined) {
            throw invalidDuration(input, `unknown unit "${name}".`);
        }
        if (rank <= previousRank) {
            throw invalidDuration(
                input,
                "units must run from largest to smallest, each once."
            );
        }
        previousRank = rank;
        index = DURATION_TERM.lastIndex;
        const unit = DURATION_TERMS[rank]![0];
        const value = Number(whole);
        if (!Number.isSafeInteger(value)) {
            throw invalidDuration(input, "a value is too large.");
        }
        fields[unit] = value;
        if (fraction !== undefined) {
            if (index !== text.length) {
                throw invalidDuration(
                    input,
                    "only the last value may have a decimal."
                );
            }
            addFraction(fields, unit, fraction, input);
        }
        // A trailing comma is not a term.
        if (index === text.length && separator !== "") {
            throw invalidDuration(input, "unexpected trailing separator.");
        }
    } while (index < text.length);
    try {
        return Temporal.Duration.from(fields);
    } catch {
        throw invalidDuration(input, "a value is out of range.");
    }
}
