# Todo

Lightweight solo-dev task tracker for `stellar-time`.

## Priorities

- `P0` — Blocker / urgent
- `P1` — High (current milestone / next up)
- `P2` — Medium (soon, not blocking)
- `P3` — Low / backlog

## Active

<!-- Add active items sorted by priority (P0 -> P3):
- [ ] [P1] Short title — optional context (added YYYY-MM-DD)
-->

## Waiting / Blocked

<!-- Add items waiting on external dependencies or manual actions:
- [ ] [P1] Short title — what it is waiting on (added YYYY-MM-DD)
-->

## Completed

<!-- Move finished items here with `(done YYYY-MM-DD)`. Prune items older than 30 days. -->

- [x] [P2] Configure and validate npm Trusted Publishing (OIDC) via GitHub Actions (`v1.0.1` with provenance) (done 2026-12-09)
- [x] [P1] Flip `masomh-personal/stellar-time` to public, merge release PR #1, publish `stellar-time@1.0.0` to npmjs, and create GitHub Release `v1.0.0` (done 2026-12-09)

- [x] [P1] Add pre-1.0 enterprise & ergonomics APIs (`intervalDuration`, `subtractAll`, `intersectAll`, `classifyWallTime`, `holidaysInYear`, `eachHoliday`, `startOfDay`/`endOfDay`, fiscal calendar helpers, and `stellar-time/cron`) + sleek GitHub/npm `README.md` (done 2026-12-08)

- [x] [P2] Add fast CI algorithmic complexity-guard tests (`test/perf.test.ts`), zero-dependency on-demand microbenchmark suite (`scripts/bench.mjs` / `bun run bench`), and `docs-site` Benchmarks guide (`/guides/benchmarks/` with `BenchmarkTable.astro` matching `stellar-ds`) (done 2026-12-08)

- [x] [P1] Deep-dive pre-1.0 audit & hardening across all 11 modules — executed all 27 audit findings (recurrence selectors & RFC 5545 semantics, interval nanosecond lattice & O(n) gaps, business immutability & DST windows, timezone/relative/interop/parse/format/compare/calendar fixes, boundary consistency, `.d.ts` hygiene, and docs sync) (done 2026-12-08)

- [x] [P2] Align `docs-site/` fonts with `stellar-ds` (`Baloo 2` + `Space Grotesk` + `Hasklig`), adopt geometric hourglass logo, and add Compatibility & Polyfill Setup guide + home page runtime matrix (`62bd6ac`, `77f3bcd`) (done 2026-12-07)

- [x] [P3] Scaffold isolated `docs-site/` (Astro Starlight + TypeDoc with its own `docs-site/package.json` and `docs-site/bun.lock`, Observatory Chronometer theme, 5 guides, and 11 CI-verified runnable `examples/*.ts` + MDX pages) (done 2026-12-07)

- [x] [P2] Add `scripts/verify-docs-examples.mjs` (`docs:verify-examples`) and wire into `bun run check` and CI — verifies all 61 README/TSDoc examples and 11 README subpath export tables (done 2026-12-07)
- [x] [P1] Build `stellar-time/recurrence` — DST-safe recurring rule engine, `exdates`, `disambiguation`, lazy queries, RFC 5545 `parseRRule`/`toRRule`, tests, docs, smoke/size checks (`d7e746f`..`1771a02`) (done 2026-12-07)
- [x] [P1] Build `stellar-time/business` — `BusinessCalendar`, weekends/holidays/observance shifts, business-day ops, DST-safe SLA math, tests, docs, smoke/size checks (`a75a19f`..`3d28871`) (done 2026-12-07)
- [x] [P1] Build `stellar-time/interval` — `DateRange`, `InstantInterval`, `ZonedInterval`, set math, `splitBy`, lazy `eachDay`/`eachHour`, tests, docs, smoke/size checks (`5612217`..`f0c084c`) (done 2026-12-07)
- [x] [P1] Add `repository`/`bugs`/`homepage` metadata to `package.json` and verify `bun run check`, `bun audit`, and `publint` (`3f2b9fe`) (done 2026-12-07)
- [x] [P1] Fix Node 22 `formatDuration` fallback (`f76fa99`), bump GitHub Actions to `v7` (`932f20e`), and verify CI green on Node 22/24/26 (done 2026-12-07)
- [x] [P1] Scaffold `v0.1.0` repo, docs, all 8 Tier 1 modules, tests, smoke/size checks, and push to `masomh-personal/stellar-time` (`4aae9d5`..`aaa3e00`) (done 2026-12-07)
