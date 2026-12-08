# stellar-time

Zero-dependency, pure-ESM, TypeScript-native date and time utilities built directly on top of the TC39 Stage 4 [`Temporal`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Temporal) API.

- **Zero runtime dependencies** (`"dependencies": {}`, `"peerDependencies": {}`).
- **Native-first & 100% synchronous** — operates directly on native `Temporal.*` values with zero wrapper classes and zero top-level `await`.
- **Tree-shakeable subpath exports** — `"sideEffects": false`, one subpath per module (`stellar-time/format`, `stellar-time/calendar`, etc.) plus root barrel (`stellar-time`).
- **Strict boundary validation** — actionable `TypeError` / `RangeError` errors on invalid inputs, `NaN` dates, invalid IANA zones, and impossible calendar dates like `2026-02-30`.

---

## Requirements

### Runtime Support

Native Stage 4 `Temporal` works out of the box with **0 kB polyfill overhead** on:

- **Node.js** `>= 26`
- **Bun** `>= 1.4`
- **Deno** `>= 2.7`
- **Chrome / Edge** `>= 144`, **Firefox** `>= 139`, **Safari** `>= 27.3`
- **Cloudflare Workers** (`compatibility_date >= 2026-12-01`)

For **Node.js 22/24 LTS**, **Safari ≤ 27.2**, or **React Native (Hermes)**, preload [`temporal-polyfill`](https://www.npmjs.com/package/temporal-polyfill) (`v1.x`) once at application startup:

```ts
// Browser / SSR app entry:
import "temporal-polyfill/global";
```

```bash
# Node.js 22 / 24 LTS:
node --import temporal-polyfill/global ./app.mjs
```

### TypeScript Requirement

`stellar-time` exposes native `Temporal.*` types directly in its `.d.ts` declarations. Downstream TypeScript consumers require **TypeScript 6+** with `ESNext.Temporal` (or `ESNext`) in `tsconfig.json`:

```json
{
    "compilerOptions": {
        "lib": ["ES2022", "ESNext.Temporal"]
    }
}
```

---

## Install

```bash
bun add stellar-time
# or
npm install stellar-time
```

---

## Quick Start

```ts
import { format } from "stellar-time/format";
import { parsePlainDate } from "stellar-time/parse";
import { monthGrid, startOfWeek } from "stellar-time/calendar";
import { inTimeZone, isDST, nextDSTTransition } from "stellar-time/timezone";
import { formatDuration, formatRelative } from "stellar-time/relative";
import { fromDate } from "stellar-time/interop";

const date = parsePlainDate("2026-06-15", "YYYY-MM-DD");
format(date, "dddd, MMMM D, YYYY"); // "Monday, June 15, 2026"
startOfWeek(date); // Temporal.PlainDate (2026-06-15)

const grid = monthGrid(Temporal.PlainYearMonth.from("2026-06"), {
    weekStartsOn: 7,
    fixedWeeks: true,
}); // 6 x 7 grid of Temporal.PlainDate

const instant = fromDate(new Date("2026-06-15T16:00:00Z"));
const ny = inTimeZone(instant, "America/New_York");
isDST(ny); // true
nextDSTTransition(ny); // 2026-11-01T01:00:00-05:00[America/New_York]

formatRelative(Temporal.Instant.from("2026-06-15T19:00:00Z"), {
    now: instant,
    locale: "en-US",
}); // "in 3 hours"

formatDuration(Temporal.Duration.from({ hours: 2, minutes: 30 }), {
    style: "short",
}); // "2 hr, 30 min"
```

---

## Modules (`v0.1.0`)

| Subpath                   | Exports                                                                                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stellar-time/probe`      | `hasTemporalSupport`, `assertTemporalSupport`                                                                                                                                                                                   |
| `stellar-time/compare`    | `compareTemporal`, `isBefore`, `isAfter`, `isEqual`, `isSameDay`, `isSameMonth`, `isSameYear`, `isBetween`, `min`, `max`, `clamp`, `sortAsc`, `sortDesc`                                                                        |
| `stellar-time/calendar`   | `startOfWeek`, `endOfWeek`, `startOfMonth`, `endOfMonth`, `startOfQuarter`, `endOfQuarter`, `startOfYear`, `endOfYear`, `quarterOfYear`, `isWeekend`, `isLeapYear`, `eachDayOfInterval`, `eachDayOfMonth`, `monthGrid`          |
| `stellar-time/timezone`   | `isValidTimeZone`, `inTimeZone`, `getTimeZoneOffset`, `isDST`, `nextDSTTransition`, `previousDSTTransition`, `formatTimeZoneName`, `compareTimeZones`                                                                           |
| `stellar-time/format`     | `format`                                                                                                                                                                                                                        |
| `stellar-time/parse`      | `parsePlainDate`, `parsePlainTime`, `parsePlainDateTime`, `parseZonedDateTime`, `parseInstant`                                                                                                                                  |
| `stellar-time/relative`   | `formatRelative`, `formatDuration`                                                                                                                                                                                              |
| `stellar-time/interop`    | `fromDate`, `toDate`, `fromUnixSeconds`, `toUnixSeconds`, `fromUnixMilliseconds`, `toUnixMilliseconds`                                                                                                                          |
| `stellar-time/interval`   | `dateRange`, `instantInterval`, `zonedInterval`, `isEmptyInterval`, `contains`, `overlaps`, `abuts`, `intersection`, `union`, `subtract`, `merge`, `gaps`, `clampInterval`, `splitBy`, `eachDay`, `eachHour`                    |
| `stellar-time/business`   | `createBusinessCalendar`, `isHoliday`, `isBusinessDay`, `nextBusinessDay`, `previousBusinessDay`, `addBusinessDays`, `subtractBusinessDays`, `countBusinessDays`, `eachBusinessDay`, `addBusinessHours`, `businessHoursBetween` |
| `stellar-time/recurrence` | `createRecurrenceRule`, `occurrences`, `occurrencesBetween`, `nextOccurrence`, `previousOccurrence`, `parseRRule`, `toRRule`                                                                                                    |

All exports are also available from the root entry `stellar-time`.

---

## Development

```bash
bun install
bun run check       # format:check, lint, typecheck, build, test, smoke:node, smoke:node:polyfill, check:size, docs:verify-examples
npx --yes publint   # validate package.json exports and types
```

See [`docs/spec.md`](docs/spec.md) for the full `v0.1.0` contract and [`docs/roadmap.md`](docs/roadmap.md) for planned `v0.2.0` modules (`/interval`, `/business`, `/recurrence`).

## License

MIT
