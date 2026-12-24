<p align="center">
  <a href="https://stellar-time.hamadeh.dev">
    <img src="https://stellar-time.hamadeh.dev/favicon.svg" alt="stellar-time logo" width="64" height="64" />
  </a>
</p>

<h1 align="center">stellar-time</h1>

<p align="center">
  <strong>The date and time toolkit for <a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Temporal"><code>Temporal</code></a>.</strong>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/stellar-time"><img src="https://img.shields.io/npm/v/stellar-time?color=f5b971&label=npm" alt="npm version" /></a>
  <a href="https://www.npmjs.com/package/stellar-time?activeTab=dependencies"><img src="https://img.shields.io/badge/dependencies-0-5eead4" alt="zero dependencies" /></a>
  <a href="https://stellar-time.hamadeh.dev/guides/compatibility-and-setup/"><img src="https://img.shields.io/badge/TypeScript-6%2B%20%2F%207-a5b4fc" alt="TypeScript" /></a>
  <a href="https://github.com/masomh-personal/stellar-time/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-94a3b8" alt="License: MIT" /></a>
  <a href="https://stellar-time.hamadeh.dev"><img src="https://img.shields.io/badge/docs-stellar--time.hamadeh.dev-f5b971" alt="Docs" /></a>
</p>

Format, parse and compare dates, then handle the harder parts: business days, holidays, deadlines, recurring events and cron. `stellar-time` is a set of functions for native [`Temporal`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Temporal) values. Node 22 and 24, Safari 27.2 and earlier, and Hermes need a [polyfill](#runtime-and-typescript-support).

## Why stellar-time

- **Native values:** you pass in and get back `Temporal` objects, with no wrappers.
- **Zero dependencies:** synchronous ES modules that add nothing else to your tree.
- **Tree-shakeable:** import from the root or one of 12 subpaths and ship what you use.
- **Strict input:** `2026-02-30` or an unknown time zone throws instead of rolling over.
- **Scheduling included:** DST-aware business time, `RRULE` recurrence and cron.
- **Typed:** written in TypeScript, with native `Temporal` types in its declarations.

## Install

```bash
npm install stellar-time # or: bun add, pnpm add
```

```ts
import { format } from "stellar-time/format";
import { parsePlainDate } from "stellar-time/parse";
import { formatRelative } from "stellar-time/relative";

const date = parsePlainDate("15 October 2026", "D MMMM YYYY");
format(date, "dddd, MMMM D, YYYY"); // "Thursday, October 15, 2026"
formatRelative(date.add({ days: 1 }), { now: date }); // "tomorrow"
```

## What you can do

### Format and parse

```ts
import { format } from "stellar-time/format";
import { parsePlainDate } from "stellar-time/parse";

const date = parsePlainDate("15 juin 2026", "D MMMM YYYY", { locale: "fr-FR" });
format(date, "D MMMM YYYY", { locale: "es-ES" }); // "15 junio 2026"
format(date.toPlainYearMonth(), "MMMM YYYY"); // "June 2026"
// parsePlainDate("2026-02-30", "YYYY-MM-DD") throws a RangeError
```

### Calendar and relative time

```ts
import { nextWeekday, startOfWeek } from "stellar-time/calendar";
import { isToday } from "stellar-time/compare";
import { formatDuration } from "stellar-time/relative";

const date = Temporal.PlainDate.from("2026-10-15");
String(startOfWeek(date)); // "2026-10-12"
String(nextWeekday(date, 1)); // "2026-10-19"
isToday(date, { now: date }); // true
formatDuration(Temporal.Duration.from({ hours: 2, minutes: 30 }), {
    style: "short",
}); // "2 hr, 30 min"
```

### Business days and deadlines

A four-hour SLA opened on Thursday afternoon, across an observed Friday holiday, a weekend and a DST change:

```ts
import {
    addBusinessHours,
    createBusinessCalendar,
} from "stellar-time/business";

const calendar = createBusinessCalendar({
    workingHours: {
        start: Temporal.PlainTime.from("09:00"),
        end: Temporal.PlainTime.from("17:00"),
        timeZone: "America/New_York",
    },
    // March 7, 2026 is a Saturday, so the holiday is observed on Friday.
    holidays: [
        { kind: "fixed", month: 3, day: 7, observance: "nearestWeekday" },
    ],
});
const due = addBusinessHours(
    Temporal.ZonedDateTime.from("2026-03-05T15:00[America/New_York]"),
    { hours: 4 },
    calendar
);
String(due); // "2026-03-09T11:00:00-04:00[America/New_York]"
```

You supply the holiday rules; no holiday database is included. Working hours must start and end on the same day. Compare the [same calculation in plain `Temporal`](https://stellar-time.hamadeh.dev/examples/business/).

### Recurrence and cron

```ts
import { nextCronRun, parseCron } from "stellar-time/cron";
import { occurrences, parseRRule } from "stellar-time/recurrence";

const meeting = parseRRule(
    "FREQ=MONTHLY;BYDAY=3TU;COUNT=3",
    Temporal.ZonedDateTime.from("2026-01-01T09:00[America/New_York]")
);
Array.from(occurrences(meeting), (date) => date.toPlainDate());
// [2026-01-20, 2026-02-17, 2026-03-17]

const job = parseCron("30 9 * * MON-FRI", { timeZone: "America/New_York" });
String(
    nextCronRun(
        job,
        Temporal.ZonedDateTime.from("2026-03-06T10:00[America/New_York]")
    )
); // "2026-03-09T09:30:00-04:00[America/New_York]"
```

### Intervals

Find the free time around a meeting:

```ts
import { instantInterval, subtractAll } from "stellar-time/interval";

const between = (start: string, end: string) =>
    instantInterval(Temporal.Instant.from(start), Temporal.Instant.from(end));
const free = subtractAll(
    [between("2026-06-15T09:00Z", "2026-06-15T17:00Z")],
    [between("2026-06-15T10:00Z", "2026-06-15T11:30Z")]
);
String(free[0]?.end); // "2026-06-15T10:00:00Z"
String(free[1]?.start); // "2026-06-15T11:30:00Z"
```

## Compared with other libraries

"Add-on" means an official plugin or companion package. "No" means neither the library nor its official add-ons provide it; third-party packages may.

| Capability                   | stellar-time | date-fns      | Moment       | Luxon    | Day.js |
| ---------------------------- | ------------ | ------------- | ------------ | -------- | ------ |
| Date values                  | `Temporal`   | `Date`        | Own, mutable | Own      | Own    |
| Parse a custom format        | Built in     | Built in      | Built in     | Built in | Add-on |
| IANA time zones              | Built in     | Add-on        | Add-on       | Built in | Add-on |
| Relative time                | Built in     | Built in      | Built in     | Built in | Add-on |
| Merge and subtract intervals | Built in     | No            | No           | Built in | No     |
| Business days with holidays  | Built in     | Weekends only | No           | No       | No     |
| `RRULE` and cron             | Built in     | No            | No           | No       | No     |
| Node 22 without a polyfill   | No           | Yes           | Yes          | Yes      | Yes    |

The others are stronger where maturity matters. They run on older runtimes without a polyfill and have far larger ecosystems and longer track records. date-fns has many more helpers, and date-fns, Moment and Day.js ship their own locale data, where `stellar-time` relies on the runtime's `Intl`. [Moment is in maintenance mode](https://momentjs.com/docs/#/-project-status/).

Migration guides: [date-fns](https://stellar-time.hamadeh.dev/guides/migrating-from-date-fns/), [Moment](https://stellar-time.hamadeh.dev/guides/migrating-from-moment/), [Luxon](https://stellar-time.hamadeh.dev/guides/migrating-from-luxon/) and [Day.js](https://stellar-time.hamadeh.dev/guides/migrating-from-dayjs/).

> **Change your format strings.** Years are `YYYY` and days are `DD`. Unknown letters pass through, so `yyyy-MM-dd` gives wrong output instead of an error.

## When you don't need it

Use `Temporal` directly for arithmetic (`add`, `until`, `round`), ISO 8601 parsing (`Temporal.PlainDate.from`), zone conversion (`toZonedDateTimeISO`) and one-off `toLocaleString` output.

## Runtime and TypeScript support

| Environment                                                                    | Setup             |
| ------------------------------------------------------------------------------ | ----------------- |
| Node.js 26+, Bun 1.4+, Deno 2.7+, Chrome/Edge 144+, Firefox 139+, Safari 27.3+ | None              |
| Cloudflare Workers with `compatibility_date` 2026-12-01 or later               | None              |
| Node.js 22 and 24, Safari 27.2 and earlier, Hermes                             | Load the polyfill |

Install [`temporal-polyfill`](https://www.npmjs.com/package/temporal-polyfill) 1.x and load it once, before any `stellar-time` call:

```bash
npm install temporal-polyfill@1
node --import temporal-polyfill/global ./app.mjs # Node.js 22 and 24
```

In browser or server-rendering entry files, add `import "temporal-polyfill/global";`. The package is ES modules only; Node.js 22.12+ can also `require()` it. The [setup guide](https://stellar-time.hamadeh.dev/guides/compatibility-and-setup/) covers conditional loading.

TypeScript 6 or 7 is required, with `ESNext.Temporal` (or `ESNext`) in `lib`. TypeScript 5 is not supported.

## Modules

Each is a subpath such as `stellar-time/format`, and also exported from `stellar-time`. From the root, `format` costs about 2.0 kB gzip and `isLeapYear` 0.4 kB ([measurements](https://github.com/masomh-personal/stellar-time/blob/main/docs/v2-baseline.md#210)).

| Module                                                                | Use it to                                        |
| --------------------------------------------------------------------- | ------------------------------------------------ |
| [`format`](https://stellar-time.hamadeh.dev/examples/format/)         | Write dates with tokens and locale names         |
| [`parse`](https://stellar-time.hamadeh.dev/examples/parse/)           | Read dates strictly                              |
| [`compare`](https://stellar-time.hamadeh.dev/examples/compare/)       | Order, sort, clamp and check against now         |
| [`calendar`](https://stellar-time.hamadeh.dev/examples/calendar/)     | Find period boundaries, weekdays and month grids |
| [`relative`](https://stellar-time.hamadeh.dev/examples/relative/)     | Write relative times and durations               |
| [`timezone`](https://stellar-time.hamadeh.dev/examples/timezone/)     | Inspect zones, offsets and DST                   |
| [`interval`](https://stellar-time.hamadeh.dev/examples/interval/)     | Combine, split and iterate time ranges           |
| [`business`](https://stellar-time.hamadeh.dev/examples/business/)     | Count business days and set deadlines            |
| [`recurrence`](https://stellar-time.hamadeh.dev/examples/recurrence/) | Expand `RRULE` schedules                         |
| [`cron`](https://stellar-time.hamadeh.dev/examples/cron/)             | Parse cron expressions and find runs             |
| [`interop`](https://stellar-time.hamadeh.dev/examples/interop/)       | Convert `Date` values and Unix time              |
| [`probe`](https://stellar-time.hamadeh.dev/examples/probe/)           | Check for `Temporal` support                     |

<details>
<summary>All exports by subpath</summary>

| Subpath                   | Exports                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `stellar-time/probe`      | `hasTemporalSupport`, `assertTemporalSupport`                                                                                                                                                                                                                                                                                                                                                                                                                |
| `stellar-time/compare`    | `compareTemporal`, `isBefore`, `isAfter`, `isEqual`, `isSameDay`, `isSameMonth`, `isSameYear`, `isBetween`, `isToday`, `isPast`, `isFuture`, `min`, `max`, `clamp`, `sortAsc`, `sortDesc`                                                                                                                                                                                                                                                                    |
| `stellar-time/calendar`   | `startOfDay`, `endOfDay`, `startOfWeek`, `endOfWeek`, `startOfMonth`, `endOfMonth`, `startOfQuarter`, `endOfQuarter`, `startOfYear`, `endOfYear`, `isSameWeek`, `isSameQuarter`, `nextWeekday`, `previousWeekday`, `quarterOfYear`, `fiscalYear`, `fiscalQuarter`, `startOfFiscalYear`, `endOfFiscalYear`, `startOfFiscalQuarter`, `endOfFiscalQuarter`, `isWeekend`, `localeWeekSettings`, `isLeapYear`, `eachDayOfInterval`, `eachDayOfMonth`, `monthGrid` |
| `stellar-time/timezone`   | `isValidTimeZone`, `inTimeZone`, `getTimeZoneOffset`, `isDST`, `nextDSTTransition`, `previousDSTTransition`, `formatTimeZoneName`, `compareTimeZones`, `classifyWallTime`                                                                                                                                                                                                                                                                                    |
| `stellar-time/format`     | `format`, `formatIsoWeekDate`                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `stellar-time/parse`      | `parsePlainDate`, `parsePlainTime`, `parsePlainDateTime`, `parseZonedDateTime`, `parseInstant`, `parseRfc3339Instant`, `parseRfc9557ZonedDateTime`, `parseIsoDate`, `parseIsoWeekDate`                                                                                                                                                                                                                                                                       |
| `stellar-time/relative`   | `formatRelative`, `formatCalendarRelative`, `formatDuration`                                                                                                                                                                                                                                                                                                                                                                                                 |
| `stellar-time/interop`    | `fromDate`, `toDate`, `fromUnixSeconds`, `toUnixSeconds`, `fromUnixMilliseconds`, `toUnixMilliseconds`                                                                                                                                                                                                                                                                                                                                                       |
| `stellar-time/interval`   | `dateRange`, `instantInterval`, `zonedInterval`, `isEmptyInterval`, `intervalDuration`, `contains`, `overlaps`, `abuts`, `intersection`, `union`, `subtract`, `merge`, `gaps`, `subtractAll`, `intersectAll`, `clampInterval`, `splitBy`, `eachInterval`, `eachDay`, `eachHour`                                                                                                                                                                              |
| `stellar-time/business`   | `createBusinessCalendar`, `isHoliday`, `holidaysInYear`, `eachHoliday`, `isBusinessDay`, `nextBusinessDay`, `previousBusinessDay`, `addBusinessDays`, `subtractBusinessDays`, `countBusinessDays`, `eachBusinessDay`, `addBusinessHours`, `subtractBusinessHours`, `businessHoursBetween`, `nextWorkingTime`, `previousWorkingTime`, `eachWorkingInterval`                                                                                                   |
| `stellar-time/recurrence` | `createRecurrenceRule`, `occurrences`, `occurrencesBetween`, `nextOccurrence`, `previousOccurrence`, `parseRRule`, `toRRule`                                                                                                                                                                                                                                                                                                                                 |
| `stellar-time/cron`       | `parseCron`, `matchesCron`, `nextCronRun`, `previousCronRun`, `cronRunsBetween`                                                                                                                                                                                                                                                                                                                                                                              |

</details>

## Upgrading from v1

v2 keeps every v1 export but corrects some results, so read the [v2 migration guide](https://stellar-time.hamadeh.dev/guides/migrating-to-v2/) first.

## Documentation

[Guides](https://stellar-time.hamadeh.dev) · [API reference](https://stellar-time.hamadeh.dev/api/) · [Specification](https://github.com/masomh-personal/stellar-time/blob/main/docs/spec.md) · [Changelog](https://github.com/masomh-personal/stellar-time/blob/main/CHANGELOG.md)

## Contributing

Run `bun run verify` before sending a change. `bun run verify:ci` repeats it with the Bun version pinned in `package.json`, whose locale data can differ from yours.

## License

[MIT](https://github.com/masomh-personal/stellar-time/blob/main/LICENSE)
