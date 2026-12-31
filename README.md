<p align="center">
  <a href="https://stellar-time.hamadeh.dev">
    <img src="https://stellar-time.hamadeh.dev/favicon.svg" alt="stellar-time logo" width="64" height="64" />
  </a>
</p>

<h1 align="center">stellar-time</h1>

<p align="center">
  <strong>Appointment slots, business deadlines and recurring schedules.</strong><br />
  The date and time toolkit for <a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Temporal"><code>Temporal</code></a>.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/stellar-time"><img src="https://img.shields.io/npm/v/stellar-time?color=f5b971&label=npm" alt="npm version" /></a>
  <a href="https://www.npmjs.com/package/stellar-time?activeTab=dependencies"><img src="https://img.shields.io/badge/dependencies-0-5eead4" alt="zero dependencies" /></a>
  <a href="https://stellar-time.hamadeh.dev/guides/compatibility-and-setup/"><img src="https://img.shields.io/badge/TypeScript-6%2B%20%2F%207-a5b4fc" alt="TypeScript" /></a>
  <a href="https://github.com/masomh-personal/stellar-time/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-94a3b8" alt="License: MIT" /></a>
  <a href="https://stellar-time.hamadeh.dev"><img src="https://img.shields.io/badge/docs-stellar--time.hamadeh.dev-f5b971" alt="Docs" /></a>
</p>

## The short version

Date bugs are business bugs. An appointment offered over an existing booking, a support deadline that lands on a holiday, a nightly job that skips when the clocks change. `stellar-time` handles that layer on top of native [`Temporal`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Temporal), so you don't have to write it (or debug it at 2 a.m.).

| You need to                                  | Without writing                             | Use                                    |
| -------------------------------------------- | ------------------------------------------- | -------------------------------------- |
| Offer open appointment slots                 | Gap math around bookings, buffers and lunch | `eachAvailableSlot`                    |
| Find a time everyone is free                 | Time zone math across several calendars     | `eachAvailableSlot` with `calendars`   |
| Promise "we reply within 4 business hours"   | Weekend, holiday and DST special cases      | `addBusinessHours`                     |
| Count working days for payroll or settlement | A holiday loop                              | `addBusinessDays`, `countBusinessDays` |
| Run recurring meetings, billing and jobs     | An `RRULE` or cron engine                   | `parseRRule`, `parseCron`              |
| Show people what a schedule means            | A cron translator                           | `describeCron`                         |
| Accept "1h 30m" from a form                  | A fragile regex                             | `parseDuration`                        |

**Modern** (native `Temporal`, ES modules, TypeScript 6 and 7). **Clean** (plain functions, zero dependencies, no wrapper objects). **Fast** (in our timings against popular libraries, quickest at cron, recurrence, date parsing and numeric date formatting):

<img src="https://stellar-time.hamadeh.dev/charts/speed.svg" alt="Median time per call: stellar-time is faster than croner and cron-parser for the next cron run, faster than rrule at expanding a recurrence, and faster than date-fns, Luxon and Day.js at parsing a date, parsing a month name and formatting a numeric date. At formatting a month name, Luxon, date-fns and Day.js are as fast or faster." width="830" />

<img src="https://stellar-time.hamadeh.dev/charts/size.svg" alt="Bundle size: stellar-time ships the least code where Temporal is built in. Where it is missing, the polyfill adds 20.2 kB gzip." width="830" />

The honest catch: where `Temporal` is missing (Node 22 and 24, Safari 27.2 and earlier, Hermes) you also load a [polyfill](#runtime-and-typescript-support), and that makes the total bigger than date-fns, Day.js or croner. [Full results, including where behavior differs](https://stellar-time.hamadeh.dev/guides/benchmarks/#compared-with-other-libraries).

## Built to be relied on

Maintained by a professional software engineer ([@masomh-personal](https://github.com/masomh-personal)), with checks you can verify yourself:

- **Tested where dates break:** DST gaps and repeated hours, overnight shifts, leap days and time zones outside the US, checked against independent reference models. CI fails below 99% coverage.
- **Verified as you'd install it:** the packed package runs on Node 22, 24 and 26 and Bun, and type-checks on TypeScript 6 and 7.
- **Supply chain you can check:** zero runtime dependencies, published from CI with npm provenance.
- **Docs that run:** documentation examples are executed on every change, on native `Temporal` and the polyfill.
- **Fails loudly:** `2026-02-30` or an unknown time zone throws instead of quietly rolling over.

## Install

> **Upgrading from 2.x?** 3.0.0 can give a different result for the same input. Read [From 2.x to 3.0](#from-2x-to-30) first.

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

`formatRelative` measures elapsed time. To count calendar days, so that 23:00 to 01:00 is "tomorrow", use `formatCalendarRelative` with `unit: "day"`.

## What you can do

### Find a time everyone is free

New York and London, with the daily stand-up blocked:

```ts
import { eachAvailableSlot } from "stellar-time/availability";
import { createBusinessCalendar } from "stellar-time/business";
import { eachOccurrenceInterval, parseRRule } from "stellar-time/recurrence";

const hours = [{ start: "09:00", end: "17:00" }];
const office = (timeZone: string) =>
    createBusinessCalendar({
        workingSchedule: {
            timeZone,
            weekly: { 1: hours, 2: hours, 3: hours, 4: hours, 5: hours },
        },
    });

const from = Temporal.ZonedDateTime.from("2026-06-15T00:00[America/New_York]");
const to = from.add({ days: 1 });
const standUp = parseRRule(
    "FREQ=DAILY",
    Temporal.ZonedDateTime.from("2026-06-01T09:00[America/New_York]")
);
const [slot] = eachAvailableSlot(from, to, {
    calendars: [office("America/New_York"), office("Europe/London")],
    duration: { minutes: 30 },
    busy: eachOccurrenceInterval(standUp, from, to, { minutes: 30 }),
});
String(slot?.start); // "2026-06-15T09:30:00-04:00[America/New_York]"
```

### Recurring series with extra and cancelled dates

```ts
import { occurrences, parseRecurrenceSet } from "stellar-time/recurrence";
import { describeRecurrence } from "stellar-time/recurrence-description";

const series = parseRecurrenceSet(
    "DTSTART:20260106T090000Z\nRRULE:FREQ=MONTHLY;BYDAY=1TU,3TU;COUNT=4\nEXDATE:20260120T090000Z"
);
Array.from(occurrences(series), (date) => date.toPlainDate());
// [2026-01-06, 2026-02-03, 2026-02-17]
String(describeRecurrence(series));
// "Every month on the 1st and 3rd Tuesday at 09:00, starting 2026-01-06, 4 times, except 2026-01-20 09:00"
```

### Holidays, date ranges and time zones

```ts
import { formatRange } from "stellar-time/format";
import { easterSunday } from "stellar-time/holidays";
import { listTimeZones } from "stellar-time/timezone";

String(easterSunday(2027)); // "2027-03-28"
formatRange(
    Temporal.PlainDate.from("2026-06-15"),
    Temporal.PlainDate.from("2026-06-18"),
    { dateStyle: "long" }
); // shows "June 15 – 18, 2026"
listTimeZones().includes("Asia/Kolkata"); // true
```

`US_FEDERAL_HOLIDAYS` is ready for `createBusinessCalendar`.

### Cron in a repeated hour

```ts
import { cronRunsBetween, parseCron } from "stellar-time/cron";

const cron = parseCron("*/30 * * * *", {
    timeZone: "America/New_York",
    repeatedTimes: "intervals",
});
const runs = cronRunsBetween(
    cron,
    Temporal.Instant.from("2026-11-01T05:00:00Z"),
    Temporal.Instant.from("2026-11-01T06:30:00Z")
);
Array.from(runs).length; // 4
```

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

You supply the holiday rules; no holiday database is included. Compare the [same calculation in plain `Temporal`](https://stellar-time.hamadeh.dev/examples/business/).

### Business hours with lunch breaks and overnight shifts

```ts
import {
    businessHoursBetween,
    createBusinessCalendar,
} from "stellar-time/business";

const day = [
    { start: "09:00", end: "12:00" },
    { start: "13:00", end: "17:00" },
];
const shop = createBusinessCalendar({
    workingSchedule: {
        timeZone: "Europe/London",
        weekly: { 1: day, 2: day, 5: [{ start: "22:00", end: "06:00" }] },
        overrides: [
            { date: "2026-12-24", windows: [{ start: "09:00", end: "12:00" }] },
        ],
    },
});
businessHoursBetween(
    Temporal.ZonedDateTime.from("2026-06-15T00:00[Europe/London]"),
    Temporal.ZonedDateTime.from("2026-06-16T00:00[Europe/London]"),
    shop
).toString(); // "PT7H"
```

### Available appointment slots

```ts
import { eachAvailableSlot } from "stellar-time/availability";
import { createBusinessCalendar } from "stellar-time/business";

const calendar = createBusinessCalendar({
    workingSchedule: {
        timeZone: "UTC",
        weekly: { 1: [{ start: "09:00", end: "11:00" }] },
    },
});
const slots = eachAvailableSlot(
    Temporal.Instant.from("2026-06-15T00:00Z"),
    Temporal.Instant.from("2026-06-16T00:00Z"),
    { calendar, duration: { minutes: 60 } }
);
Array.from(slots, (slot) => String(slot.start.toPlainTime())); // ["09:00:00", "10:00:00"]
```

The [booking example](https://stellar-time.hamadeh.dev/examples/availability/) adds a holiday, existing appointments, buffers and notice.

### Parse "1h 30m" and print durations

```ts
import { parseDuration } from "stellar-time/parse";
import { formatDuration } from "stellar-time/relative";

String(parseDuration("1h 30m")); // "PT1H30M"
formatDuration(Temporal.Duration.from({ seconds: 5400 }), {
    largestUnit: "hour",
}); // "1 hour, 30 minutes"
```

`m` means minutes; write months as `mo`. Printed durations are for people: to store one and read it back, use `duration.toString()`.

### Explain a cron expression

```ts
import { parseCron } from "stellar-time/cron";
import { describeCron } from "stellar-time/cron-description";

describeCron(parseCron("0 9 * * MON#1")); // "At 09:00, on the first Monday of the month"
```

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
| Open appointment slots       | Built in     | No            | No           | No       | No     |
| Business days with holidays  | Built in     | Weekends only | No           | No       | No     |
| `RRULE` and cron             | Built in     | No            | No           | No       | No     |
| Node 22 without a polyfill   | No           | Yes           | Yes          | Yes      | Yes    |

The others are stronger where maturity matters. They run on older runtimes without a polyfill and have far larger ecosystems and longer track records. date-fns has many more helpers, and date-fns, Moment and Day.js ship their own locale data, where `stellar-time` relies on the runtime's `Intl`. [Moment is in maintenance mode](https://momentjs.com/docs/#/-project-status/).

Migration guides: [date-fns](https://stellar-time.hamadeh.dev/guides/migrating-from-date-fns/), [Moment](https://stellar-time.hamadeh.dev/guides/migrating-from-moment/), [Luxon](https://stellar-time.hamadeh.dev/guides/migrating-from-luxon/), [Day.js](https://stellar-time.hamadeh.dev/guides/migrating-from-dayjs/) and [rrule](https://stellar-time.hamadeh.dev/guides/migrating-from-rrule/).

> **Change your format strings.** Years are `YYYY` and days are `DD`. Unknown letters pass through, so `yyyy-MM-dd` gives wrong output instead of an error. Pass `{ strict: true }` to `format` to throw and get a suggestion instead.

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

Each is a subpath such as `stellar-time/format`, and also exported from `stellar-time`. From the root, `format` costs about 2.8 kB gzip and `isLeapYear` 0.4 kB ([measurements](https://github.com/masomh-personal/stellar-time/blob/main/docs/v2-baseline.md#300)).

| Module                                                                                        | Use it to                                        |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| [`format`](https://stellar-time.hamadeh.dev/examples/format/)                                 | Write dates with tokens and locale names         |
| [`parse`](https://stellar-time.hamadeh.dev/examples/parse/)                                   | Read dates strictly                              |
| [`compare`](https://stellar-time.hamadeh.dev/examples/compare/)                               | Order, sort, clamp and check against now         |
| [`calendar`](https://stellar-time.hamadeh.dev/examples/calendar/)                             | Find period boundaries, weekdays and month grids |
| [`relative`](https://stellar-time.hamadeh.dev/examples/relative/)                             | Write relative times and durations               |
| [`timezone`](https://stellar-time.hamadeh.dev/examples/timezone/)                             | Inspect zones, offsets and DST                   |
| [`interval`](https://stellar-time.hamadeh.dev/examples/interval/)                             | Combine, split and iterate time ranges           |
| [`business`](https://stellar-time.hamadeh.dev/examples/business/)                             | Count business days and set deadlines            |
| [`availability`](https://stellar-time.hamadeh.dev/examples/availability/)                     | Find bookable appointment slots                  |
| [`holidays`](https://stellar-time.hamadeh.dev/examples/holidays/)                             | Calculate Easter and US federal holidays         |
| [`recurrence`](https://stellar-time.hamadeh.dev/examples/recurrence/)                         | Expand `RRULE` schedules                         |
| [`recurrence-description`](https://stellar-time.hamadeh.dev/examples/recurrence-description/) | Explain a recurrence                             |
| [`cron`](https://stellar-time.hamadeh.dev/examples/cron/)                                     | Parse cron expressions and find runs             |
| [`cron-description`](https://stellar-time.hamadeh.dev/examples/cron-description/)             | Explain a cron expression                        |
| [`interop`](https://stellar-time.hamadeh.dev/examples/interop/)                               | Convert `Date` values and Unix time              |
| [`probe`](https://stellar-time.hamadeh.dev/examples/probe/)                                   | Check for `Temporal` support                     |

<details>
<summary>All exports by subpath</summary>

| Subpath                               | Exports                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `stellar-time/probe`                  | `hasTemporalSupport`, `assertTemporalSupport`                                                                                                                                                                                                                                                                                                                                                                                                                |
| `stellar-time/compare`                | `compareTemporal`, `isBefore`, `isAfter`, `isEqual`, `isSameDay`, `isSameMonth`, `isSameYear`, `isBetween`, `isToday`, `isPast`, `isFuture`, `min`, `max`, `clamp`, `sortAsc`, `sortDesc`                                                                                                                                                                                                                                                                    |
| `stellar-time/calendar`               | `startOfDay`, `endOfDay`, `startOfWeek`, `endOfWeek`, `startOfMonth`, `endOfMonth`, `startOfQuarter`, `endOfQuarter`, `startOfYear`, `endOfYear`, `isSameWeek`, `isSameQuarter`, `nextWeekday`, `previousWeekday`, `quarterOfYear`, `fiscalYear`, `fiscalQuarter`, `startOfFiscalYear`, `endOfFiscalYear`, `startOfFiscalQuarter`, `endOfFiscalQuarter`, `isWeekend`, `localeWeekSettings`, `isLeapYear`, `eachDayOfInterval`, `eachDayOfMonth`, `monthGrid` |
| `stellar-time/timezone`               | `listTimeZones`, `isValidTimeZone`, `inTimeZone`, `getTimeZoneOffset`, `isDST`, `nextDSTTransition`, `previousDSTTransition`, `formatTimeZoneName`, `compareTimeZones`, `classifyWallTime`                                                                                                                                                                                                                                                                   |
| `stellar-time/format`                 | `format`, `formatRange`, `formatIsoWeekDate`                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `stellar-time/parse`                  | `parsePlainDate`, `parsePlainTime`, `parsePlainDateTime`, `parseZonedDateTime`, `parseInstant`, `parseRfc3339Instant`, `parseRfc9557ZonedDateTime`, `parseIsoDate`, `parseIsoWeekDate`, `parseDuration`                                                                                                                                                                                                                                                      |
| `stellar-time/relative`               | `formatRelative`, `formatCalendarRelative`, `formatDuration`                                                                                                                                                                                                                                                                                                                                                                                                 |
| `stellar-time/interop`                | `fromDate`, `toDate`, `fromUnixSeconds`, `toUnixSeconds`, `fromUnixMilliseconds`, `toUnixMilliseconds`                                                                                                                                                                                                                                                                                                                                                       |
| `stellar-time/interval`               | `dateRange`, `instantInterval`, `zonedInterval`, `isEmptyInterval`, `intervalDuration`, `contains`, `overlaps`, `abuts`, `intersection`, `union`, `subtract`, `merge`, `gaps`, `subtractAll`, `intersectAll`, `clampInterval`, `splitBy`, `eachInterval`, `eachDay`, `eachHour`                                                                                                                                                                              |
| `stellar-time/business`               | `createBusinessCalendar`, `isHoliday`, `holidaysInYear`, `eachHoliday`, `isBusinessDay`, `nextBusinessDay`, `previousBusinessDay`, `addBusinessDays`, `subtractBusinessDays`, `countBusinessDays`, `eachBusinessDay`, `addBusinessHours`, `subtractBusinessHours`, `businessHoursBetween`, `nextWorkingTime`, `previousWorkingTime`, `eachWorkingInterval`                                                                                                   |
| `stellar-time/availability`           | `eachAvailableSlot`                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `stellar-time/holidays`               | `easterSunday`, `easterHoliday`, `US_FEDERAL_HOLIDAYS`                                                                                                                                                                                                                                                                                                                                                                                                       |
| `stellar-time/recurrence`             | `createRecurrenceRule`, `occurrences`, `occurrencesBetween`, `nextOccurrence`, `previousOccurrence`, `parseRRule`, `toRRule`, `createRecurrenceSet`, `parseRecurrenceSet`, `formatRecurrenceSet`, `eachOccurrenceInterval`                                                                                                                                                                                                                                   |
| `stellar-time/cron`                   | `parseCron`, `matchesCron`, `nextCronRun`, `previousCronRun`, `cronRunsBetween`                                                                                                                                                                                                                                                                                                                                                                              |
| `stellar-time/cron-description`       | `describeCron`                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `stellar-time/recurrence-description` | `describeRecurrence`                                                                                                                                                                                                                                                                                                                                                                                                                                         |

</details>

## Upgrading

### From 2.x to 3.0

> **3.0.0 is a major release because the same input can now give a different result.** Semantic versioning calls that a major, so a `^2` range never picks it up. You choose when to upgrade.

**Why we changed it:** rounding called Monday 23:00 to Tuesday 01:00 "today". That is wrong for reminders and bookings, and the name `formatCalendarRelative` promises calendar days.

| `formatCalendarRelative` with `unit: "day"` | 2.x        | 3.0        |
| ------------------------------------------- | ---------- | ---------- |
| Monday 23:00 to Tuesday 01:00               | "today"    | "tomorrow" |
| Monday 08:00 to Monday 22:00                | "tomorrow" | "today"    |

**Who is affected**

- Callers of `formatCalendarRelative` with `unit: "day"` on `PlainDateTime` or `ZonedDateTime` values
- Callers of `parsePlainDate` or `parsePlainDateTime` whose pattern uses `MMMM` and also escapes `[MMMM]`, or does the same with `MMM` and `[MMM]`. 2.x wrongly read the escaped text as a month name. 3.0 reads it as those letters

Everyone else needs no code changes. The public types and exports match 2.3.0.

**What to do**

- To keep the old day count, round the difference yourself:

```ts
import { formatCalendarRelative } from "stellar-time/relative";

const now = Temporal.PlainDateTime.from("2026-06-15T23:00");
const target = now.add({ hours: 2 });
formatCalendarRelative(target, { now, unit: "day" }); // "tomorrow"

// The 2.x result. Pass the same locale and style you use today.
const { days } = now.until(target, {
    largestUnit: "day",
    smallestUnit: "day",
    roundingMode: "halfExpand",
});
new Intl.RelativeTimeFormat("en-US", { numeric: "auto" }).format(days, "day"); // "today"
```

- If an affected parse pattern received month names where it escapes the token, update the input or the pattern
- Upgrade to get the faster month-name parsing and the long-input fix. They ship only in 3.x

### From 2.2 or Earlier

Greek output changed: `format` writes a month without a day in the nominative (`Μάρτιος 2026`).

### From v1

v2 keeps every v1 export but corrects some results, so read the [v2 migration guide](https://stellar-time.hamadeh.dev/guides/migrating-to-v2/) first.

## Documentation

[Guides](https://stellar-time.hamadeh.dev) · [API reference](https://stellar-time.hamadeh.dev/api/) · [Specification](https://github.com/masomh-personal/stellar-time/blob/main/docs/spec.md) · [Changelog](https://stellar-time.hamadeh.dev/changelog/)

## Contributing

Run `bun run verify` before sending a change. `bun run verify:ci` repeats it with the Bun version pinned in `package.json`, whose locale data can differ from yours.

For a release, review the version's `CHANGELOG.md` entry. It supplies the GitHub release notes and must list at least one change before publication to npm.

## License

[MIT](https://github.com/masomh-personal/stellar-time/blob/main/LICENSE)
