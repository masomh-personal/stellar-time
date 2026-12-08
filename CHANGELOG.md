# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- `stellar-time/interval`: Immutable `DateRange`, `InstantInterval`, and `ZonedInterval` value objects (`[)` and `[]` bounds) with `isEmptyInterval`, `contains`, `overlaps`, `abuts`, `intersection`, `union`, `subtract`, `merge`, `gaps`, `clampInterval`, `splitBy`, and lazy `eachDay` / `eachHour` iterators.
- `stellar-time/business`: Composable `BusinessCalendar` (`createBusinessCalendar`, custom weekends, fixed/floating/custom holidays with observance shifts, `isHoliday`, `isBusinessDay`, `nextBusinessDay`, `previousBusinessDay`, `addBusinessDays`, `subtractBusinessDays`, `countBusinessDays`, `eachBusinessDay`, and DST-safe SLA helpers `addBusinessHours` / `businessHoursBetween`).
- `stellar-time/recurrence`: DST-safe recurring rule engine (`createRecurrenceRule`, `occurrences`, `occurrencesBetween`, `nextOccurrence`, `previousOccurrence`, `parseRRule`, `toRRule`) supporting daily/weekly/monthly/yearly frequencies, `byWeekday`, `byMonthDay`, `byMonth`, `nthWeekday`, `exdates`, explicit DST `disambiguation`, and RFC 5545 `RRULE` round-tripping.

### Fixed

- `stellar-time/relative`: Added zero-dependency `Intl.NumberFormat` + `Intl.ListFormat` fallback in `formatDuration` when `Intl.DurationFormat` is unavailable (Node 22).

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
