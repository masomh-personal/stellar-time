<p align="center">
  <a href="https://stellar-time.hamadeh.dev">
    <img src="https://stellar-time.hamadeh.dev/favicon.svg" alt="stellar-time logo" width="64" height="64" />
  </a>
</p>

<h1 align="center">stellar-time</h1>

<p align="center">
  <strong>Zero-dependency, pure-ESM, TypeScript-native date &amp; time utilities built directly on TC39 Stage 4 <a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Temporal"><code>Temporal</code></a>.</strong>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/stellar-time"><img src="https://img.shields.io/npm/v/stellar-time?color=f5b971&label=npm" alt="npm version" /></a>
  <a href="https://www.npmjs.com/package/stellar-time?activeTab=dependencies"><img src="https://img.shields.io/badge/dependencies-0-5eead4" alt="zero dependencies" /></a>
  <a href="https://stellar-time.hamadeh.dev/guides/compatibility-and-setup/"><img src="https://img.shields.io/badge/TypeScript-6%2B%20%2F%207-a5b4fc" alt="TypeScript" /></a>
  <a href="https://github.com/masomh-personal/stellar-time/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-94a3b8" alt="License: MIT" /></a>
  <a href="https://stellar-time.hamadeh.dev"><img src="https://img.shields.io/badge/docs-stellar--time.hamadeh.dev-f5b971" alt="Docs" /></a>
</p>

---

## Why `stellar-time`?

TC39 Stage 4 `Temporal` solves calendar arithmetic, immutable date/time types, and IANA time zones — you no longer need a wrapper library for everyday date math. `stellar-time` fills the layer above `Temporal`: DST-safe scheduling, business calendars & SLAs, interval set math, strict token formatting/parsing, RFC 5545 `RRULE`, and cron schedules.

### A Concrete Problem: Business-Hours SLA Across a Holiday & DST

Suppose a support ticket opens Thursday `2026-03-05` at `15:00` in `America/New_York` with a **4-hour SLA**, `09:00–17:00` Mon–Fri working hours, and a company holiday on Friday `2026-03-06` (observed for Saturday `2026-03-07`). Sunday `2026-03-08` is the 23-hour US spring-forward day where `02:30` does not exist.

**With `stellar-time`:**

```ts
import {
    addBusinessHours,
    businessHoursBetween,
    createBusinessCalendar,
} from "stellar-time/business";
import { classifyWallTime } from "stellar-time/timezone";

const cal = createBusinessCalendar({
    workingHours: {
        start: Temporal.PlainTime.from("09:00"),
        end: Temporal.PlainTime.from("17:00"),
        timeZone: "America/New_York",
    },
    holidays: [
        { kind: "fixed", month: 3, day: 7, observance: "nearestWeekday" },
    ],
});
const opened = Temporal.ZonedDateTime.from(
    "2026-03-05T15:00[America/New_York]"
);

const due = addBusinessHours(opened, { hours: 4 }, cal); // 2026-03-09T11:00:00-04:00[America/New_York]
businessHoursBetween(opened, due, cal).total("hours"); // 4
classifyWallTime(
    Temporal.PlainDateTime.from("2026-03-08T02:30:00"),
    "America/New_York"
).status; // "skipped"
```

**Shortest correct native `Temporal` equivalent:**

```ts
const zone = "America/New_York";
const workStart = Temporal.PlainTime.from("09:00");
const workEnd = Temporal.PlainTime.from("17:00");
// Caller computes observance shifts (Sat 2026-03-07 -> Fri 2026-03-06)
const holidays = new Set(["2026-03-06"]);

function addSlaHours(start: Temporal.ZonedDateTime, hours: number) {
    let remainingNs = BigInt(hours) * 3_600_000_000_000n;
    let day = start.toPlainDate();
    while (remainingNs > 0n) {
        const isWorkingDay =
            day.dayOfWeek <= 5 && !holidays.has(day.toString());
        if (isWorkingDay) {
            const winStart = day.toZonedDateTime({
                timeZone: zone,
                plainTime: workStart,
            });
            const winEnd = day.toZonedDateTime({
                timeZone: zone,
                plainTime: workEnd,
            });
            const fromNs =
                start.epochNanoseconds > winStart.epochNanoseconds
                    ? start.epochNanoseconds
                    : winStart.epochNanoseconds;
            if (fromNs < winEnd.epochNanoseconds) {
                const availNs = winEnd.epochNanoseconds - fromNs;
                if (remainingNs <= availNs) {
                    return new Temporal.ZonedDateTime(
                        fromNs + remainingNs,
                        zone
                    );
                }
                remainingNs -= availNs;
            }
        }
        day = day.add({ days: 1 });
    }
    return start;
}

const opened = Temporal.ZonedDateTime.from(
    "2026-03-05T15:00[America/New_York]"
);
const due = addSlaHours(opened, 4); // 2026-03-09T11:00:00-04:00[America/New_York]

// Wall-time classification requires probing both disambiguations
const wall = Temporal.PlainDateTime.from("2026-03-08T02:30:00");
const earlier = wall.toZonedDateTime(zone, { disambiguation: "earlier" });
const later = wall.toZonedDateTime(zone, { disambiguation: "later" });
const wallStatus =
    Temporal.PlainDateTime.compare(earlier.toPlainDateTime(), wall) !== 0
        ? "skipped"
        : earlier.epochNanoseconds !== later.epochNanoseconds
          ? "ambiguous"
          : "unique";
if (wallStatus !== "skipped") throw new Error("Expected skipped wall time");
```

Even that native snippet omits fall-back fold accounting, `businessHoursBetween`, backwards deadlines (`subtractBusinessHours`), and lazy working-span iteration.

### Caller-Owned Policy Decisions

`stellar-time` keeps domain policy explicit rather than baking in hidden defaults:

- **Holiday calendars & observance rules:** You supply the rules (`fixed`, `nthWeekday`, `date`, `custom`, plus observance shifts); `stellar-time` does not ship a jurisdiction holiday database.
- **Single same-day working window:** `workingHours` intentionally requires `start < end` on the same civil date. Overnight or split shifts are modeled at the application layer.
- **Endpoint inclusivity:** Intervals make `[start, end)` vs. `[start, end]` explicit via `bounds`.
- **Wall-time disambiguation:** DST gaps and folds accept explicit `"compatible" | "earlier" | "later" | "reject"` policy where applicable.

### Core Guarantees

- **Zero wrapper classes** — Operates directly on native `Temporal.*` values (`PlainDate`, `ZonedDateTime`, `Instant`, `Duration`). No lock-in, no `.toTemporal()` ceremony.
- **Zero runtime dependencies & 100% synchronous** — `"dependencies": {}`, `"peerDependencies": {}`, zero top-level `await`, and zero bundled polyfill weight. (Runtimes without native Stage 4 `Temporal` still load `temporal-polyfill/global` at the application entry.)
- **12 tree-shakeable subpath exports** — `"sideEffects": false` with gzip budgets enforced in CI. Import only what you use (`stellar-time/format`, `stellar-time/cron`, etc.).
- **Strict boundary validation** — Rejects invalid inputs, `NaN` dates, invalid IANA zones, and impossible dates like `2026-02-30` with actionable `TypeError` (wrong type) / `RangeError` (invalid value) messages. `assertTemporalSupport()` throws an `Error` when `Temporal` is missing.

### Use `Temporal` Directly When...

You do not need `stellar-time` for straightforward native operations:

- **Basic date/time arithmetic** — `.add()`, `.subtract()`, `.until()`, `.since()`, `.with()`, and `.round()`.
- **Standard ISO 8601 / RFC 9557 parsing** — when native `Temporal.PlainDate.from()`, `Temporal.Instant.from()`, or `Temporal.ZonedDateTime.from()` already matches your input contract.
- **Direct zone conversion** — `instant.toZonedDateTimeISO(zone)` when the zone is already trusted and default disambiguation is fine.
- **One-off locale formatting** — `date.toLocaleString("en-US", { dateStyle: "medium" })` when you do not need pattern tokens or a bounded `Intl` cache.

---

## Install

```bash
bun add stellar-time
# or
npm install stellar-time
# or
pnpm add stellar-time
```

---

## Quick Start

### Everyday Formatting, Calendars & DST

```ts
import { format } from "stellar-time/format";
import { parsePlainDate } from "stellar-time/parse";
import { fiscalQuarter, monthGrid, startOfWeek } from "stellar-time/calendar";
import {
    classifyWallTime,
    inTimeZone,
    isDST,
    nextDSTTransition,
} from "stellar-time/timezone";
import { formatDuration, formatRelative } from "stellar-time/relative";
import { fromDate } from "stellar-time/interop";

const date = parsePlainDate("2026-10-15", "YYYY-MM-DD");
format(date, "dddd, MMMM D, YYYY"); // "Thursday, October 15, 2026"
startOfWeek(date); // 2026-10-12 (Monday)
fiscalQuarter(date, { startMonth: 10 }); // 1 (FY Q1)

const grid = monthGrid(Temporal.PlainYearMonth.from("2026-06"), {
    weekStartsOn: 7,
    fixedWeeks: true,
}); // 6 x 7 grid of Temporal.PlainDate

const instant = fromDate(new Date("2026-06-15T16:00:00Z"));
const ny = inTimeZone(instant, "America/New_York");
isDST(ny); // true
nextDSTTransition(ny); // 2026-11-01T01:00:00-05:00[America/New_York]
classifyWallTime(
    Temporal.PlainDateTime.from("2026-03-08T02:30:00"),
    "America/New_York"
).status; // "skipped"

formatRelative(Temporal.Instant.from("2026-06-15T19:00:00Z"), {
    now: instant,
    locale: "en-US",
}); // "in 3 hours"

formatDuration(Temporal.Duration.from({ hours: 2, minutes: 30 }), {
    style: "short",
}); // "2 hr, 30 min"
```

### Scheduling, Availability, SLAs, RRULE & Cron

```ts
import { instantInterval, subtractAll } from "stellar-time/interval";
import {
    addBusinessDays,
    createBusinessCalendar,
    holidaysInYear,
} from "stellar-time/business";
import { occurrences, parseRRule } from "stellar-time/recurrence";
import { nextCronRun, parseCron } from "stellar-time/cron";

// Free-busy availability math in O((n + m) log(n + m))
const freeSlots = subtractAll(
    [
        instantInterval(
            Temporal.Instant.from("2026-06-15T09:00:00Z"),
            Temporal.Instant.from("2026-06-15T17:00:00Z")
        ),
    ],
    [
        instantInterval(
            Temporal.Instant.from("2026-06-15T10:00:00Z"),
            Temporal.Instant.from("2026-06-15T11:30:00Z")
        ),
    ]
); // [09:00..10:00, 11:30..17:00]

// Business calendar with weekend observance shifts
const usCal = createBusinessCalendar({
    holidays: [
        { kind: "fixed", month: 7, day: 4, observance: "nearestWeekday" },
    ],
});
holidaysInYear(2026, usCal); // [2026-07-03] (observed Friday)
addBusinessDays(Temporal.PlainDate.from("2026-07-02"), 1, usCal); // 2026-07-06

// DST-safe RFC 5545 recurrence
const standup = parseRRule(
    "FREQ=MONTHLY;BYDAY=3TU;COUNT=3",
    Temporal.ZonedDateTime.from("2026-01-01T09:00[America/New_York]")
);
const dates = Array.from(occurrences(standup));

// DST-safe cron schedule
const job = parseCron("30 9 * * MON-FRI", { timeZone: "America/New_York" });
nextCronRun(
    job,
    Temporal.ZonedDateTime.from("2026-03-06T10:00[America/New_York]")
); // 2026-03-09T09:30:00-04:00[America/New_York]
```

---

## Subpath Modules

Every module is available as a dedicated tree-shakeable subpath and re-exported from the root entry `stellar-time`. Bundlers keep only what you import, so both forms produce the same code:

```ts
import { isLeapYear } from "stellar-time";
import { isWeekend } from "stellar-time/calendar";

isLeapYear(2028); // true
isWeekend(Temporal.PlainDate.from("2026-06-13")); // true
```

Measured with Bun's minifier, one function from the root costs about 0.4–0.5 kB gzip, a whole subpath 0.5–5.2 kB, and the entire root namespace about 22.8 kB. See the [bundle measurements](https://github.com/masomh-personal/stellar-time/blob/main/docs/v2-baseline.md#phase-10-consumer-bundles).

| Subpath                   | Exports                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stellar-time/probe`      | `hasTemporalSupport`, `assertTemporalSupport`                                                                                                                                                                                                                                                                                                                                               |
| `stellar-time/compare`    | `compareTemporal`, `isBefore`, `isAfter`, `isEqual`, `isSameDay`, `isSameMonth`, `isSameYear`, `isBetween`, `min`, `max`, `clamp`, `sortAsc`, `sortDesc`                                                                                                                                                                                                                                    |
| `stellar-time/calendar`   | `startOfDay`, `endOfDay`, `startOfWeek`, `endOfWeek`, `startOfMonth`, `endOfMonth`, `startOfQuarter`, `endOfQuarter`, `startOfYear`, `endOfYear`, `quarterOfYear`, `fiscalYear`, `fiscalQuarter`, `startOfFiscalYear`, `endOfFiscalYear`, `startOfFiscalQuarter`, `endOfFiscalQuarter`, `isWeekend`, `localeWeekSettings`, `isLeapYear`, `eachDayOfInterval`, `eachDayOfMonth`, `monthGrid` |
| `stellar-time/timezone`   | `isValidTimeZone`, `inTimeZone`, `getTimeZoneOffset`, `isDST`, `nextDSTTransition`, `previousDSTTransition`, `formatTimeZoneName`, `compareTimeZones`, `classifyWallTime`                                                                                                                                                                                                                   |
| `stellar-time/format`     | `format`, `formatIsoWeekDate`                                                                                                                                                                                                                                                                                                                                                               |
| `stellar-time/parse`      | `parsePlainDate`, `parsePlainTime`, `parsePlainDateTime`, `parseZonedDateTime`, `parseInstant`, `parseRfc3339Instant`, `parseRfc9557ZonedDateTime`, `parseIsoDate`, `parseIsoWeekDate`                                                                                                                                                                                                      |
| `stellar-time/relative`   | `formatRelative`, `formatCalendarRelative`, `formatDuration`                                                                                                                                                                                                                                                                                                                                |
| `stellar-time/interop`    | `fromDate`, `toDate`, `fromUnixSeconds`, `toUnixSeconds`, `fromUnixMilliseconds`, `toUnixMilliseconds`                                                                                                                                                                                                                                                                                      |
| `stellar-time/interval`   | `dateRange`, `instantInterval`, `zonedInterval`, `isEmptyInterval`, `intervalDuration`, `contains`, `overlaps`, `abuts`, `intersection`, `union`, `subtract`, `merge`, `gaps`, `subtractAll`, `intersectAll`, `clampInterval`, `splitBy`, `eachInterval`, `eachDay`, `eachHour`                                                                                                             |
| `stellar-time/business`   | `createBusinessCalendar`, `isHoliday`, `holidaysInYear`, `eachHoliday`, `isBusinessDay`, `nextBusinessDay`, `previousBusinessDay`, `addBusinessDays`, `subtractBusinessDays`, `countBusinessDays`, `eachBusinessDay`, `addBusinessHours`, `subtractBusinessHours`, `businessHoursBetween`, `nextWorkingTime`, `previousWorkingTime`, `eachWorkingInterval`                                  |
| `stellar-time/recurrence` | `createRecurrenceRule`, `occurrences`, `occurrencesBetween`, `nextOccurrence`, `previousOccurrence`, `parseRRule`, `toRRule`                                                                                                                                                                                                                                                                |
| `stellar-time/cron`       | `parseCron`, `matchesCron`, `nextCronRun`, `previousCronRun`, `cronRunsBetween`                                                                                                                                                                                                                                                                                                             |

---

## Runtime & TypeScript Support

| Environment                                                 | Stage 4 `Temporal` | Setup                                   |
| ----------------------------------------------------------- | ------------------ | --------------------------------------- |
| **Node.js >= 26**, **Bun >= 1.4**, **Deno >= 2.7**          | Native (0 kB)      | Works out of the box                    |
| **Chrome/Edge >= 144**, **Firefox >= 139**                  | Native (0 kB)      | Works out of the box                    |
| **Cloudflare Workers** (`compatibility_date >= 2026-12-01`) | Native (0 kB)      | Works out of the box                    |
| **Node.js 22 / 24 LTS**, **Safari <= 27.2**, **Hermes**     | Polyfill           | Preload `temporal-polyfill/global` once |

Safari 27.3, currently in beta, adds native `Temporal`; until it ships, load the polyfill for Safari users.

For runtimes without native Stage 4 `Temporal`, install [`temporal-polyfill`](https://www.npmjs.com/package/temporal-polyfill) `v1.x` as an application dependency and load it once, before any `stellar-time` call:

```bash
npm install temporal-polyfill@1
```

```ts
// Browser / SSR entry. The global entry leaves native Temporal in place.
import "temporal-polyfill/global";
```

```bash
# Node.js 22 / 24 LTS:
node --import temporal-polyfill/global ./app.mjs
```

To load the polyfill only where needed, or to fail fast with a clear message, see the [setup guide](https://stellar-time.hamadeh.dev/guides/compatibility-and-setup/) and `assertTemporalSupport` in `stellar-time/probe`.

### TypeScript

`stellar-time` exposes native `Temporal.*` types directly in its `.d.ts` files. Requires **TypeScript 6 or 7** (both are tested with `NodeNext` and `Bundler` resolution) with `ESNext.Temporal` (or `ESNext`) in `tsconfig.json`. TypeScript 5 is not supported:

```json
{
    "compilerOptions": {
        "lib": ["ES2022", "ESNext.Temporal"]
    }
}
```

---

## Upgrading from v1

v2 keeps every v1 export and import path. It corrects results around DST transitions, calendar month ends, cron day matching and YEARLY recurrence, and rejects ambiguous parse patterns and explicit `null` options. Read the [migration guide](https://stellar-time.hamadeh.dev/guides/migrating-to-v2/) before upgrading.

---

## Documentation

- **[Full Documentation & Guides](https://stellar-time.hamadeh.dev)** — Getting started, compatibility setup, module picker, cookbook, and benchmarks.
- **[API Reference](https://stellar-time.hamadeh.dev/api/)** — All 12 modules, including error classes and the conditions that cause each exception.
- **[Specification](https://github.com/masomh-personal/stellar-time/blob/main/docs/spec.md)** — Formal design contract, error semantics, and DST/calendar invariants.
- **[Changelog](https://github.com/masomh-personal/stellar-time/blob/main/CHANGELOG.md)** — Release history.
- **[Migrating from v1](https://stellar-time.hamadeh.dev/guides/migrating-to-v2/)** — Breaking changes, replacements and new APIs in v2.

---

## Local verification

Run `env bun run check` with your installed Bun. To match GitHub Actions, run `env bun run check:ci`. It uses `bunx` to fetch and cache the official Bun version pinned in `.bun-version` without changing your global installation. Distribution builds can use different ICU data even at the same Bun version, affecting localized date formatting.

## License

[MIT](https://github.com/masomh-personal/stellar-time/blob/main/LICENSE)
