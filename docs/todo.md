# Todo

Lightweight solo-dev task tracker for `stellar-time`.

## Priorities

- `P0` — Blocker / urgent
- `P1` — High (current milestone / next up)
- `P2` — Medium (soon, not blocking)
- `P3` — Low / backlog

## Active

- [ ] [P1] Release 3.0.0: owner reviews and merges the PR, CI publishes, then check npm, the docs site and the post-release run (added 2026-12-31)

<!-- Add active items sorted by priority (P0 -> P3):
- [ ] [P1] Short title — optional context (added YYYY-MM-DD)
-->

## Waiting / Blocked

- [ ] [P2] Recheck two moderate docs-only `minimatch` advisories when TypeDoc updates its `^10.2.5` range. Overriding to 11.0.13 breaks TypeDoc 0.28.20 (`mini.matchOne is not a function`). Remove the `css-what` override once SVGO and `css-select` accept ≥8.1.0 (added 2026-12-12)

<!-- Add items waiting on external dependencies or manual actions:
- [ ] [P1] Short title — what it is waiting on (added YYYY-MM-DD)
-->

## Completed

- [x] [P1] Audit fixes for 3.0.0: faster month names and long-input rejection, calendar days in `formatCalendarRelative`, two test gaps, doc claims and complexity notes (done 2026-12-31)
- [x] [P2] Validate the reviewed changelog entry before npm publication and use it for GitHub release notes (done 2026-12-25)
- [x] [P2] Release automation: compare links on GitHub releases, site changelog page built from `CHANGELOG.md`, check for a missing changelog section, post-release wait for provenance (done 2026-12-25)
- [x] [P3] Checked that the images in the published npm README load (done 2026-12-25)
- [x] [P1] Released v2.3.0: merged PR #8, published to npm; post-release npm, docs and browser checks passed on rerun after the npm attestation was briefly 404 (done 2026-12-25)
- [x] [P1] Implement 2.3.0: `formatRange`, `listTimeZones`, `holidays`, cron `repeatedTimes`, `nthWeekdays`, recurrence sets, `eachOccurrenceInterval`, `describeRecurrence`, `calendars`, Greek months, `gd` crash fix, docs and `rrule` comparison (done 2026-12-25)
- [x] [P1] Released v2.2.0: merged PR #7, published to npm; post-release npm, docs and browser checks passed (done 2026-12-25)
- [x] [P1] Implement 2.2.0: weekly and overnight hours, `availability`, `parseDuration`, duration balancing, strict tokens, cron `L`/`#`/`?`, `describeCron`, comparisons, benchmarks page (done 2026-12-25)
- [x] [P1] Released v2.1.0: merged PR #6, published to npm; post-release npm, docs and browser checks passed (done 2026-12-24)
- [x] [P1] Implement 2.1.0 on `release/2.1.0`: fixes, performance, cleanup, general-purpose features, migration guides (done 2026-12-24)
- [x] [P1] Released v2.0.2; verified npm README, tarball and live API docs. [Post-release checks](https://github.com/masomh-personal/stellar-time/actions/runs/49327985856) passed on retry after a transient tarball 404 (done 2026-12-14)

- [x] [P2] Group typed exceptions on 114 API pages, including `eachHour` overloads; verified 210 distinct per-page entries and no duplicate Throws headings (done 2026-12-14)
- [x] [P2] Add `env bun run check:ci` using official Bun 1.4.5 (ICU 78.3) without replacing Linuxbrew (done 2026-12-14)
- [x] [P2] Recheck docs advisories and pin `css-what` 8.1.0; five moderate findings reduced to two, docs build and typecheck pass (done 2026-12-14)
- [x] [P3] Confirm `dist/calendar.js` at 5,457/5,504 B gzip; retain budget with 47 B headroom (done 2026-12-14)
- [x] [P3] Confirm browser, bench and Lighthouse on `main` via [extended verification](https://github.com/masomh-personal/stellar-time/actions/runs/49319945416) (done 2026-12-14)

- [x] [P1] Positioning overhaul & real-browser/SSR verification harness: concrete native-vs-Stellar holiday+DST SLA comparison in README, "Use Temporal Directly When...", caller-owned policy boundaries, `choosing-a-module.mdx` fix, isolated `browser-verify/` Playwright harness (Chromium/Firefox/WebKit + Node SSR parity + code-split bundle measurements), `docs/browser-verification.md`, and `extended.yml` + `post-release.yml` browser jobs (done 2026-12-12)
- [x] [P1] v2.0.0 release: merged `feat/v2.0.0`, tagged `v2.0.0`, published to npm, and deployed docs (done 2026-12-12)

- [x] [P1] v2 release prep (plan §20): version 2.0.0, CHANGELOG `[2.0.0] - 2026-12-12`, roadmap v2 shipped, spec wording, full local verification (done 2026-12-12)

- [x] [P1] v2 phase 14: independent audit (3 verified contract issues fixed with tests, duplicate helpers moved to `src/internal/`) and full local verification recorded in [baseline](v2-baseline.md#phase-14-audit-and-final-verification) (done 2026-12-12)

- [x] [P1] v2 phase 13: CI coverage gate (`coverage.mjs --min=99`) and `verify:business`; weekly `extended.yml` (bench on Node/Bun, Lighthouse a11y/BP/SEO = 100 via `docs-site/scripts/lighthouse.mjs`); `post-release.yml` (registry integrity, signatures, SLSA provenance via `verify-package.mjs --published=<v>`, consumer matrix, deployed docs routes); actionlint clean. Post-release and extended workflows are untested until they first run on GitHub (done 2026-12-12)

- [x] [P1] v2 phase 12: migration guide on the site, v2 APIs in examples and module picker, stale cron/interop/contract/benchmark pages fixed, Safari 27.3 beta corrected, site metadata checks in `docs:build`, Lighthouse 96–100/100/100/100 and viewport sweep recorded in [baseline](v2-baseline.md#phase-12-documentation-site) (done 2026-12-12)

- [x] [P2] v2 phase 3 review of interval/calendar/timezone vs spec (subagent, findings re-verified): no behavior bugs (~257k randomized/reference cases); fixed 2 stale doc statements (skipped-date cut wording, spec §3.3 zoned `endOf*` formula) (done 2026-12-12)

- [x] [P1] `splitBy`/`eachInterval` drop calendar cuts on skipped civil dates instead of throwing "Expected step to advance" (Apia 2011-12-30 daily split: Dec 29→31, then daily); spec, TSDoc, guide, CHANGELOG, baseline updated (done 2026-12-12)

- [x] [P2] Classified every uncovered branch ([baseline](v2-baseline.md#remaining-branches-classified)); added edge-input tests, removed 2 dead branches, `coverage.mjs --uncovered`; branches 98.29%→99.06% (done 2026-12-12)

- [x] [P1] v2 phase 13 quick gates: Bun pinned to 1.4.5 via `.bun-version` in CI and publish; CI `verify` runs `bun run check` (adds forced-polyfill smoke on Node 26 that CI skipped); new `docs` job runs docs-site typecheck and `docs:build` + link check; fixed 5 `astro check` errors in `Head.astro` (done 2026-12-12)

- [x] [P1] v2 phase 11 done: README polyfill install, TS 6/7-only guidance (removed unverified TS 5 advice in the setup guide), root import example, bundle sizes, upgrade section; `docs:verify-examples` checks Markdown links/anchors/site pages and complete README export tables; `docs:build` runs `docs-site/scripts/verify-site.mjs` (43,531 internal links, 192 pages; the referenced script was missing) (done 2026-12-12)

- [x] [P1] v2 phase 11: TSDoc `@example` on the 9 business-day helpers and each `eachHour` overload (every exported signature now has one); docs verifier now asserts result comments on dotted calls such as `Array.from(...)` (144 snippets, 118 assertions) (done 2026-12-12)
- [x] [P1] v2 phase 11: [migration guide](https://stellar-time.hamadeh.dev/guides/migrating-to-v2/) (before/after examples checked against a v1.0.1 build, run by `docs:verify-examples`), `[Unreleased]` CHANGELOG entry and README link (done 2026-12-12)
- [x] [P1] v2 phase 10: `verify-bundles.mjs` (packed-tarball consumer bundles, 17 gzip budgets, tree-shaking parity, unused-module/polyfill detection) in `check` + CI; `verify-package` CI job; check-size budgets must match exports; smoke checks root has no extra exports; audit + publint clean (done 2026-12-12)
- [x] [P1] v2 phase 9: timezone branches 78.46%→98.46%; total statements 99.22%, branches 98.29%, functions 314/315 (unreachable comparator), lines 99.41%; per-module table and unreachable branches in [baseline](v2-baseline.md); coverage.mjs reports functions/lines (done 2026-12-12)
- [x] [P1] v2 phase 7: bench rerun v1.0.1 vs v2 on Node/Bun recorded in [baseline](v2-baseline.md); dense cron transition 19 ms→4.5 µs, sparse 1900 previous 51 ms→127 µs; fixed `splitBy` per-part ZonedDateTime rebuilds (55→12 µs Node), `isDST` UTC/fixed-offset fast path; added eachInterval laziness/reuse invariant (done 2026-12-12)
- [x] [P1] Anchor `splitBy`/`eachInterval` calendar-unit cuts at `start + n × step` (no month-end or DST wall-time drift); TSDoc, spec, docs-site example and polyfill smoke updated (done 2026-12-12)
- [x] [P1] v2 phase 8: `eachInterval` (shared with `splitBy`), `formatIsoWeekDate`/`parseIsoWeekDate` (week 53 checked against an independent rule for 0000–9999) and `localeWeekSettings`; format budget 3,072→3,584 B; check + docs:build green, 256 tests (done 2026-12-12)
- [x] [P1] Ship `src` so published source/declaration maps resolve; `verify-package.mjs` passes (78 files, Node 22/24/26, Bun, TS 6/7) (done 2026-12-12)
- [x] [P1] Rebudget 6 emitted-size subpaths after measuring code-only growth ([baseline](v2-baseline.md)); `env bun run check` green (done 2026-12-12)
- [x] [P1] Integrate interrupted agent work: root barrel/README exports, docs verifier (120 snippets, 85 assertions, native + polyfill), coverage tool (statements 98.76%, branches 97.3%) (done 2026-12-12)
- [x] [P1] v2 phases 3–5 core fixes and phase 8 D/F/H/B/C APIs: 248 tests, 52,199 assertions pass (done 2026-12-12)

- [x] [P0] v2 phase 2: fix ST-001–004 and verify 2,257 working-time comparisons on each engine (done 2026-12-12)
- [x] [P1] v2 phase 0: refresh [baseline](v2-baseline.md) and specify v2 contracts (done 2026-12-12)

<!-- Move finished items here with `(done YYYY-MM-DD)`. Prune items older than 30 days. -->

- [x] [P1] Complete the v1.0.1 audit and save the [v2.0.0 implementation plan](v2-implementation-plan.md) (done 2026-12-12)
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
