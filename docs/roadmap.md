# `stellar-time` Roadmap

## `v2.0.0` — In progress

One coordinated major release. [Implementation phases](v2-implementation-plan.md) start with independent reference models, then repair business time, civil boundaries, interval algebra, scheduling and interchange. Harden public types and measure performance before expanding the API. Gate release on consumer, documentation, website and CI verification plus an independent review. See [current progress](todo.md).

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
- Automated docs example verification script (`docs:verify-examples`) integrated into CI.
