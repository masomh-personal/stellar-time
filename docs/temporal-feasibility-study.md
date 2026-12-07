# Temporal-Backed Date/Time Library: Feasibility Study & Architecture Blueprint

**Date:** December 6, 2026  
**Scope:** Evaluating a zero-dependency, pure-ESM, TypeScript-native date/time library built directly on top of the TC39 `Temporal` API — as a sibling package to `stellar-ds`.

---

## Executive Verdict: **YES — Native-First, Zero-Polyfill-Machinery, Temporal-Additive Architecture**

Building a modern date/time library on top of `Temporal` is **highly viable and ideally timed** for late 2026 / early 2027. Native `Temporal` is **Stage 4** (merging into ECMA-262 / ECMA-402, slated for ES2027) and already ships unflagged in **Chrome/Edge 144**, **Firefox 139**, **Node.js 26**, **Bun 1.4**, **Deno 2.7**, and **Cloudflare Workers** (`compatibility_date >= 2026-12-01`). **Safari 27.3 Beta** added full support on November 16, 2026 (GA expected Q1 2027).

### Critical Architectural Pivot (Why We Dropped In-Library Dynamic Polyfilling)

An initial hypothesis was to ship a conditional runtime polyfill inside the library (`typeof Temporal !== "undefined"` + dynamic `import()` fallback, deleted later). Deeper review revealed **four fatal traps** with shipping polyfill plumbing inside a library:

1. **Top-Level `await` (TLA) Poisoning:** Putting `await import(...)` in an ESM library entry infects the consumer's module graph — breaking Rollup/Vite IIFE and Web Worker builds (`UNSUPPORTED_FEATURE`), preventing Vite/Rolldown from tree-shaking unused exports (Vite #22362), breaking Vite SSR module inlining (Vite #7356), and triggering **Safari's TLA execution-order bug** on Safari ≤ 27.2 (the exact browser needing the fallback).
2. **Bundler Static Analysis Breaks "Optional" Polyfill Installs:** Any static string literal `import("temporal-polyfill")` in a library entrypoint is resolved at build time by Vite/Rollup/Webpack/esbuild — forcing even native-only consumers to install it or hit build errors.
3. **Private Ponyfills Cause Cross-Realm Brand Mismatches:** Loading a private ponyfill copy without setting `globalThis.Temporal` breaks internal-slot brand checks and `instanceof` if any other module uses native `Temporal` or a separate polyfill copy.
4. **Window Mismatch:** With Safari 27.3 already in beta, building complex in-library fallback plumbing for a browser gap ~2–3 months from closing violates KISS and YAGNI.

### The 3 Non-Negotiable Architectural Rules

1. **Zero in-library polyfill machinery (`"dependencies": {}`, `"peerDependencies": {}`, 100% synchronous).**  
   Bind directly to `globalThis.Temporal`. Applications targeting **Safari ≤ 27.2**, **Node 22/24 LTS**, or **React Native (Hermes)** load **`temporal-polyfill` v1.x** once at app startup (`import "temporal-polyfill/global"` or `node --import temporal-polyfill/global`) — the exact same contract used for other standard globals (`structuredClone`, `Iterator` helpers, `AbortSignal.timeout`). **Never recommend `@js-temporal/polyfill`** (stuck at `0.5.1` alpha from March 2025, bundles `JSBI` at ~44–52 kB min+gzip, no global ESM shim).
2. **Do NOT wrap Temporal's 8 classes — operate directly on native `Temporal` values.**  
   `Temporal` already solved immutability, IANA time zones, DST-safe math, and RFC 9557 serialization. Thin Day.js-style wrapper classes add complexity and have a shrinking moat. Instead, ship **tree-shakeable, pure functions and focused value objects** covering both everyday developer ergonomics (formatting, parsing, time zone helpers, comparisons, `startOf`/`endOf`, relative time) and the high-value capabilities TC39 intentionally omitted (intervals/ranges, business calendars & holidays, DST-safe recurrence/schedules).
3. **Clean runtime probing & TypeScript `.d.ts` hygiene.**
    - Probe Stage 4 completeness via `typeof globalThis.Temporal?.ZonedDateTime?.prototype?.getTimeZoneTransition === "function"` (not shallow `typeof Temporal !== "undefined"`, which false-positives on stale `0.4.x` shims; and avoid unnecessary coupling to `Date.prototype.toTemporalInstant`, using `Temporal.Instant.fromEpochMilliseconds(date.getTime())` instead).
    - Design public `.d.ts` types explicitly so downstream consumers without `"lib": ["esnext.temporal"]` don't hit unexpected `TS2503: Cannot find namespace 'Temporal'` errors.

---

## 1. Runtime & Browser Compatibility Baseline (December 2026)

Source: [MDN `Temporal` Reference](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Temporal), [`mdn/browser-compat-data`](https://github.com/mdn/browser-compat-data/blob/main/javascript/builtins/Temporal.json), Can I Use (~72.13% global browser share), and vendor release notes.

- **TC39 Status:** Stage 4 (ES2027)
- **MDN BCD Status:** `standard_track: true`, `experimental: false`, `deprecated: false`
- **MDN Baseline Status:** **Limited availability** (pending Safari 27.3 GA)
- **TypeScript Support:** Built-in lib types (`esnext.temporal` / `esnext`) shipped since **TypeScript 6.0** (supported in TypeScript 7.x)

| Runtime / Browser                     | Engine         | Unflagged Version           | Status (Dec 2026) | Flags & Notes                                                                                                                                  |
| ------------------------------------- | -------------- | --------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **Chrome / Chrome Android / WebView** | V8             | **144** (Jan 13, 2026)      | Stable            | Unflagged                                                                                                                                      |
| **Microsoft Edge / Opera**            | V8             | **144** (Jan 15, 2026)      | Stable            | Mirrors Chromium                                                                                                                               |
| **Firefox / Firefox Android**         | SpiderMonkey   | **139** (May 27, 2025)      | Stable            | Earlier Nightly 135–138 used `javascript.options.experimental.temporal`                                                                        |
| **Safari / Safari iOS / WebView iOS** | JavaScriptCore | **27.3** (Beta)             | **Not in stable** | Stable through 27.2 lacks it; added in Safari 27.3 Beta (Nov 16, 2026) & TP 249. Earlier JSC needed `--useTemporal=true`                       |
| **Node.js**                           | V8             | **26.0.0** (May 5, 2026)    | Stable            | On by default in 26+ (`--v8-disable-temporal-support` disables). **Absent unflagged in Node 22 & 24 LTS** (avoid `--harmony-temporal` in prod) |
| **Bun**                               | JavaScriptCore | **1.4.0**                   | Stable            | On by default (`BUN_JSC_useTemporal=0` disables)                                                                                               |
| **Deno**                              | V8             | **2.7**                     | Stable            | Stabilized on V8 14.5 (`--unstable-temporal` no longer needed)                                                                                 |
| **Cloudflare Workers**                | `workerd`      | Compat date `>= 2026-12-01` | Stable / Opt-in   | `temporal` compat flag for older dates; `no_temporal` disables                                                                                 |
| **React Native**                      | Hermes         | None                        | Unsupported       | Not implemented; requires polyfill                                                                                                             |

---

## 2. Ecosystem Research: What Has Actually Shipped

| Library / Project                                                     | Architecture & Loading Strategy                                                                                                                                                                                                | Key Lesson for Our Design                                                                                                                                                                                                                  |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **[`atemporal`](https://github.com/NaturalDevCR/atemporal) (v3)**     | Day.js-inspired wrapper around `Temporal.ZonedDateTime`. Default ESM entry uses **ES2022 TLA** to dynamically `import("@js-temporal/polyfill")` on fallback; CJS uses sync `require()`.                                        | Proves conditional loading works, **and** proves the TLA tax: forced to maintain a separate `atemporal/compat` non-TLA entry, inherits `@js-temporal/polyfill`'s ~45–52 kB gzip weight, and maintains self-contained TS types for TS 5.4+. |
| **[FullCalendar v7](https://fullcalendar.io/docs/temporal-polyfill)** | Public API still uses `Date`; internals use `temporal-polyfill` as a required **peer dependency** via its tree-shakeable record-function API (`temporal-polyfill/fns/*`), planning to migrate via `temporal-polyfill-codemod`. | Validates avoiding TLA and avoiding global mutation inside a library, while proving `temporal-polyfill` v1 is the production-grade polyfill standard.                                                                                      |
| **`date-fns`, `Luxon`, `Day.js`**                                     | Remain `Date`-based in core; Temporal interop exists only via third-party adapters (e.g., `useTemporal`'s ~3 kB adapter).                                                                                                      | Massive whitespace exists for a **Temporal-native, tree-shakeable utility + scheduling library** (the `date-fns` + `rrule` + business-calendar successor built directly on native `Temporal`).                                             |

---

## 3. Polyfill Landscape & Backend Coverage Matrix

For legacy runtimes (Safari ≤ 27.2, Node 22/24 LTS, React Native/Hermes), consumers load a global polyfill at app startup.

### Polyfill Size Comparison (Bundled with Vite 8 / `oxc-minify`)

| Package                                          | Minified     | Min + Gzip        | Brotli       | BigInt Strategy     | Spec Currency         |
| ------------------------------------------------ | ------------ | ----------------- | ------------ | ------------------- | --------------------- |
| Native `Temporal`                                | 0.00 kB      | 0.00 kB           | 0.00 kB      | Native `BigInt`     | Stage 4 (ES2027)      |
| `temporal-polyfill-lite`                         | 51.16 kB     | 17.88 kB          | 15.76 kB     | Native `BigInt`     | Current               |
| **`temporal-polyfill`** (`iso8601` + `gregory`)  | **57.81 kB** | **19.2–19.37 kB** | **17.47 kB** | **Native `BigInt`** | **Nov 2026 (v1.0.9)** |
| `temporal-polyfill-lite` (`calendars-full`)      | 61.96 kB     | 22.02 kB          | 19.40 kB     | Native `BigInt`     | Current               |
| **`temporal-polyfill`** (`/full`, all calendars) | **67.17 kB** | **23.0–23.11 kB** | **20.67 kB** | **Native `BigInt`** | **Nov 2026 (v1.0.9)** |
| `@js-temporal/polyfill` (`0.5.1` alpha)          | 154–160 kB   | 44.1–52.1 kB      | 39.37 kB     | Bundles `JSBI`      | Mar 2025 (stale)      |
| `@formatjs/temporal` (WIP)                       | 229.63 kB    | 71.28 kB          | 49.97 kB     | —                   | WIP                   |

### Native `Temporal` vs. Polyfill Compatibility Matrix

| Temporal Type / Feature                         | Used by Library For                                                                                    | Native Stage 4                                                 | `@js-temporal/polyfill@0.5.1` _(Avoid)_                          | `temporal-polyfill@1.0.9` _(Recommended)_                                          |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **`Temporal.Instant`**                          | UTC timestamps, `Date` interop (`fromEpochMilliseconds`), exact intervals                              | Full, native `BigInt`                                          | Backed by **JSBI** (slower, 2.5× bloat)                          | Full, native `BigInt`                                                              |
| **`Temporal.ZonedDateTime`**                    | Time zone conversions, DST transitions (`getTimeZoneTransition`), wall-clock recurrence, working hours | Full                                                           | Lags 2025–2026 Stage 4 polish & `Intl` updates                   | Full; Hermes `Intl` lacks IANA alias resolution (`US/Mountain` ≠ `America/Denver`) |
| **`Temporal.PlainDate`**                        | Calendar math, business days, holidays, date ranges, calendar grids                                    | Full                                                           | Covered                                                          | Full (`iso8601` + `gregory`; `/full` for 14 non-ISO calendars)                     |
| **`Temporal.PlainTime`**                        | Business hours windows, wall-clock schedules, time rounding                                            | Full                                                           | Covered                                                          | Full                                                                               |
| **`Temporal.PlainDateTime`**                    | Floating local wall-clock events before TZ binding                                                     | Full                                                           | Covered                                                          | Full                                                                               |
| **`Temporal.Duration`**                         | Humanized durations, relative time, interval lengths, arithmetic                                       | Full (`Intl.DurationFormat`)                                   | Had Node 23 `Intl.DurationFormat` recursion fixes                | Full                                                                               |
| **`Temporal.Now`**                              | Default clock (always injectable for deterministic testing)                                            | Full (reduced browser precision: 1 ms FF, 0.1/0.005 ms Chrome) | Covered                                                          | Full                                                                               |
| **`Temporal.PlainYearMonth` / `PlainMonthDay`** | Month grids, billing periods, annual fixed holidays                                                    | Full                                                           | Covered                                                          | Full                                                                               |
| **`Intl.DateTimeFormat`** Temporal support      | Locale-aware formatting & month/weekday names                                                          | Built-in                                                       | Requires polyfilled `Intl` wrapper; Node 23 offset TZ divergence | Full; `chinese`/`dangi` delegate to host `Intl` (rare 1-day historical drift)      |

---

## 4. Target Public API Surface (Temporal-Native, Non-Wrapping)

Instead of wrapping Temporal's 8 classes, expose **modular, tree-shakeable subpath exports** (`"sideEffects": false`) organized from everyday ergonomics to complex capabilities TC39 deliberately omitted:

### Tier 1 — Everyday Ergonomics (Fast, Obvious, Zero Lock-In)

- **Formatting & Parsing (`/format`, `/parse`):**
    - Token-based formatter & strict parser (`YYYY`, `MM`, `DD`, `HH`, `mm`, `ss`, `SSS`, `ZZ`, `zzz`, localized month/weekday names via `Intl`) operating directly on `PlainDate`, `PlainTime`, `PlainDateTime`, `ZonedDateTime`, and `Instant`.
    - Relative time & humanized duration formatting (`formatRelative`, `formatDuration` over `Intl.RelativeTimeFormat` / `Intl.DurationFormat` with clean auto-unit selection, e.g., `"in 3 hours"`, `"2 days ago"`).
- **Time Zone Utilities (`/timezone`):**
    - `isValidTimeZone`, `getTimeZoneOffset`, `inTimeZone`, `isDST`, `nextDSTTransition`, `previousDSTTransition`, `formatTimeZoneName`, `compareTimeZones` — cleanly exposing `ZonedDateTime` + `Intl` without boilerplate.
- **Calendar & Boundary Helpers (`/calendar`, `/compare`):**
    - `startOfWeek` / `endOfWeek` (configurable `weekStartsOn`), `startOfMonth` / `endOfMonth`, `startOfQuarter` / `endOfQuarter`, `startOfYear` / `endOfYear`.
    - `isBefore`, `isAfter`, `isEqual`, `isSameDay`, `isSameMonth`, `isSameYear`, `isBetween`, `min`, `max`, `clamp`, `sortAsc` / `sortDesc` (compatible with `stellar-ds/compare` `Comparator<T>`).
    - Calendar grid generators (`eachDayOfMonth`, `monthGrid` with leading/trailing days for date-picker UIs).
- **Legacy `Date` & Epoch Interop (`/interop`):**
    - `fromDate`, `toDate`, `fromUnixSeconds`, `toUnixSeconds`, `fromUnixMilliseconds`, safe RFC 9557 parsing with explicit `offset` policy (`"ignore"` vs `"use"` vs `"reject"`).

### Tier 2 — Complex Primitives TC39 Left Out (High Community Demand)

- **Intervals & Ranges (`/interval`, `/range`):**
    - `DateRange` (`PlainDate`–`PlainDate`) and `InstantInterval` / `ZonedInterval` (`[start, end)` half-open & `[start, end]` closed semantics).
    - Set & query operations: `contains`, `overlaps`, `abuts`, `intersection`, `union`, `subtract`, `merge` (coalescing overlapping ranges), `gaps`, `clamp`, `splitBy`, `eachDay` / `eachHour` lazy iterators.
- **Business Calendars & Working Time (`/business`):**
    - Composable `BusinessCalendar` with configurable weekend days, fixed/floating holiday rules, and observance shifts (e.g., weekend → Monday).
    - `isBusinessDay`, `nextBusinessDay`, `previousBusinessDay`, `addBusinessDays`, `subtractBusinessDays`, `countBusinessDays`, `eachBusinessDay`, plus working-hours SLA math across IANA time zones.
- **Recurrence & Schedules (`/recurrence`):**
    - DST-safe recurring rule engine (daily, weekly by weekday, monthly by day or nth weekday like "3rd Tuesday at 09:00 `America/New_York`", yearly, with `count`, `until`, `interval`, and `exdates`).
    - Lazy iterator API: `occurrencesBetween(start, end)`, `nextOccurrence(after)`, `previousOccurrence(before)`, plus lightweight RFC 5545 `RRULE` string parse/serialize.

---

## 5. Runtime Detection & Loading Decision Flowchart

```mermaid
flowchart TD
    A[Consumer App Boots] --> B{"Host runtime ships Stage 4 Temporal?<br/>globalThis.Temporal?.ZonedDateTime?.prototype?.getTimeZoneTransition === 'function'"}

    B -->|Yes: Bun 1.4+, Node 26+, Deno 2.7+,<br/>Chrome/Edge 144+, Firefox 139+,<br/>Safari 27.3+, Workers >= 2026-12-01| C[No polyfill loaded<br/>0 kB overhead · 100% sync]

    B -->|No: Safari <= 27.2, Node 22/24 LTS,<br/>Hermes/RN, older browsers| D{App-level polyfill strategy}

    D -->|Server / SSR / Simple App| E["App entry imports:<br/>import 'temporal-polyfill/global'<br/>or node --import temporal-polyfill/global<br/>(~19.2 kB gzip once at startup)"]

    D -->|Browser-only lazy optimization| F["App bootstrap checks probe;<br/>if false, awaits import('temporal-polyfill/global')<br/>before mounting app"]

    D -->|Not polyfilled| G["Library helper throws actionable Error:<br/>'Stage 4 Temporal required. Upgrade runtime<br/>or import temporal-polyfill/global'"]

    C --> H["Library runs directly against globalThis.Temporal<br/>Zero dependencies · Zero TLA · 100% sync · Tree-shakeable"]
    E --> H
    F --> H
```

### Edge-Case Playbook

- **SSR (Next.js / Nuxt / SvelteKit / Vite SSR):** App preloads `import "temporal-polyfill/global"` in server entry (Node 22/24) and client entry (Safari ≤ 27.2). Library stays 100% synchronous with zero Vite SSR TLA issues.
- **Cloudflare Workers / Edge:** Set `compatibility_date >= "2026-12-01"` (or `temporal` flag) for native 0 kB support.
- **CI Matrix:** Test every commit on **Bun 1.4+ & Node 26** (native `Temporal`) AND **Node 22 & 24 LTS** with `node --import temporal-polyfill/global` to guarantee behavioral parity across native and polyfilled environments.
- **Bundler Tree-Shaking:** Because the library has `"dependencies": {}`, `"sideEffects": false`, and one subpath export per module, bundlers keep only the exact functions imported — with zero polyfill code in the library graph.

---

## 6. Risks Ranked by Severity

| Severity   | Risk                                               | Concrete Failure Mode                                                                                                                                                                                                                                                                                                                                                                                           | Mitigation                                                                                                                                                                                                                                                                                         |
| ---------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **HIGH**   | **TypeScript `.d.ts` `TS2503` Errors**             | Downstream TypeScript consumers whose `tsconfig.json` doesn't include `"lib": ["esnext.temporal"]` fail typechecking with `TS2503: Cannot find namespace 'Temporal'` if `.d.ts` references global `Temporal` naively.                                                                                                                                                                                           | Explicitly decide at scaffolding: either require TS 6+ with `esnext.temporal` (documented clearly) OR define lightweight ambient/structural types compatible with native `Temporal` and `temporal-polyfill`.                                                                                       |
| **HIGH**   | **Native vs. Polyfill Behavioral Drift**           | Subtle edge differences: `chinese`/`dangi` 1-day historical drift vs native ICU; Hermes `Intl` IANA alias bug (`US/Mountain` ≠ `America/Denver`); `Temporal.Now` resolution differences (1 ms FF vs 0.1/0.005 ms Chrome); `ZonedDateTime.from()` throwing `RangeError` on `offset: "reject"` across tzdb updates; ISO 8601-2 duration strings (`P3W1D`, `-P1M`) rejected by strict ISO 8601-1 external parsers. | Default to `iso8601` calendar; normalize IANA primary IDs; expose explicit `offset` policy in parsers; run identical CI suites on native (Bun 1.4 / Node 26) and polyfilled (Node 22/24) runtimes.                                                                                                 |
| **MEDIUM** | **DST & Calendar Edge Cases in Tier 2 Primitives** | Recurrence rules and business-hours SLA calculations fail on spring-forward gaps (missing 02:00 AM), fall-back repeated hours, leap-day recurrences (Feb 29), and 23/25-hour days if written naively.                                                                                                                                                                                                           | Always schedule wall-clock recurrences via `PlainDate`/`PlainTime` → `toZonedDateTime({ disambiguation })`, compute exact durations via `Instant`, and test explicitly against `America/New_York`, `Europe/London`, `Australia/Lord_Howe` (30-min DST), and `Pacific/Apia` (skipped calendar day). |
| **MEDIUM** | **Stale Global `Temporal` Shims**                  | An app accidentally loads an outdated `0.4.x` polyfill (missing `getTimeZoneTransition`, `calendarId`, `timeZoneId`), causing confusing mid-execution `TypeError`s.                                                                                                                                                                                                                                             | Provide an exported `assertTemporalSupport()` / lazy probe checking `ZonedDateTime.prototype.getTimeZoneTransition` with a clear, actionable error message.                                                                                                                                        |
| **LOW**    | **ESM-Only Consumer Friction**                     | Pure ESM excludes legacy CommonJS apps on Node < 20.19 and older Jest (< 30.4) setups without `--experimental-vm-modules`.                                                                                                                                                                                                                                                                                      | Intentional tradeoff matching `stellar-ds` (`"type": "module"`, Node `>=22`, where `require(esm)` works natively).                                                                                                                                                                                 |

---

## 7. Migration & Sunset Path (Zero Code Churn)

1. **Phase 1 — Today (Dec 2026 – 2027):**
    - Library ships **zero-dependency, pure-ESM, 100% synchronous** against `globalThis.Temporal`.
    - README documents 1-line `temporal-polyfill/global` setup for Safari ≤ 27.2, Node 22/24 LTS, and Hermes.
    - CI runs native (Bun 1.4+, Node 26) + polyfilled (Node 22, Node 24) legs.
2. **Phase 2 — Safari 27.3 GA Saturation & Node 24 LTS EOL (~2028):**
    - Remove the legacy polyfill note from the README and drop the Node 22/24 polyfill CI legs.
    - **Zero breaking changes, zero deleted subpaths, zero code churn** in the library itself — it was native-first from commit one.
