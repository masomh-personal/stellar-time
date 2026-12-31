# `stellar-time` Specification

This document defines the design contract, boundary validation rules, error semantics, calendar/DST invariants, token grammar, and caching constraints for `stellar-time`.

## v2.0.0 implementation contracts

These decisions supersede any conflicting v1 descriptions below.

- Options default only on `undefined`; reject null, arrays in place of objects, sparse lists and unsafe integer counts. Validate iterators before returning them. Constructors snapshot configuration. Derived Temporal values promise the base class, not an arbitrary subclass.
- Holiday years span −271821 through 275760 inclusive. Only representable observed dates are returned; custom resolvers are called only with representable years and must return the same date for the same year. Business dates use ISO in the configured zone. Working time is the set of instants whose date is a business day and whose clock belongs to `[start,end)`. Count both passes through a fold, no skipped time, and clip to the query. Arithmetic consumes actual nanoseconds in epoch order; zero retains the instant; return in the working zone with the input calendar (ISO for Instant).
- Zoned boundaries enclose the input, using the earliest and latest instant of the requested civil period, even when its instants are discontinuous. Fiscal calculations require calendars with consistently twelve months. DST detection is an offset heuristic, not an authoritative designation. Transition queries include political changes.
- Intervals require compatible classes, calendars and zones. Treat dates as discrete days, instants as discrete nanoseconds; closed maximum endpoints are valid. Clamp to a member, rejecting empty intervals. Partition by strictly positive advancing durations, clipping the final part. Calendar-unit cuts (years, months, weeks, days) are `start + n × step` from the interval start, not chained from the previous cut, so clamped month ends and DST-shifted wall times do not drift (Jan 31 by one month: Feb 28, Mar 31); exact time units chain identically. A cut on a skipped civil date resolves forward past the gap; if it then coincides with the following cut (as with daily steps), it is dropped, so parts stay nonempty. Iterate only represented civil days and actual elapsed hours; never advance beyond a terminal endpoint.
- Cron uses Vixie day matching: AND if either field starts with `*`, OR otherwise. Runs are distinct projected instants in epoch order, with the configured disambiguation; forward and reverse respect inclusive flags. Bounded schedules must not reject unrelated wall times outside the query.
- Recurrence is an RFC 5545 subset with explicit Temporal projection. DTSTART is the inclusive lower bound, selectors still apply. YEARLY day selectors expand across the year unless BYMONTH restricts them; ordinal weekdays are year-relative without BYMONTH. Deduplicate projected instants before COUNT; apply EXDATE after COUNT. Reject unrepresentable RRULE precision rather than truncating. Unreachable strides terminate.
- Reject ambiguous adjacent numeric parse fields; use separators or fixed widths. The input calendar governs numeric fields and localized names, overriding locale calendar extensions. Plain formatting is independent of host zone. Elapsed relative rounding is nearest, ties away from zero; calendar differences are opt-in.
- Unix seconds input uses the number's decimal representation rounded to nanoseconds (ties away from zero); numeric output can lose precision. Millisecond inputs are integral; Date and millisecond outputs floor to the preceding millisecond. Use bigint epoch nanoseconds for lossless interchange.

### v2 additions

- `eachInterval(interval, step)` lazily yields the same base-family partitions as `splitBy` (which collects it), with eager argument validation; a cut that moves backwards would throw during iteration. No arbitrary subtype preservation.
- `eachWorkingInterval(start, end, calendar?)` yields contiguous half-open `ZonedInterval` spans clipped to `[start,end)` in the configured zone (ISO dates). Like `businessHoursBetween`, both bounds accept `Instant | ZonedDateTime`. `subtractBusinessHours(start, duration, calendar?)` mirrors addition backwards. `nextWorkingTime(start, calendar?)` and `previousWorkingTime(start, calendar?)` return the nearest working instant at or after/before the input (inclusive, nanosecond precision). Arithmetic and navigation throw on range exhaustion or four years without work.
- `parseRfc3339Instant(input: string): Temporal.Instant` accepts a four-digit ISO date, uppercase T, required hh:mm:ss, optional 1–9 decimal digits and uppercase Z or numeric ±hh:mm (reject unknown -00:00 and leap seconds). `parseRfc9557ZonedDateTime(input: string): Temporal.ZonedDateTime` requires that profile plus a single bracketed named zone, matching offset including Z, no other annotations. `parseIsoDate(input: string): Temporal.PlainDate` accepts exactly YYYY-MM-DD. These are strict application profiles.
- Tokens `SSSSSS` and `SSSSSSSSS` extend `SSS`: fixed 6/9 digits of fractional seconds, longest match, truncate without rounding, zero-fill omitted lower precision.
- `formatIsoWeekDate(date: Temporal.PlainDate): string` (in `format`) and `parseIsoWeekDate(input: string): Temporal.PlainDate` (in `parse`) interchange ISO calendar dates as `YYYY-Www-D` (week years `0000..9999`, week 53 only in long years). Formatting rejects non-ISO calendars with `RangeError` rather than converting implicitly. `localeWeekSettings(locale: string): LocaleWeekSettings` (in `calendar`) returns frozen `{firstDay, weekend}` (weekend ascending, frozen) using `Intl.Locale.getWeekInfo()` or its legacy getter; throw an actionable Error if unavailable. No implicit locale defaults. ECMA-402 does not expose minimum days in the first week.
- Since 3.0.0, `formatCalendarRelative` with `unit: "day"` compares local calendar dates and ignores the time of day, so 23:00 to 01:00 the next day is "tomorrow". The rounding below applies to `week`, `month` and `year`.
- `formatCalendarRelative(target, options)` requires matching `PlainDate`, `PlainDateTime` or `ZonedDateTime` target and `options.now` (same calendar and zone), plus `unit: "year" | "month" | "week" | "day"` and optional `locale`, `numeric`, `style` as for `formatRelative`. Round the Temporal calendar difference with `halfExpand` in that unit; this accounts for variable month and local day lengths.

---

### v2.1 additions

- `format` accepts `PlainYearMonth` for year, month and literal tokens; other tokens throw `RangeError`. A pattern with `D`/`DD` uses the month name that `Intl` puts next to a day, unless that form contains a digit or whitespace.
- `parsePlainDate` and `parsePlainDateTime` accept `MMMM` and `MMM` with `options.locale` (default `"en-US"`): Gregorian standalone, next-to-a-day or next-to-a-year names, compared as whole names after locale case folding (so accents that uppercase text drops are ignored); literals stay case-sensitive. Names shared by two months throw `RangeError`; names containing digits count as variable-width numbers.
- `isToday` (not `Instant`), `isPast` and `isFuture` take an optional `now` paired as for `formatRelative`, compare ISO dates for plain values, and are strict.
- `isSameWeek` and `isSameQuarter` require one class; different calendars are never equal. `nextWeekday`/`previousWeekday` are strict and keep class, time and calendar.
- `bySetPosition` / `BYSETPOS`: nonempty integers in `-366..-1` or `1..366`, requiring another BY selector. Positions select from each period's complete date set before DTSTART, query, `until`, COUNT and EXDATE.
- Every export also has a `default` condition, so Node 22.12+ can `require()` the ES modules.

---

### v2.2 additions

- `createBusinessCalendar` takes `workingSchedule` (`timeZone`, `weekly` by ISO weekday, `overrides` by ISO date) instead of `workingHours`; times are `PlainTime` or `HH:mm[:ss]`, dates `PlainDate` or `YYYY-MM-DD`. `end` before `start` is overnight and belongs to the start date; `00:00`–`00:00` is the whole day; other equal pairs throw. A date's windows are its override, else none on a holiday, else the weekly list (weekends included). Overnight remainders are not affected by the next date's holiday or override. Windows that overlap, within a list or across midnight between consecutive weekdays or an override and its neighbouring dates, throw. Weekday keys are exactly `1`–`7`. Calendars without a schedule consult holiday rules only for time inside `workingHours`. Every working-time function counts instants whose local date and time are in that union. `workingHours` on such a calendar is the outer envelope; `workingSchedule` is absent on others. `isBusinessDay` ignores the schedule.
- `eachAvailableSlot(start, end, options)` (in `availability`) needs exactly one of `calendar`, `calendars` (since 2.3) or `open`, a positive time-only `duration`, and optionally `step` (default `duration`), `busy`, `bufferBefore`, `bufferAfter`, `minimumNotice`, `now`. Slot starts are `opening + n × step` in exact time, where windows are calendar windows (touching stay separate) or `open` intervals merged on overlap; a window split by a fold keeps one grid. A slot lies inside one window and `[start, end]`; busy time may not intersect the slot widened by the buffers. The clock is read only for `minimumNotice` without `now`. Gaps never start a slot and both fold passes are offered. `busy` and `open` are read and sorted up front and must be finite; calendar windows are generated lazily and sorted per day. With `open`, time is O(open log open + busy log busy + slots). With `c` calendars, `d` days read and `w` windows per day, it is O(busy log busy + c·d·w·(c + log w) + slots), plus the holiday rules of each year read (`calendar` is `c = 1`).
- `parseDuration` (in `parse`) accepts ISO 8601 (via `Temporal.Duration.from`) or unsigned English terms from largest to smallest unit, each once, separated by spaces, commas or nothing. It reads typed input, not `formatDuration` output, whose narrow style writes months as `m`. `m` is minutes, `mo`/`mth`/`month` months, a lone `M` throws. A decimal is allowed only on a final hour, minute or second.
- `formatDuration` options `largestUnit`, `maxUnits`, `relativeTo` use `Duration.round` with `halfExpand`. `maxUnits` counts consecutive units from the largest nonzero one (weeks only when present or requested); it conflicts with `digital`. `relativeTo` must be a `PlainDate`, `PlainDateTime` or `ZonedDateTime`. Without these options output is unchanged.
- `format` `strict: true` throws `RangeError` on any letter, in any script, outside `[...]` that is not part of a token, and on adjacent same-letter tokens. The default stays permissive.
- `parseCron` accepts `L` in day-of-month lists, `<weekday>L` and `<weekday>#1..5` in day-of-week lists, and `?` as a whole day field. `W` is rejected. `CronExpression` gains optional `lastDayOfMonth` and `nthDaysOfWeek`.
- `describeCron(cron)` (in `cron-description`) returns an English sentence without time zone; wording is not a stable contract.

---

### v2.3 additions

- `timezone.listTimeZones`, `format.formatRange`, `holidays`, `recurrence-description` and recurrence sets; `eachOccurrenceInterval`; `nthWeekdays`; `availability` `calendars`; cron `repeatedTimes`.
- Output change: Greek month names without a day are nominative.
- Contracts are in 3.4, 3.5, 3.10a, 3.10b, 3.11 and 3.12.

## 1. Architectural Invariants

1. **Zero Runtime Dependencies:** `"dependencies": {}` and `"peerDependencies": {}`.
2. **Native-First & Synchronous:** All public functions operate directly on `globalThis.Temporal` and native `Temporal.*` values. Zero top-level `await`, zero wrapper classes around Temporal's 8 built-in types, and zero in-library polyfill machinery.
3. **Pure ESM & Tree-Shakeable:** `"type": "module"`, `"sideEffects": false`, one subpath export per module (`stellar-time/<module>`) plus root barrel (`stellar-time`).
4. **TypeScript 7 Native Temporal Types:** Built with `"lib": ["ES2022", "ESNext.Temporal"]`, `"strict": true`, `"isolatedDeclarations": true`, `"erasableSyntaxOnly": true`, `"verbatimModuleSyntax": true`, `"noUncheckedIndexedAccess": true`, and `"exactOptionalPropertyTypes": true`.

---

## 2. Boundary Validation & Error Semantics

All public functions validate untrusted inputs at the boundary:

- **`TypeError`**: Thrown when an argument has the wrong runtime type (e.g., `null`, `undefined`, primitive where a `Temporal.*` object or `Date` is expected, non-string pattern or time zone ID, non-number epoch timestamp, or mismatched Temporal types in comparison functions).
- **`RangeError`**: Thrown when a value has the right type but is out of domain or invalid (e.g., `NaN` / `Infinity` timestamps, `new Date(NaN)`, invalid IANA time zone ID, invalid calendar date such as `2026-02-30`, `min` > `max` in `clamp`, `start` > `end` in `eachDayOfInterval`, empty array in `min`/`max`, invalid `weekStartsOn` outside `1..7`, invalid `inclusivity`, formatting an `Instant` with local wall-clock tokens without supplying `timeZone`, or input not matching a strict parse pattern).
- **`Error`**: Thrown by `assertTemporalSupport()` when Stage 4 `Temporal` is unavailable or by `localeWeekSettings()` when week information is unavailable.

Document each exception with a typed `@throws` tag. The API reference groups the error classes and conditions into one Throws section per function, including overloads.

---

## 3. Module Contracts

### 3.1 `stellar-time/probe`

- `hasTemporalSupport(): boolean` — Checks `typeof globalThis.Temporal?.ZonedDateTime?.prototype?.getTimeZoneTransition === "function"`. Never checks shallow `typeof Temporal !== "undefined"` and never depends on `Date.prototype.toTemporalInstant`.
- `assertTemporalSupport(): void` — Throws an actionable `Error` if `hasTemporalSupport()` returns `false`.

### 3.2 `stellar-time/compare`

Supported `TemporalComparable` types: `Temporal.Instant`, `Temporal.ZonedDateTime`, `Temporal.PlainDate`, `Temporal.PlainDateTime`, `Temporal.PlainTime`, `Temporal.PlainYearMonth`, and `Temporal.Duration`.

- Comparisons require both operands to be the same Temporal class; mixed types throw `TypeError`.
- `Temporal.Duration` comparisons require `Temporal.Duration.compare(a, b)` to succeed (durations with calendar units like years/months/weeks require a `relativeTo` and will throw `RangeError` natively if omitted).
- `compareTemporal<T>(a: T, b: T): -1 | 0 | 1` — Compatible with `Comparator<T>` (`stellar-ds/compare`).
- `isBefore`, `isAfter`, `isEqual` — Boolean predicates over `compareTemporal`.
- `isSameDay`, `isSameMonth`, `isSameYear` — Operate on date-bearing types (`PlainDate`, `PlainDateTime`, `ZonedDateTime`; `isSameMonth` and `isSameYear` also accept `PlainYearMonth`). Operands must be the same type; for `ZonedDateTime`, comparison uses each operand's own calendar date fields in its time zone.
- `isBetween(value, start, end, inclusivity = "[]")` — `inclusivity` is `"[]"` | `"[)"` | `"(]"` | `"()"`. Throws `RangeError` if `start > end` or if `inclusivity` is invalid.
- `min(values)`, `max(values)` — Accept `Iterable<T>`; throw `RangeError` on empty iterables.
- `clamp(value, minVal, maxVal)` — Throws `RangeError` if `minVal > maxVal`.
- `sortAsc(values)`, `sortDesc(values)` — Return a new sorted array without mutating the input, in O(n log n) time and O(n) space.

### 3.3 `stellar-time/calendar`

- `DayOfWeek`: `1 | 2 | 3 | 4 | 5 | 6 | 7` (ISO-8601: `1` = Monday, `7` = Sunday).
- `startOfDay` / `endOfDay`: Type-preserving day boundaries (DST-safe on 23h, 25h, and midnight-transition days for `ZonedDateTime`).
- `startOfWeek` / `endOfWeek`: Accept `PlainDate | PlainDateTime | ZonedDateTime` and optional `{ weekStartsOn?: DayOfWeek }` (default `1`). Return the same type:
    - `PlainDate` → boundary `PlainDate`.
    - `PlainDateTime` → boundary at `00:00:00` (`startOf*`) or `23:59:59.999999999` (`endOf*`).
    - `ZonedDateTime` → the earliest (`startOf*`) or latest (`endOf*`) representable instant whose local date is in the civil period, even when the zone visits that period discontinuously (e.g. America/Goose_Bay 1988-10-29 ends at `23:59:59.999999999-04:00`, after its second visit), and on 23-hour, 25-hour or midnight-transition days. See the v2 contracts above.
- `startOfMonth` / `endOfMonth`, `startOfQuarter` / `endOfQuarter`, `startOfYear` / `endOfYear`: Same type-preserving boundary semantics.
- `quarterOfYear(value): 1 | 2 | 3 | 4` — Accepts `PlainDate | PlainDateTime | ZonedDateTime | PlainYearMonth`.
- `fiscalYear`, `fiscalQuarter`, `startOfFiscalYear`, `endOfFiscalYear`, `startOfFiscalQuarter`, `endOfFiscalQuarter` — Fiscal calendar calculations parameterized by `{ startMonth?: number }` (`1..12`, default `1`). Requires a 12-month calendar year.
- `isWeekend(value, options?: { weekendDays?: readonly DayOfWeek[] }): boolean` — Defaults to `[6, 7]` (Saturday, Sunday).
- `isLeapYear(value: number | PlainDate | PlainDateTime | ZonedDateTime | PlainYearMonth): boolean` — For numbers, validates safe integer and computes ISO Gregorian leap year (`(y % 4 === 0 && y % 100 !== 0) || y % 400 === 0`); for Temporal values, delegates to `value.inLeapYear`.
- `eachDayOfInterval(start: PlainDate, end: PlainDate): Generator<PlainDate>` — Inclusive lazy generator. Throws `RangeError` if `start > end`.
- `eachDayOfMonth(yearMonth: PlainYearMonth): Generator<PlainDate>` — Lazy generator yielding day `1` through `daysInMonth`.
- `monthGrid(yearMonth: PlainYearMonth, options?: { weekStartsOn?: DayOfWeek; fixedWeeks?: boolean }): Temporal.PlainDate[][]` — Returns week rows of 7 `PlainDate` entries starting on `weekStartsOn` (default `1`). When `fixedWeeks` is `true`, always returns 6 rows (42 days) for stable calendar picker layouts.

### 3.4 `stellar-time/timezone`

- `isValidTimeZone(id: string): boolean` — Returns `true` if `id` is a valid time zone accepted by `Temporal.ZonedDateTime` / `Intl.DateTimeFormat`, `false` otherwise (non-strings return `false`).
- `inTimeZone(value: Instant | ZonedDateTime, timeZone: string): ZonedDateTime` — Converts to `timeZone`, validating `value` and `timeZone`.
- `getTimeZoneOffset(timeZone: string, at?: Instant): string` — Returns the offset string (e.g., `"-05:00"`, `"+05:30"`, `"+00:00"`) at `at` (defaults to `Temporal.Now.instant()`).
- `isDST(zdt: ZonedDateTime): boolean` — Determines whether `zdt` is currently in Daylight Saving Time using Stage 4 `Temporal` transition inspection: checks adjacent UTC offset transitions within ±1 year to distinguish oscillatory DST from one-way permanent standard-offset shifts (such as `Asia/Almaty` in 2024), then compares `zdt.offsetNanoseconds` against the minimum offset across surrounding ISO-year anchor points (`Jan 1`, `Jul 1`) and adjacent transition boundaries. Zones without oscillating transitions always return `false`.
- `nextDSTTransition(zdt: ZonedDateTime): ZonedDateTime | null` — Delegates to `zdt.getTimeZoneTransition("next")`.
- `previousDSTTransition(zdt: ZonedDateTime): ZonedDateTime | null` — Delegates to `zdt.getTimeZoneTransition("previous")`.
- `formatTimeZoneName(zdt: ZonedDateTime, options?: { locale?: string; style?: "short" | "long" | "shortOffset" | "longOffset" }): string` — Formats the time zone name via a bounded `Intl.DateTimeFormat` cache (`formatToParts`, extracting `timeZoneName`).
- `compareTimeZones(tzA: string, tzB: string, at?: Instant): number` — Returns `offsetSeconds(tzA) - offsetSeconds(tzB)` (positive when `tzA` is ahead of `tzB`) at `at` (defaults to `Temporal.Now.instant()`).
- `classifyWallTime(plainDateTime: PlainDateTime, timeZone: string): WallTimeClassification` — Classifies a local wall-clock time in `timeZone` as `"unique"`, `"ambiguous"` (fall-back fold), or `"skipped"` (spring-forward gap) and returns both `"earlier"` and `"later"` `ZonedDateTime` resolutions.
- `listTimeZones()`: a new sorted array of current IANA names with `UTC` and without `Etc/*`. A name the runtime does not accept keeps its former spelling.

### 3.5 `stellar-time/format`

- `format(value: FormattableTemporal, pattern: string, options?: FormatOptions): string`
- Supported input types: `PlainDate`, `PlainTime`, `PlainDateTime`, `ZonedDateTime`, `Instant`.
- Formatting an `Instant` requires `options.timeZone` if any local date/time/offset/zone token is present (or always when converting `Instant` to local wall-clock fields); omitting `timeZone` for an `Instant` throws `RangeError`.
- Requesting date tokens on `PlainTime` or time tokens on `PlainDate` or zone/offset tokens on plain types throws `RangeError` with an actionable message.
- **Token Grammar** (longest-match, `[...]` escapes literal text; unclosed `[` throws `RangeError`):
    - Year: `YYYY` (4-digit zero-padded, supports negative years), `YY` (last 2 digits)
    - Month: `MMMM` (localized full), `MMM` (localized short), `MM` (2-digit `01`–`12`), `M` (`1`–`12`)
    - Day of month: `DD` (`01`–`31`), `D` (`1`–`31`)
    - Weekday: `dddd` (localized long), `ddd` (localized short), `dd` (localized narrow)
    - Hour (24h): `HH` (`00`–`23`), `H` (`0`–`23`)
    - Hour (12h): `hh` (`01`–`12`), `h` (`1`–`12`)
    - Minute: `mm` (`00`–`59`), `m` (`0`–`59`)
    - Second: `ss` (`00`–`59`), `s` (`0`–`59`)
    - Millisecond: `SSS` (`000`–`999`)
    - Meridiem: `A` (`AM`/`PM`), `a` (`am`/`pm`)
    - Offset / Zone: `Z` (`+05:30` / `-05:00`), `ZZ` (`+0530` / `-0500`), `zzz` (localized short zone name via `Intl.DateTimeFormat`)
- **Caching Constraint:** `Intl.DateTimeFormat` instances are stored in a bounded LRU map (max 64 entries), and formatted ISO month and weekday names in another (max 1,024), to prevent unbounded memory growth.
- `formatRange(start, end, options?)`: two values of one class and calendar; `start > end` is a `RangeError`. `Instant` values, and zoned values in different zones, need `timeZone`. ISO values use Gregorian names. When a time is shown and the offset differs between the ends, both are written in full, each with its zone name. Options that do not fit the value type throw. Formatters are cached (bounded).

### 3.6 `stellar-time/parse`

- Strict pattern parsing (no silent rollover, e.g., `2026-02-30` throws `RangeError`):
    - `parsePlainDate(input: string, pattern: string, options?: ParseDateOptions): Temporal.PlainDate`
    - `parsePlainTime(input: string, pattern: string): Temporal.PlainTime`
    - `parsePlainDateTime(input: string, pattern: string, options?: ParseDateOptions): Temporal.PlainDateTime`
    - Supported tokens: `YYYY`, `YY` (resolved via `twoDigitYearBase`, default `2000` meaning `00`–`99` → `2000`–`2099`, configurable), `MM`, `M`, `DD`, `D`, `HH`, `H`, `hh`, `h`, `mm`, `m`, `ss`, `s`, `SSS`, `A`, `a`, and escaped `[...]`.
    - Input longer than the pattern can ever match is rejected before month names are compared.
    - Entire `input` must match `pattern` (anchored start-to-end). Ambiguous or conflicting fields (e.g., 12-hour `hh` without `A`/`a`, or both `HH` and `hh`) throw `RangeError`.
- Safe RFC 9557 helpers:
    - `parseZonedDateTime(input: string, options?: { offset?: "ignore" | "use" | "prefer" | "reject"; disambiguation?: "compatible" | "earlier" | "later" | "reject" }): Temporal.ZonedDateTime`
    - `parseInstant(input: string): Temporal.Instant`

### 3.7 `stellar-time/relative`

- `formatRelative(target: Instant | ZonedDateTime | PlainDate | PlainDateTime, options?: RelativeTimeOptions): string`
    - Wraps `Intl.RelativeTimeFormat` (bounded cache, max 64 entries).
    - Supports injectable `now` (matching type or `Instant`/`ZonedDateTime`) for 100% deterministic tests.
    - Supports `locale`, `style` (`"long" | "short" | "narrow"`), `numeric` (`"always" | "auto"`), and optional explicit `unit` (`"year" | "quarter" | "month" | "week" | "day" | "hour" | "minute" | "second"`).
    - Measures elapsed time, not calendar days: 23:00 to 01:00 the next day is "in 2 hours", or "today" with `unit: "day"`. `formatCalendarRelative` counts calendar days.
    - Auto-unit selection picks the largest human-readable unit based on elapsed seconds (for instants/zoned/date-time) or calendar days (for `PlainDate`).
- `formatDuration(duration: Temporal.Duration, options?: DurationFormatOptions): string`
    - Wraps `Intl.DurationFormat` (bounded cache, max 64 entries) with `locale` and `style` (`"long" | "short" | "narrow" | "digital"`), falling back to `Intl.NumberFormat` + `Intl.ListFormat` on runtimes without `Intl.DurationFormat` (e.g., Node 22).

### 3.8 `stellar-time/interop`

- `fromDate(date: Date): Temporal.Instant` — Validates `date instanceof Date` and `Number.isFinite(date.getTime())`. Uses `Temporal.Instant.fromEpochMilliseconds(date.getTime())` (zero reliance on `Date.prototype.toTemporalInstant`).
- `toDate(value: Temporal.Instant | Temporal.ZonedDateTime): Date` — Returns `new Date(value.epochMilliseconds)`.
- `fromUnixSeconds(seconds: number): Temporal.Instant` — Validates a finite number. Integers convert exactly; fractions use the number's decimal representation rounded to nanoseconds, ties away from zero.
- `toUnixSeconds(value: Temporal.Instant | Temporal.ZonedDateTime): number` — Returns epoch seconds including the fraction, to the nearest representable number.
- `fromUnixMilliseconds(ms: number): Temporal.Instant` — Validates finite integer (or finite number truncated/validated — specifically validates `Number.isFinite(ms)` and `Number.isInteger(ms)` or delegates to `Temporal.Instant.fromEpochMilliseconds`).
- `toUnixMilliseconds(value: Temporal.Instant | Temporal.ZonedDateTime): number` — Returns `value.epochMilliseconds`.

### 3.9 `stellar-time/interval`

- Immutable value factories (`Object.freeze`) supporting both half-open `"[)"` and closed `"[]"` bounds:
    - `dateRange(start: Temporal.PlainDate, end: Temporal.PlainDate, bounds?: IntervalBounds): DateRange` (defaults to `"[]"`)
    - `instantInterval(start: Temporal.Instant, end: Temporal.Instant, bounds?: IntervalBounds): InstantInterval` (defaults to `"[)"`)
    - `zonedInterval(start: Temporal.ZonedDateTime, end: Temporal.ZonedDateTime, bounds?: IntervalBounds): ZonedInterval` (defaults to `"[)"`; requires matching `timeZoneId`)
- `InstantInterval` and `ZonedInterval` operations operate on the unified discrete nanosecond lattice (`[startNs, exclEndNs)`), guaranteeing full algebraic consistency across `"[)"` and `"[]"` mixes. All binary, collection, and point operations on `ZonedInterval` enforce matching `timeZoneId` (throwing `RangeError` on mismatch).
- Predicates & set operations: `isEmptyInterval`, `intervalDuration`, `contains` (point or sub-interval), `overlaps`, `abuts`, `intersection`, `union`, `subtract`, `merge` (O(n log n) time, O(n) space), `gaps` (O(n log n) time and O(n) space, with linear cursor sweep and optional enclosing `bounds`), `subtractAll` (O((n + m) log(n + m)) time and O(n + m) space, two-pointer sweep), `intersectAll` (O((n + m) log(n + m)) time and O(n + m) space, two-pointer sweep), `clampInterval`, `splitBy`.
- Lazy iterators (with eager input validation and `Generator<T, void, undefined>` return types): `eachInterval(interval, step)`, `eachDay(DateRange | ZonedInterval)` and `eachHour(InstantInterval | ZonedInterval)` (DST-safe for `ZonedInterval`).

### 3.10 `stellar-time/business`

- `createBusinessCalendar(options?: BusinessCalendarOptions): BusinessCalendar` — Frozen calendar with forgery-proof private `WeakMap` branding, frozen immutable `weekendDays` (`ReadonlySet<DayOfWeek>`, default `[6, 7]`), holiday rules (`date`, `fixed` with strict month/day validation and standard Sat/Sun observance shifts `"none" | "nearestWeekday" | "followingMonday" | "precedingFriday"`, `nthWeekday` including `-1` for last, and `custom` resolvers) with bounded per-year caching, and `workingHours` (`start`, `end`, IANA `timeZone`).
- Business-day operations: `isHoliday`, `holidaysInYear`, `eachHoliday`, `isBusinessDay`, `nextBusinessDay`, `previousBusinessDay`, `addBusinessDays`, `subtractBusinessDays`, `countBusinessDays`, and lazy `eachBusinessDay` (with eager validation, O(1) holiday-free fast paths, non-ISO calendar normalization, and 4-year non-business-day termination guard).
- DST-safe SLA math: `addBusinessHours` and `businessHoursBetween` across IANA time zones (snapping spring-forward gap boundaries to the exact transition instant to prevent window inversion).
- Time complexity, for `h` holiday rules over `y` years: `countBusinessDays` is O(1) without rules, otherwise O(y·h). `addBusinessDays` and `subtractBusinessDays` are the same, plus single-day steps around each year boundary and over the final stretch. `addBusinessHours` and `businessHoursBetween` are O(d·w + t + y·h) for `d` days walked, `w` windows per day and `t` offset transitions.

### 3.10a `stellar-time/availability` and `stellar-time/cron-description`

See the v2.2 additions above.

- `eachAvailableSlot` takes exactly one of `calendar`, `calendars` or `open`. With `calendars`, slots fit where all are open and use the first one's zone; each common span's grid starts at the latest contributing window opening, so `calendars: [c]` equals `calendar: c`.

### 3.10b `stellar-time/holidays` and `stellar-time/recurrence-description`

- `easterSunday(year, { tradition })` returns an ISO date for 1583–9999. `easterHoliday(offsetDays, name?, options?)` is a `custom` rule that yields `null` outside those years; offsets are -366..366.
- `US_FEDERAL_HOLIDAYS`: the eleven holidays of current law, applied to every year (accurate from 2021).
- `describeRecurrence(ruleOrSet)`: English without a time zone. Wording is not stable, but no restriction is omitted.

### 3.11 `stellar-time/recurrence`

- `createRecurrenceRule(options: RecurrenceRuleOptions): RecurrenceRule` — Frozen DST-safe rule with forgery-proof private `WeakSet` branding supporting `daily`, `weekly`, `monthly`, and `yearly` frequencies, `interval`, `count` / `until`, cross-frequency `byWeekday`, `byMonthDay` (positive & negative), `byMonth`, `nthWeekday` (`1..5 | -1`), `exdates`, `disambiguation` (`"compatible" | "earlier" | "later" | "reject"`), and `weekStartsOn`. Conflicting/unsupported selector combinations and statically impossible `byMonth` + `byMonthDay` pairs throw `RangeError`.
- Per RFC 5545 §3.8.5.1, `count` bounds candidate rule occurrences generated before `exdates` filtering.
- Lazy query API (with eager validation, `Generator<Temporal.ZonedDateTime, void, undefined>` return types, O(1) fast-forward for unbounded rules, and 400-year empty-period termination guard): `occurrences`, `occurrencesBetween`, `nextOccurrence`, `previousOccurrence`.
- RFC 5545 `RRULE` interop: `parseRRule` (resolving date-only `UNTIL=YYYYMMDD` as local end-of-day in `dtstart.timeZoneId` and rejecting duplicate properties) and `toRRule`.
- `nthWeekdays`: nonzero `nth`, -5..5 within a month or -53..53 for yearly without `byMonth`; not combined with `nthWeekday`, `byWeekday` or `byMonthDay`.
- `createRecurrenceSet` returns a frozen `RecurrenceSet` that shares one time zone, lists each instant once, and applies set `exdates` to rules and `rdates`. A rule's `exdates` and `count` stay its own. Queries accept a rule or a set.
- `parseRecurrenceSet` supports `DTSTART`, `RRULE`, `RDATE` and `EXDATE`; local text times resolve the RFC 5545 (`compatible`) way. `formatRecurrenceSet` throws rather than lose meaning. It keeps instants and the time zone, not the calendar, and rejects rules with different `disambiguation`.
- Set queries merge `n` results from `k` rules in O(n·k) and seek extra dates by binary search. A `reject` rejection is thrown only after the results that come before it in the direction of the search.
- `eachOccurrenceInterval` yields every half-open `[occurrence, occurrence + duration)` overlapping `[start, end)`.

### 3.12 `stellar-time/cron`

- `parseCron(expression: string, options?: ParseCronOptions): CronExpression` — Frozen DST-safe cron schedule with forgery-proof private `WeakMap` branding supporting standard 5-field (`min hour dom month dow`), 6-field (`sec min hour dom month dow`), and `@yearly`/`@annually`/`@monthly`/`@weekly`/`@daily`/`@midnight`/`@hourly` presets, month/weekday names, ranges, lists, steps, Vixie DOM/DOW OR semantics, and static impossible month/day rejection.
- `matchesCron(cron, value)`, `nextCronRun(cron, after, options?)`, `previousCronRun(cron, before, options?)`, and lazy eager-validating `cronRunsBetween(cron, start, end)` — Field-level jumping (`month -> day -> hour -> minute -> second`) with 400-year search guard and DST transition lookback/lookahead protection.
- `repeatedTimes: "intervals"` runs expressions whose seconds, minute or hour field starts with `*` in both passes of a repeated wall time. It cannot be combined with `disambiguation: "reject"`.
