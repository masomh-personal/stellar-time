# Migrating from v1 to v2

`stellar-time` 2.0.0 keeps every v1 export, import path and runtime requirement. It changes results where v1 was wrong or underspecified, rejects input v1 accepted by mistake, and adds a few APIs. Many applications upgrade without code changes. Check the list below if you use these features or have tests that pin v1 output.

Every snippet in this guide runs against v2 in CI, on native Temporal and on `temporal-polyfill`.

## Upgrade checklist

1. Search for `splitBy` with `years`, `months`, `weeks` or `days` steps. Cuts now count from the interval start (see [Intervals](#intervals)).
2. Search for `parsePlainDate`, `parsePlainTime` and `parsePlainDateTime` patterns that put two variable-width numbers side by side, such as `YYYYMD` or `Hm`. They now throw.
3. Review cron expressions that combine a stepped or wildcard day field with a weekday, such as `0 0 */2 * MON`.
4. Review `yearly` recurrence rules that use `byWeekday`, `byMonthDay` or `nthWeekday` without `byMonth`.
5. Remove explicit `null` values from option fields. Omit the field, or pass `undefined`, to get the default.
6. Rerun tests that pin results across DST transitions, skipped dates or Temporal's maximum date.

## Breaking changes

### Intervals

**Calendar-unit steps count from the start.** `splitBy` cuts at `start + n × step` when the step has years, months, weeks or days. v1 added the step to the previous cut instead, so clamped month ends and DST-shifted wall times drifted. Hour and smaller steps measure exact elapsed time and are unchanged.

```ts
import { dateRange, splitBy } from "stellar-time/interval";

const year = dateRange(
    Temporal.PlainDate.from("2026-01-31"),
    Temporal.PlainDate.from("2026-04-30")
);
splitBy(year, { months: 1 }).map((part) => part.start); // [2026-01-31, 2026-02-28, 2026-03-31, 2026-04-30]
```

v1 returned starts of Jan 31, Feb 28, Mar 28 and Apr 28. Zoned day steps also come back to the original wall time. A daily split starting at 02:30 in New York before the spring gap gives 02:30, 03:30 (02:30 does not exist that day), then 02:30 again. v1 stayed at 03:30. A cut on a civil date the zone skipped moves forward past the gap, and is dropped if it then lands on the next cut, instead of producing an empty part: a daily split across Pacific/Apia's missing 2011-12-30 has a part from Dec 29 to Dec 31. Parts with calendar steps can therefore differ in length. The new `eachInterval` yields the same parts lazily.

**Mixed calendars are rejected.** Every interval factory and operation requires matching `calendarId` values, and zoned intervals also require matching `timeZoneId` values. v1 accepted `dateRange` endpoints in different calendars.

**`clampInterval` returns a member.** A half-open upper bound clamps to the preceding day or nanosecond. v1 returned the excluded endpoint for instant and zoned intervals.

```ts
import { clampInterval, instantInterval } from "stellar-time/interval";

const start = Temporal.Instant.fromEpochNanoseconds(0n);
const window = instantInterval(start, start.add({ nanoseconds: 5 }));
const late = Temporal.Instant.fromEpochNanoseconds(10n);
clampInterval(late, window).toString(); // "1970-01-01T00:00:00.000000004Z" (v1: ...005Z)
```

**Zoned `eachDay` lists only real dates.** Dates skipped by a time zone change are absent, and a date visited twice appears once. Pacific/Apia skipped 2011-12-30, which v1 yielded.

```ts
import { eachDay, zonedInterval } from "stellar-time/interval";

const apia = zonedInterval(
    Temporal.ZonedDateTime.from("2011-12-29T12:00[Pacific/Apia]"),
    Temporal.ZonedDateTime.from("2011-12-31T12:00[Pacific/Apia]")
);
eachDay(apia); // [2011-12-29, 2011-12-31]
```

**Closed intervals at Temporal's limits work.** Operations on closed intervals ending at the maximum date or instant no longer throw.

**Result types name the base interval.** `union`, `subtract`, `intersection`, `merge`, `subtractAll`, `intersectAll` and the split helpers return `DateRange`, `InstantInterval` or `ZonedInterval`. v1 promised the argument's own type, which the runtime never preserved for subtypes.

### Business calendars

Working time is now the set of actual instants whose local date is a business day and whose wall-clock time is inside `[start, end)` of the working hours. `businessHoursBetween`, `addBusinessHours` and the new navigation helpers share that model:

- A fall-back fold counts both passes through a working window. v1 counted one.
- A skipped local date has no working time. v1 counted a full day on Pacific/Apia's missing 2011-12-30.
- Addition never moves backwards. In v1, adding 10 minutes to `2026-03-07T23:00[America/New_York]` with 02:00–03:15 working hours returned a time in November 2025.

```ts
import {
    addBusinessHours,
    createBusinessCalendar,
} from "stellar-time/business";

const night = createBusinessCalendar({
    weekendDays: [],
    workingHours: {
        start: Temporal.PlainTime.from("02:00"),
        end: Temporal.PlainTime.from("03:15"),
        timeZone: "America/New_York",
    },
});
const start = Temporal.ZonedDateTime.from("2026-03-07T23:00[America/New_York]");
addBusinessHours(start, { minutes: 10 }, night).toString(); // "2026-03-08T03:10:00-04:00[America/New_York]"
```

Holiday years must be integers from −271821 through 275760. Outside that range `isHoliday`, `holidaysInYear` and `eachHoliday` throw `RangeError`. v1 returned empty results or, for `Number.MAX_SAFE_INTEGER`, never returned. Only representable observed dates are returned, and custom resolvers are called only for representable years.

`createBusinessCalendar` copies its options when it is called, so later changes to the input objects have no effect. `weekendDays` now implements the full `ReadonlySet` interface, including `union` and `isSubsetOf`.

### Cron

**Vixie day matching.** If either the day-of-month or day-of-week field starts with `*`, including stepped wildcards such as `*/2`, a date must match both fields. Otherwise either field is enough. v1 decided by the expanded values, so a stepped wildcard counted as a restriction.

```ts
import { cronRunsBetween, parseCron } from "stellar-time/cron";

const oddMondays = parseCron("0 0 */2 * MON", { timeZone: "UTC" });
const runs = cronRunsBetween(
    oddMondays,
    Temporal.ZonedDateTime.from("2026-01-01T00:00[UTC]"),
    Temporal.ZonedDateTime.from("2026-12-31T23:59[UTC]")
);
Array.from(runs).length; // 26 (v1: 212)
```

Runs are distinct projected instants in epoch order. Two wall times that resolve to the same instant produce one run. With `disambiguation: "reject"`, only skipped or ambiguous times inside the query throw, during iteration. `matchesCron` is a field predicate: it matches both passes through a fold and does not project skipped wall times. Use `cronRunsBetween(cron, value, value)` to test whether a run happens at an instant.

### Recurrence

**YEARLY selectors expand across the year.** Without `byMonth`, `byWeekday` and `byMonthDay` select dates in every month, and `nthWeekday` counts from the start or end of the year (RFC 5545). v1 limited all of them to the month of `dtstart`.

```ts
import { createRecurrenceRule, occurrences } from "stellar-time/recurrence";

const lastMondayOfYear = createRecurrenceRule({
    dtstart: Temporal.ZonedDateTime.from("2026-01-01T09:00[UTC]"),
    frequency: "yearly",
    nthWeekday: { weekday: 1, nth: -1 },
    count: 2,
});
Array.from(occurrences(lastMondayOfYear), (run) => run.toPlainDate()); // [2026-12-28, 2027-12-27]
```

v1 returned the last Mondays of January (2026-01-26, 2027-01-25). Add `byMonth` to keep a rule inside specific months.

Other changes:

- Wall times that resolve to the same instant (for example during Apia's date-line change) are emitted once, before `count` is applied. `exdates` still apply after `count`.
- `disambiguation: "reject"` throws only for projections inside the query.
- `toRRule` throws `RangeError` for an `until` that RRULE cannot represent exactly, such as fractional seconds. v1 silently truncated it.
- `parseRRule` enforces the supported grammar strictly and requires safe-integer `COUNT` and `INTERVAL`. Large strides that can never produce a date terminate safely.

### Parsing

Patterns cannot contain two adjacent variable-width numeric fields. A run of digits may contain at most one of `M`, `D`, `H`, `h`, `m` or `s`; use fixed-width tokens or a non-digit separator for the others. v1 picked one split silently, so `2026111` with `YYYYMD` parsed as November 1 even when it came from January 11.

```ts
import assert from "node:assert/strict";
import { parsePlainDate, parsePlainTime } from "stellar-time/parse";

assert.throws(() => parsePlainDate("2026111", "YYYYMD"), RangeError);
assert.throws(() => parsePlainTime("123", "Hm"), RangeError);
parsePlainDate("20260111", "YYYYMMDD").toString(); // "2026-01-11"
parsePlainDate("2026-1-11", "YYYY-M-D").toString(); // "2026-01-11"
```

The pattern is rejected even when a particular input could only be split one way. Formatting still accepts these patterns for display.

### Formatting

Numeric fields and month and weekday names come from the input's calendar (ISO for `Instant`). A locale calendar extension such as `-u-ca-hebrew` no longer changes them: v1 formatted an ISO June date as "Sivan". Formatting plain values does not depend on the host time zone.

### Relative time and interop

- `formatRelative` on plain values compares ISO dates or wall times, whatever the calendar. Elapsed rounding is to the nearest unit, ties away from zero. For variable-length months and days, use the new `formatCalendarRelative`.
- `formatDuration`'s fallback without `Intl.DurationFormat` (Node 22) uses localized digits, signs and separators in the digital style.
- `toUnixSeconds` keeps every fraction a `number` can represent. v1 dropped everything below a millisecond. Use `epochNanoseconds` for lossless interchange.
- `fromUnixSeconds` rounds the number's decimal digits to the nearest nanosecond, ties away from zero. `toDate` and `toUnixMilliseconds` floor to the preceding millisecond, also before the epoch.
- `fromDate` reads the timestamp with `Date.prototype.getTime`, so an overridden `getTime` on the instance cannot hide an invalid date.

```ts
import { toUnixSeconds } from "stellar-time/interop";

const instant =
    Temporal.Instant.fromEpochNanoseconds(1_700_000_000_123_456_789n);
String(toUnixSeconds(instant)); // "1700000000.1234567" (v1: 1700000000.123)
```

### Calendar and time zone

- Zoned start and end boundaries always enclose the input, even when a time zone change makes a day discontinuous. They return the first and last instant of the civil period. Some historical America/Goose_Bay dates returned an `endOfDay` before the input in v1.
- Fiscal helpers reject calendars that do not always have twelve months (Hebrew, Chinese and Dangi) with `RangeError`, even in common years. v1 could return a fiscal period that did not contain its input.
- `eachDayOfInterval` requires matching calendars. Plain boundaries outside Temporal's range throw `RangeError`.
- Boundary helpers return the base Temporal class (`PlainDate`, `PlainDateTime` or `ZonedDateTime`), not the argument's own type.
- `isDST` is documented as an offset heuristic, not an authoritative designation. `nextDSTTransition` and `previousDSTTransition` report every offset change, including political ones.

### Options and validation

Options use their default only when omitted or `undefined`. An explicit `null` for an option field, such as `{ weekStartsOn: null }`, `{ weekendDays: null }` or `{ twoDigitYearBase: null }`, now throws `TypeError`. v1 treated it as omitted. Iterators validate their arguments before they are returned, and some error messages changed. Arrays passed where an options object or holiday rule is expected, sparse arrays and unsafe integer counts are rejected.

## New APIs

| Module     | Addition                                                                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `interval` | `eachInterval(interval, step)`: lazy `splitBy`                                                                                                    |
| `business` | `subtractBusinessHours`, `nextWorkingTime`, `previousWorkingTime`, `eachWorkingInterval`                                                          |
| `parse`    | `parseRfc3339Instant`, `parseRfc9557ZonedDateTime` and `parseIsoDate` (strict interchange profiles), `parseIsoWeekDate`, `SSSSSS` and `SSSSSSSSS` |
| `format`   | `formatIsoWeekDate`, `SSSSSS` and `SSSSSSSSS` (micro- and nanosecond fractions)                                                                   |
| `calendar` | `localeWeekSettings(locale)`: CLDR first day of week and weekend                                                                                  |
| `relative` | `formatCalendarRelative(target, { now, unit })` and `CalendarRelativeOptions`                                                                     |

All are also exported from the root entry.

```ts
import { formatIsoWeekDate } from "stellar-time/format";
import { parseRfc3339Instant } from "stellar-time/parse";
import { formatCalendarRelative } from "stellar-time/relative";

formatIsoWeekDate(Temporal.PlainDate.from("2027-01-01")); // "2026-W53-5"
parseRfc3339Instant("2026-06-15T09:00:00.000000001+02:00").toString(); // "2026-06-15T07:00:00.000000001Z"
const now = Temporal.PlainDate.from("2026-01-31");
formatCalendarRelative(Temporal.PlainDate.from("2026-02-28"), {
    now,
    unit: "month",
}); // "next month"
```

## Performance and size

Benchmarks were measured on the same host with Node 26.15.0 and Bun 1.4.5, v1.0.1 against v2. Values are median microseconds per operation. The full tables are in [docs/v2-baseline.md](v2-baseline.md).

| Case                                       | v1 (Node) | v2 (Node) |
| ------------------------------------------ | --------: | --------: |
| `nextCronRun`, dense schedule on a DST day |    19,432 |      4.45 |
| `previousOccurrence`, sparse, dtstart 1900 |    51,140 |       127 |
| `merge`, 1,000 unsorted slots              |     5,443 |       280 |
| `gaps`, 1,000 slots with bounds            |     6,023 |       534 |
| `isDST`, UTC                               |     0.220 |     0.064 |
| zoned `startOfWeek` (slower, now correct)  |      1.29 |      2.83 |

Zoned boundaries now inspect the offset changes around the boundary, which costs about 1.5 µs. Other cases are within noise or faster.

The minified, gzipped browser bundle of the whole root namespace grew from 20,301 to 22,823 bytes (+12%). Most of the growth is in `business` (+975 B), `parse` (+814 B) and `calendar` (+647 B); `interval` shrank by 248 B. Importing single subpaths or functions keeps tree-shaking: a root import of one function bundles the same code as its subpath import.
