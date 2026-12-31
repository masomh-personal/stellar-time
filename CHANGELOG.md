# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [3.0.0] - 2026-12-31

Calendar days now count the calendar, and month names parse much faster.

**Why this is a major release:** the same input can now give a different result. Semantic versioning calls that a major, so nobody on `^2` gets it without choosing to.

**Why we changed it:** rounding called Monday 23:00 to Tuesday 01:00 "today". That is wrong for reminders and bookings, and the name `formatCalendarRelative` promises calendar days.

| `formatCalendarRelative` with `unit: "day"` | 2.x        | 3.0.0      |
| ------------------------------------------- | ---------- | ---------- |
| Monday 23:00 to Tuesday 01:00               | "today"    | "tomorrow" |
| Monday 08:00 to Monday 22:00                | "tomorrow" | "today"    |

**Who is affected**

- Callers of `formatCalendarRelative` with `unit: "day"` on `PlainDateTime` or `ZonedDateTime` values
- Callers of `parsePlainDate` or `parsePlainDateTime` whose pattern uses `MMMM` and also escapes `[MMMM]`, or does the same with `MMM` and `[MMM]`

Everyone else needs no code changes. The public types and exports match 2.3.0.

**What to do:** see the two changes below, including how to keep the old day count. The faster month-name parsing and the long-input fix ship only in 3.x.

### Breaking Changes

- **`formatCalendarRelative` with `unit: "day"` counts calendar dates.** For `PlainDateTime` and `ZonedDateTime` it no longer rounds to the nearest day. `PlainDate` targets, the `week`, `month` and `year` units and `formatRelative` are unchanged.
    - **Migrating:** if you want the old rounded count, use `now.until(target, { largestUnit: "day", smallestUnit: "day", roundingMode: "halfExpand" })` and format its `days` with `new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(days, "day")`. `numeric: "auto"`, the default here, reproduces the old wording such as "today" and "tomorrow".
- **Escaped month tokens are literal text.** 2.x read `[MMMM]` as a month name when the pattern also used `MMMM` (the same for `[MMM]` and `MMM`).
    - **Migrating:** if your input has a month name where the pattern escapes the token, change the input or the pattern.

### Performance

- Parsing `MMMM` and `MMM` in locales whose month names are ASCII, such as `en-US`, takes about 1 µs for ASCII input (before: 10 µs on Node 26 and 46 µs on Bun 1.5, on one machine).
- Formatted ISO month and weekday names are cached.

### Fixed

- Parsing rejects input longer than the pattern can match before comparing month names. A 100,000-character input took a second or more and now takes under a millisecond.

### Maintenance

- GitHub releases use the reviewed changelog entry. Publication stops before npm if it contains no change bullets.

[Full Changelog](https://github.com/masomh-personal/stellar-time/compare/v2.3.0...v3.0.0)

## [2.3.0] - 2026-12-25

Scheduling for more than one person and more than one rule: times when everyone is free, recurring series with extra and cancelled dates, holidays and date ranges.

### Added

- **Find a time everyone is free:** `eachAvailableSlot({ calendars })`, across time zones and holidays.
- **Recurring series:** `createRecurrenceSet`, `parseRecurrenceSet` and `formatRecurrenceSet` for several rules with `RDATE` and `EXDATE`.
- **Several ordinal weekdays:** `nthWeekdays`, such as the 1st and 3rd Tuesday (`BYDAY=1TU,3TU`).
- **Recurring busy time:** `eachOccurrenceInterval`.
- **Explain a recurrence:** `describeRecurrence` in the new `stellar-time/recurrence-description`.
- **Holidays:** `easterSunday` (western and Orthodox), `easterHoliday` and `US_FEDERAL_HOLIDAYS` in the new `stellar-time/holidays`.
- **Date ranges:** `formatRange`.
- **Time zone picker:** `listTimeZones`, with current IANA names.
- **Cron:** `repeatedTimes: "intervals"` runs interval jobs in both passes of a repeated hour.
- **Guide:** [Migrating from rrule](https://stellar-time.hamadeh.dev/guides/migrating-from-rrule/).

### Changed

- **Check before upgrading:** in Greek, `format` now writes a month without a day in the nominative (`Μάρτιος 2026`, before `Μαρτίου 2026`). Update tests or snapshots that compare it. `parse` accepts both.

### Fixed

- Parsing month names with the Scottish Gaelic (`gd`) locale no longer crashes Node 26.

## [2.2.0] - 2026-12-25

Scheduling and everyday dates: lunch breaks and overnight shifts, bookable appointment slots, typed durations like "1h 30m" and more cron syntax.

### Added

- **Business hours with lunch breaks, overnight shifts and one-off dates:** `createBusinessCalendar({ workingSchedule })`, with `"HH:mm"` strings or `Temporal.PlainTime`. Overlapping hours throw.
- **Available appointment slots:** `eachAvailableSlot` in the new `stellar-time/availability`, with buffers, step and minimum notice.
- **Parse "1h 30m":** `parseDuration` accepts English units (including `"1h30m"`) and ISO 8601.
- **Balanced durations:** `formatDuration` options `largestUnit`, `maxUnits` and `relativeTo`.
- **Strict format tokens:** `format(date, pattern, { strict: true })` throws on `yyyy` and suggests `YYYY`.
- **Cron:** `L`, `5L`, `MON#1` and `?`.
- **Explain a cron expression:** `describeCron` in the new `stellar-time/cron-description`.

Existing calls behave as before. `format` is about 0.4 kB gzip larger for the strict token check.

### Documentation

- Benchmarks rerun on the 2.2.0 code, with comparisons against croner, cron-parser, date-fns, Luxon and Day.js, including where `stellar-time` differs.

## [2.1.0] - 2026-12-24

`stellar-time` is now **the date and time toolkit for Temporal**. This release adds the everyday helpers you would expect when moving from date-fns, Moment, Luxon or Day.js, fixes some bugs and makes scheduling much faster. No exports or signatures were removed or broken.

### Added

- **Parse month names:** `parsePlainDate("June 15, 2026", "MMMM D, YYYY")`, with `options.locale` for other languages.
- **Format a year and month:** `format` accepts `Temporal.PlainYearMonth`, handy for calendar headers such as "June 2026".
- **Everyday checks:** `isToday`, `isPast`, `isFuture`, `isSameWeek`, `isSameQuarter`, `nextWeekday` and `previousWeekday`.
- **Recurrence:** `BYSETPOS` (`bySetPosition`), for rules such as "the last weekday of every month".
- **Migration guides:** [date-fns](https://stellar-time.hamadeh.dev/guides/migrating-from-date-fns/), [Moment](https://stellar-time.hamadeh.dev/guides/migrating-from-moment/), [Luxon](https://stellar-time.hamadeh.dev/guides/migrating-from-luxon/) and [Day.js](https://stellar-time.hamadeh.dev/guides/migrating-from-dayjs/).

### Changed

- **Check before upgrading:** in some languages, a month name next to a day now uses the correct grammatical form. Russian gives `15 июня` instead of `15 июнь`. Update any tests or snapshots that compare localized dates. English is unchanged.

### Performance

| Task                                             | Before | Now     |
| ------------------------------------------------ | ------ | ------- |
| Count business days over 10 years, with holidays | 6.2 ms | 0.14 ms |
| Add 2 million business days, with holidays       | 3.2 s  | 0.29 s  |
| 1,440 cron runs in New York                      | 6.4 ms | 2.9 ms  |

Measured on Node 26 on one machine.

### Fixed

- `require("stellar-time")` now works on Node 22.12 and later.
- `createBusinessCalendar()` no longer crashes on engines without the newer `Set` methods.
- `subtractBusinessHours` errors no longer mention `addBusinessHours`.

## [2.0.2] - 2026-12-14

### Added

- `bun run check:ci` runs local verification with the official Bun binary pinned by `.bun-version`, including CI's ICU data.

### Changed

- Updated the README to highlight documented exceptions and explain how to reproduce CI checks locally.

### Fixed

- Generated API pages now list error classes and conditions under one Throws heading per function, including overloads.

### Security

- Temporarily pin `css-what` to 8.1.0 in the docs site to address three moderate advisories until SVGO and `css-select` accept the patched version.

## [2.0.1] - 2026-12-13

### Added

- Isolated Playwright browser & Node SSR verification harness (`browser-verify/`, `bun run verify:browser`) verifying packed and published tarballs across Chromium, Firefox, and Playwright WebKit on native `Temporal`, forced polyfill, missing `Temporal`, and Node SSR parity paths, wired into `extended.yml` and `post-release.yml` with recorded evidence in [docs/browser-verification.md](docs/browser-verification.md).

### Changed

- Sharpened `README.md` and docs-site positioning with a runnable native-`Temporal` vs. `stellar-time` holiday + DST SLA comparison, caller-owned policy boundaries (including single same-day `workingHours`), a "Use `Temporal` Directly When..." guide, and a fix for a misplaced `business` entry in `choosing-a-module.mdx`.

## [2.0.0] - 2026-12-12

See the [v1 → v2 migration guide](https://stellar-time.hamadeh.dev/guides/migrating-to-v2/) for examples and upgrade steps.

### Changed (breaking)

- `stellar-time/interval`: `splitBy` cuts with years, months, weeks or days are `start + n × step` from the interval start instead of the previous cut plus the step, so month ends and DST-shifted wall times no longer drift (Jan 31 by one month: Feb 28, Mar 31, not Mar 28). A cut on a skipped civil date moves forward past the gap and is dropped if it then coincides with the next cut, rather than producing an empty part or throwing. Hour and smaller steps are unchanged.
- `stellar-time/interval`: Endpoints and operands must share `calendarId` (and `timeZoneId` for zoned intervals). `clampInterval` clamps a half-open upper bound to the preceding day or nanosecond. Zoned `eachDay` omits skipped dates and yields repeated dates once. Set operations and splits are typed as the base interval family instead of the argument's own type.
- `stellar-time/business`: Working time is the set of actual instants whose local date is a business day and whose wall time is in `[start, end)`. Folds count both passes, skipped dates contribute nothing, and `addBusinessHours` can no longer return an earlier instant (ST-002..004). Holiday years outside −271821…275760 throw `RangeError` instead of returning empty results or hanging (ST-001). Calendar options are snapshotted on creation.
- `stellar-time/cron`: Vixie day matching: day-of-month and day-of-week are ANDed when either starts with `*` (including `*/n`), otherwise ORed (`0 0 */2 * MON` runs 26 times in 2026, not 212). Runs are distinct projected instants in epoch order; `"reject"` only throws for projections inside the query.
- `stellar-time/recurrence`: YEARLY `byWeekday`, `byMonthDay` and `nthWeekday` expand across the whole year unless `byMonth` restricts them, and ordinal weekdays are year-relative. Coincident projected instants are deduplicated before `count`. `toRRule` rejects an `until` that RRULE cannot represent exactly instead of truncating it; `parseRRule` grammar and integer limits are strict.
- `stellar-time/parse`: Patterns with adjacent variable-width numeric fields (`YYYYMD`, `Hm`) throw `RangeError` instead of silently choosing one split.
- `stellar-time/format`: Numeric fields and localized names follow the input's calendar, overriding locale `-u-ca-` extensions. Plain values format independently of the host time zone.
- `stellar-time/calendar`: Zoned boundaries enclose the input and use the first or last instant of the civil period, even on discontinuous historical days (America/Goose_Bay). Fiscal helpers reject calendars without twelve months every year (Hebrew, Chinese, Dangi). Boundary helpers are typed as the base Temporal class.
- `stellar-time/relative`, `stellar-time/interop`: Plain relative targets compare ISO coordinates regardless of calendar. `toUnixSeconds` keeps sub-millisecond precision. `fromUnixSeconds` rounds to the nearest nanosecond, ties away from zero; Date and millisecond outputs floor.
- All modules: Explicit `null` option fields throw `TypeError` instead of selecting defaults. Arrays in place of options objects, sparse arrays and unsafe integer counts are rejected. Some error messages changed. Wrong-typed recurrence selectors and holiday `nth` values throw `TypeError` instead of `RangeError`. `addBusinessHours`/`subtractBusinessHours` reject ISO duration strings and `null` with `TypeError`. Recurrence rules snapshot `dtstart`/`until` as base Temporal classes.

### Added

- `stellar-time/interval`: `eachInterval`, a lazy, eagerly validated form of `splitBy`.
- `stellar-time/business`: `subtractBusinessHours`, `nextWorkingTime`, `previousWorkingTime` and `eachWorkingInterval`. `weekendDays` implements the full `ReadonlySet` interface.
- `stellar-time/parse`: Strict interchange parsers `parseRfc3339Instant`, `parseRfc9557ZonedDateTime` and `parseIsoDate`, plus `parseIsoWeekDate`.
- `stellar-time/format`: `formatIsoWeekDate`. `format` and the pattern parsers accept `SSSSSS` and `SSSSSSSSS` fractional-second tokens.
- `stellar-time/calendar`: `localeWeekSettings` for CLDR first day of week and weekend days.
- `stellar-time/relative`: `formatCalendarRelative` for calendar-aware month, year, week and day differences.
- Every new API is exported from the root entry. The package now ships `src` so source and declaration maps resolve.
- Release verification: packed-tarball consumer checks (Node 22/24/26, Bun, TypeScript 6/7), browser bundle budgets with tree-shaking checks, coverage reporting, and native plus polyfilled execution of every documentation example.

### Performance

- Dense cron schedules on DST transition days: `nextCronRun` 19 ms → 4.5 µs (Node). Sparse `previousOccurrence` with a 1900 `dtstart`: 51 ms → 127 µs. `merge` and `gaps` on 1,000 intervals: 5–20× faster. `isDST` returns early for UTC and fixed-offset zones.
- Zoned `startOfWeek` and the other zoned boundaries are about 2× slower (1.3 → 2.8 µs on Node) because they inspect offset changes around the boundary for correctness.
- The minified, gzipped root namespace bundle grew from 20,301 to 22,823 bytes (+12%). Measurements are in [docs/v2-baseline.md](docs/v2-baseline.md).

### Fixed

- `stellar-time/interval`: Closed intervals ending at Temporal's maximum date or instant no longer throw in set operations, iteration or splitting.

## [1.0.1] - 2026-12-09

### Changed

- Enabled automated npm publishing with Sigstore provenance via GitHub Actions OIDC Trusted Publishing and synced post-release tracking.

## [1.0.0] - 2026-12-09

### Added

- `stellar-time/interval`: Immutable `DateRange`, `InstantInterval`, and `ZonedInterval` value objects (`[)` and `[]` bounds) with `isEmptyInterval`, `intervalDuration`, `contains`, `overlaps`, `abuts`, `intersection`, `union`, `subtract`, `merge`, `gaps`, `subtractAll`, `intersectAll`, `clampInterval`, `splitBy`, and lazy `eachDay` / `eachHour` iterators.
- `stellar-time/business`: Composable `BusinessCalendar` (`createBusinessCalendar`, custom weekends, fixed/floating/custom holidays with observance shifts, `isHoliday`, `holidaysInYear`, `eachHoliday`, `isBusinessDay`, `nextBusinessDay`, `previousBusinessDay`, `addBusinessDays`, `subtractBusinessDays`, `countBusinessDays`, `eachBusinessDay`, and DST-safe SLA helpers `addBusinessHours` / `businessHoursBetween`).
- `stellar-time/recurrence`: DST-safe recurring rule engine (`createRecurrenceRule`, `occurrences`, `occurrencesBetween`, `nextOccurrence`, `previousOccurrence`, `parseRRule`, `toRRule`) supporting daily/weekly/monthly/yearly frequencies, `byWeekday`, `byMonthDay`, `byMonth`, `nthWeekday`, `exdates`, explicit DST `disambiguation`, and RFC 5545 `RRULE` round-tripping.
- `stellar-time/cron`: DST-safe 5-field, 6-field (seconds), and `@preset` cron expression engine (`parseCron`, `matchesCron`, `nextCronRun`, `previousCronRun`, `cronRunsBetween`) with field-level jumping and explicit DST `disambiguation`.
- `stellar-time/calendar`: Added DST-safe `startOfDay` / `endOfDay` and fiscal calendar helpers (`fiscalYear`, `fiscalQuarter`, `startOfFiscalYear`, `endOfFiscalYear`, `startOfFiscalQuarter`, `endOfFiscalQuarter`).
- `stellar-time/timezone`: Added `classifyWallTime` to classify wall-clock `PlainDateTime` values as `"unique"`, `"ambiguous"`, or `"skipped"` in any IANA time zone.

### Fixed

- `stellar-time/recurrence`: Implemented full cross-frequency selector support (`daily`/`weekly`/`monthly`/`yearly` with `byWeekday`, `byMonthDay`, `byMonth`, `nthWeekday`) while rejecting conflicting/impossible combinations, aligned `count` + `exdates` with RFC 5545 §3.8.5.1, added 400-year empty-period termination guard and O(1) fast-forward for unbounded queries, preserved `dtstart` on DST fall-back folds, resolved date-only `UNTIL=YYYYMMDD` in `dtstart.timeZoneId`, rejected duplicate RRULE properties, and added private `WeakSet` branding.
- `stellar-time/interval`: Unified `InstantInterval` and `ZonedInterval` on the exact discrete nanosecond lattice for full algebraic consistency across `"[)"` and `"[]"` bounds, replaced \(\Theta(n^2)\) `gaps(intervals, bounds)` with an \(\mathcal{O}(n)\) linear cursor sweep, enforced matching `timeZoneId` across all `ZonedInterval` operations, and converted `eachDay`/`eachHour` to eager-validating `Generator<T, void, undefined>` functions.
- `stellar-time/business`: Made `BusinessCalendar.weekendDays` truly immutable via a frozen `ReadonlySet` view backed by a private `WeakMap` brand, prevented DST spring-forward working window inversions, added safe-integer & 4-year non-business-day guards, validated impossible fixed holiday month/day pairs, normalized non-ISO `PlainDate`s, added O(1) holiday-free fast paths, and converted `eachBusinessDay` to an eager-validating `Generator<Temporal.PlainDate, void, undefined>`.
- `stellar-time/timezone` & `stellar-time/validation`: Rejected RFC 9557 timestamps in `isValidTimeZone`/`assertValidTimeZone`, and hardened `isDST` to inspect adjacent transitions for oscillatory DST vs. one-way permanent offset shifts and handle non-ISO calendars.
- `stellar-time/relative`: Added zero-dependency `Intl.NumberFormat` + `Intl.ListFormat` fallback in `formatDuration` when `Intl.DurationFormat` is unavailable (Node 22), achieved exact native/fallback parity for `PT0S` and unbalanced sub-seconds, hoisted fallback `Intl.NumberFormat` instances, and fixed `formatRelative` rollover promotion and symmetric past/future rounding.
- `stellar-time/compare`, `stellar-time/format`, `stellar-time/parse`, `stellar-time/calendar`, `stellar-time/interop`, & `internal/cache`: Fixed `undefined` element validation and O(n log n) comparator dispatch in `sortAsc`/`sortDesc`, fixed exact decimal conversion in `fromUnixSeconds`, added bounded LRU pattern caching and unsupported format-token rejection in `parse`, fixed non-ISO calendar and extreme ISO date handling across `format`/`compare`/`calendar`, upgraded internal cache to true LRU without evicting on throwing creators, and standardized `options` / enum `TypeError` vs. `RangeError` boundaries and public `.d.ts` `DayOfWeek` exports.

## [0.1.0] - 2026-12-06

### Added

- `stellar-time/probe`: Stage 4 `Temporal` runtime detection (`hasTemporalSupport`, `assertTemporalSupport`).
- `stellar-time/compare`: Type-safe comparisons, range checks, clamping, and non-mutating sorting (`compareTemporal`, `isBefore`, `isAfter`, `isEqual`, `isSameDay`, `isSameMonth`, `isSameYear`, `isBetween`, `min`, `max`, `clamp`, `sortAsc`, `sortDesc`).
- `stellar-time/calendar`: Week/month/quarter/year boundaries, `quarterOfYear`, `isWeekend`, `isLeapYear`, lazy day iterators (`eachDayOfInterval`, `eachDayOfMonth`), and `monthGrid`.
- `stellar-time/timezone`: IANA zone validation, conversion, offset lookup, DST detection & transitions, localized zone names, and offset comparison.
- `stellar-time/format`: Zero-dependency token formatter with bounded `Intl.DateTimeFormat` caching.
- `stellar-time/parse`: Strict pattern parsers (`parsePlainDate`, `parsePlainTime`, `parsePlainDateTime`) and RFC 9557 helpers (`parseZonedDateTime`, `parseInstant`).
- `stellar-time/relative`: Deterministic relative time (`formatRelative`) and duration (`formatDuration`) formatting.
- `stellar-time/interop`: Safe `Date` and Unix epoch conversion (`fromDate`, `toDate`, `fromUnixSeconds`, `toUnixSeconds`, `fromUnixMilliseconds`, `toUnixMilliseconds`).
- Root barrel (`stellar-time`), Node native & polyfilled ESM smoke tests, subpath gzip size budgets, and GitHub Actions CI.
