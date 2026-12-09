# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
