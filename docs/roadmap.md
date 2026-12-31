# `stellar-time` Roadmap

## `v3.0.0` — Calendar days and faster month names (In Review)

`formatCalendarRelative` counts calendar dates for the `day` unit (breaking). Month names parse and format much faster, over-long input is rejected at once, and the docs match the code.

## `v2.3.0` — Everyday dates and remaining backlog (Shipped)

Several ordinal weekdays in recurrence, `RDATE` and full recurrence sets, `formatRange`, `easterSunday` (western and Orthodox) with Easter-relative and US federal holiday presets, and `listTimeZones`. Several business calendars in `eachAvailableSlot`, `eachOccurrenceInterval`, `describeRecurrence`, and a fix for a Node crash on Scottish Gaelic month names. Also an opt-in for cron interval jobs to run both passes of a repeated hour, and the Greek month form in `format`.

Not planned: natural-language parsing, a cron job runner, wrapper classes, a bundled polyfill. `.ics` export is deferred: correct `VTIMEZONE` output needs transition rules that `Temporal` does not expose.

## `v2.2.0` — Scheduling

Weekly and overnight business hours with date overrides, `eachAvailableSlot`, `parseDuration`, duration balancing, strict format tokens, cron `L`, `#` and `?`, and `describeCron`.

## `v2.1.0` — General-purpose toolkit

Positioned as the date and time toolkit for Temporal: month names in parsing, `PlainYearMonth` formatting, `isToday`/`isPast`/`isFuture`, week, quarter and weekday helpers, `BYSETPOS`, `require()` support, faster business-day, recurrence and cron paths, and migration guides from date-fns, Moment, Luxon and Day.js.

Possible for a later major: strict rejection of unknown `format` tokens.

## `v2.0.0` — Correctness & Hardening (Shipped)

One coordinated major release, built in [implementation phases](v2-implementation-plan.md) and measured in the [baseline](v2-baseline.md). See the [CHANGELOG](../CHANGELOG.md#200---2026-12-12) and the [migration guide](https://stellar-time.hamadeh.dev/guides/migrating-to-v2/).

- Correctness: DST-safe working time (ST-001–004), enclosing zoned boundaries, drift-free `splitBy` calendar cuts, Vixie cron day matching, year-wide YEARLY recurrence selectors, calendar-aware formatting, strict option and parse validation.
- New APIs: `eachInterval`, `subtractBusinessHours`, `nextWorkingTime`, `previousWorkingTime`, `eachWorkingInterval`, strict RFC 3339 / RFC 9557 / ISO date parsers, ISO week-date format and parse, `localeWeekSettings`, `formatCalendarRelative`, 6- and 9-digit fractional-second tokens.
- Verification: independent reference models, ≥99% coverage gate, packed-tarball consumer checks (Node 22/24/26, Bun, TypeScript 6/7), bundle budgets with tree-shaking checks, native and polyfilled documentation examples, weekly bench and Lighthouse runs, and post-release registry and provenance checks.

## `v0.1.0` — Tier 1: Everyday Ergonomics (Shipped)

- `stellar-time/probe` — Stage 4 `Temporal` runtime probe and actionable assertion helper.
- `stellar-time/compare` — Type-safe comparisons, range checks, clamping, and sorting across Temporal types.
- `stellar-time/calendar` — Week/month/quarter/year boundaries, leap year & weekend predicates, lazy day iterators, and `monthGrid` for calendar UIs.
- `stellar-time/timezone` — IANA time zone validation, conversion, offset queries, DST detection & transitions, localized zone names, and offset comparison.
- `stellar-time/format` — Zero-dependency token formatter with bounded `Intl.DateTimeFormat` caching.
- `stellar-time/parse` — Strict token parser (rejecting invalid calendar dates) and RFC 9557 `ZonedDateTime` / `Instant` helpers.
- `stellar-time/relative` — Deterministic relative time (`Intl.RelativeTimeFormat`) and duration (`Intl.DurationFormat`) formatting.
- `stellar-time/interop` — Safe `Date` and Unix epoch conversion without relying on `Date.prototype.toTemporalInstant`.

---

## `v1.0.0` — Tier 2: Scheduling, Intervals, Business Calendars & Hardening (Shipped)

### `stellar-time/interval`

- Value objects: `DateRange` (`PlainDate`–`PlainDate`), `InstantInterval`, and `ZonedInterval` supporting both half-open `[start, end)` and closed `[start, end]` semantics.
- Set and query operations: `contains`, `overlaps`, `abuts`, `intersection`, `union`, `subtract`, `merge` (coalescing overlapping or abutting ranges), `gaps`, `clamp`, `splitBy`, and lazy iterators (`eachDay`, `eachHour`).

### `stellar-time/business`

- Composable `BusinessCalendar` supporting configurable weekend days, fixed and floating holiday rules, and observance shifts (e.g., Saturday → Friday, Sunday → Monday).
- Calendar operations: `isBusinessDay`, `nextBusinessDay`, `previousBusinessDay`, `addBusinessDays`, `subtractBusinessDays`, `countBusinessDays`, and `eachBusinessDay`.
- Working-hours SLA calculations across IANA time zones with DST-safe wall-clock windows.

### `stellar-time/recurrence`

- DST-safe recurring rule engine supporting daily, weekly (by weekday), monthly (by day-of-month or nth weekday, e.g., 3rd Tuesday at 09:00 `America/New_York`), and yearly frequencies.
- Rule modifiers: `interval`, `count`, `until`, `exdates`, and explicit DST `disambiguation` policy.
- Lazy iterator API: `occurrencesBetween(start, end)`, `nextOccurrence(after)`, `previousOccurrence(before)`.
- Lightweight RFC 5545 `RRULE` string parsing and serialization.

### `stellar-time/cron`

- DST-safe 5-field, 6-field (seconds), and `@preset` cron expression engine (`parseCron`, `matchesCron`, `nextCronRun`, `previousCronRun`, `cronRunsBetween`) with field-level jumping and explicit DST `disambiguation`.

---

## Documentation Site (Shipped)

- Isolated `docs-site/` built with **Astro Starlight** and **TypeDoc**, using its own `docs-site/package.json` and `docs-site/bun.lock` so documentation tooling never leaks into the published package or constrains root TypeScript 7.
- Automated docs example verification (`docs:verify-examples`) integrated into CI. Run `bun run verify:ci` locally with the official pinned Bun and its bundled ICU data.
