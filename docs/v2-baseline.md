# v2 Phase 0 baseline

2026-12-12 · `stellar-time` 1.0.1 · fresh `dist/` · Linux x64, AMD Ryzen 7 9800X3D.

## Checks and regressions

`env bun run check` passed on `93cd72a`: 116 tests, 1,153 assertions, 81 snippets, 12 export tables and 12 standalone examples. The Node 26 global shim retained native Temporal; v2 explicitly preloads the implementation for parity. Bun reported 99.64% functions (business 97.44%, recurrence 97.22%, others 100%) and 98.74% lines (business 95.54%, cron 98.30%, format 98.90%, validation 99.15%, interval 95.73%, parse 99.68%, recurrence 96.85%, relative 98.88%, timezone 98.04%, others 100%). Branch and statement coverage not measured here.

The holiday hang timed out at 2 seconds. Six business boundary tests failed. `node scripts/verify-business.mjs` found 444 mismatches across 1,152 elapsed and 1,105 addition cases on the original build. Closed maximum-date membership threw; `2026111` parsed as November 1 with `YYYYMD`.

## Site

Production build: 178 pages, duplicate 404 warning, 177 sitemap routes, 35,451 link occurrences with no broken internal targets. 104 functions (79 with examples), 25 interfaces and 27 aliases. Only 20 unique descriptions. Lighthouse 13.5.0 mobile, single local runs (performance/accessibility/best practices/SEO, LCP): home 85/97/100/100, 3.9s; getting started 80/97/100/100, 4.4s; format API 82/96/100/100, 4.2s. All had contrast failures and zero CLS/TBT.

## npm

The only tag, `latest`, matches local version `1.0.1`. npm reports SLSA v1 provenance
and `gitHead` `93cd72ad22a96c6619677b25afdc241e71cf02d6`. The tarball (101,701 bytes;
558,056 unpacked) passed the registry SHA-512 check. All 63 files matched local bytes.

```sh
npm view stellar-time@latest version dist-tags dist.integrity dist.unpackedSize dist.fileCount dist.attestations gitHead --json --registry=https://registry.npmjs.org
python3 - <<'PY'
import base64, hashlib, io, json, pathlib, tarfile, urllib.request
url = 'https://registry.npmjs.org/stellar-time/'
meta = json.load(urllib.request.urlopen(url+'1.0.1'))
data = urllib.request.urlopen(url+'-/stellar-time-1.0.1.tgz').read()
assert 'sha512-'+base64.b64encode(hashlib.sha512(data).digest()).decode() == meta['dist']['integrity']
with tarfile.open(fileobj=io.BytesIO(data)) as tar:
    files = [m for m in tar if m.isfile()]
    print(len(data), len(files), [m.name for m in files if tar.extractfile(m).read() != pathlib.Path(m.name.removeprefix('package/')).read_bytes()])
PY
```

## Browser consumer bundles

Bun 1.4.5, one independent minified browser build per package export. Logging the
namespace retains every runtime export. Sizes include the consumer statement;
gzip uses Bun's `node:zlib` defaults. Run from the repository root.

| Export         | Minified bytes | Gzip bytes |
| -------------- | -------------: | ---------: |
| `.`            |         74,848 |     20,301 |
| `./probe`      |            704 |        464 |
| `./compare`    |          5,389 |      1,449 |
| `./calendar`   |          6,161 |      1,884 |
| `./timezone`   |          4,344 |      1,634 |
| `./format`     |          4,855 |      1,874 |
| `./parse`      |          5,626 |      2,174 |
| `./relative`   |          5,370 |      2,132 |
| `./interop`    |          2,004 |        860 |
| `./interval`   |         14,120 |      3,598 |
| `./business`   |         12,506 |      3,842 |
| `./recurrence` |         15,503 |      4,692 |
| `./cron`       |          7,871 |      3,114 |

```sh
env bun -e '
import pkg from "./package.json";
import { gzipSync } from "node:zlib";
for (const key of Object.keys(pkg.exports)) {
  const id = pkg.name + key.slice(1);
  const entry = `${process.cwd()}/consumer.js`;
  const { outputs: [js] } = await Bun.build({
    entrypoints: [entry], target: "browser", minify: true,
    files: { [entry]: `import * as api from "${id}"; console.log(api);` }
  });
  console.log(id, js.size, gzipSync(await js.text()).length);
}'
```

## Native Temporal benchmarks

Both runtimes completed all 36 cases, one full run each. Selected p50 / p95
latencies in µs per operation (percentiles of batch averages). Compare reruns
on the same host; Node showed substantial variation, especially for sorting.

```sh
node scripts/bench.mjs
env bun scripts/bench.mjs
```

| Case                                     |    Node 26.15.0 |       Bun 1.4.5 |
| ---------------------------------------- | --------------: | --------------: |
| sortAsc, 1,000 Instants                  |   1,960 / 9,790 | 188.65 / 196.57 |
| monthGrid, fixed weeks                   |   22.39 / 55.30 |     5.76 / 5.91 |
| isDST, New York                          |     8.10 / 8.94 |     3.94 / 3.97 |
| format, localized                        |     5.92 / 6.03 |     3.83 / 4.19 |
| parsePlainDate, cached                   |   0.752 / 0.872 |   0.225 / 0.232 |
| formatDuration, short                    |   33.04 / 33.61 |     1.58 / 1.64 |
| Date round trip                          |   0.255 / 0.258 |   0.022 / 0.023 |
| gaps, 1,000 bounded slots                |  8,900 / 10,090 | 959.44 / 982.97 |
| addBusinessDays, +10,000                 |    4.30 / 11.31 |     1.25 / 1.28 |
| businessHoursBetween, 30 days across DST |  78.39 / 197.01 |   35.53 / 36.94 |
| occurrences, 100 monthly third Tuesdays  | 372.60 / 779.15 | 124.39 / 129.04 |
| nextOccurrence, 50 years                 |   12.17 / 31.86 |     5.40 / 5.50 |

## v2 emitted-size rebudget

Six subpaths exceeded v1 gzip budgets after the v2 fixes. Minified gzip (comments stripped) isolates code growth from TSDoc: calendar 1,766→2,143 B, parse 2,052→2,654 B (strict interchange parsers, precision tokens), relative 2,011→2,315 B (calendar-aware formatting), business 3,730→4,656 B (working-time navigation and segments), recurrence 4,571→5,015 B, cron 2,999→3,292 B; interval shrank 3,487→3,014 B. No avoidable duplication found (only a few shared nanosecond constants). Budgets reset to measured emitted size + ~10%, rounded up to 128 B.

Phase 8 ISO week dates then pushed format past 3,072 B (emitted 3,201 B). Minified gzip (Bun, per-module) grew 1,472→1,621 B for `formatIsoWeekDate`; the budget reset to 3,584 B by the same rule. Same phase, same measure: calendar 1,928→2,154 B (`localeWeekSettings`), parse 2,483→2,640 B (`parseIsoWeekDate`), interval 2,906→2,921 B (`eachInterval`); all stay within budget.

## Phase 7 benchmark rerun

Same host, Node 26.15.0 and Bun 1.4.5, native Temporal. The current `scripts/bench.mjs` ran against v1.0.1 (`93cd72a`, built in a detached worktree) and the integrated v2 `dist/`. Every case's correctness check passed on both builds. Values are p50 µs per operation, the lower of two full runs per build and runtime.

```sh
git worktree add --detach ../st-v1 93cd72a && ln -s "$PWD/node_modules" ../st-v1/
(cd ../st-v1 && npm run build) && mkdir -p ../st-v1/scripts
cp scripts/bench.mjs scripts/force-polyfill.mjs ../st-v1/scripts/
for rt in node "env bun"; do $rt ../st-v1/scripts/bench.mjs --json; $rt scripts/bench.mjs --json; done
```

| Case                                     | Node v1 | Node v2 | Bun v1 | Bun v2 |
| ---------------------------------------- | ------: | ------: | -----: | -----: |
| nextCronRun, dense, transition day       |  19,432 |    4.45 | 11,837 |   3.29 |
| nextCronRun, dense, ordinary day         |    5.15 |    4.62 |   3.15 |   3.25 |
| previousOccurrence, sparse, dtstart 1900 |  51,140 |     127 |  7,071 |  35.26 |
| previousOccurrence, sparse, dtstart 2025 |     566 |     125 |  86.22 |  34.00 |
| merge, 1,000 unsorted slots              |   5,443 |     280 |    961 |    179 |
| gaps, 1,000 slots with bounds            |   6,023 |     534 |  1,015 |    220 |
| businessHoursBetween, 30 days across DST |   78.19 |   42.86 |  36.54 |  38.53 |
| occurrences, 100 monthly third Tuesdays  |     372 |     248 |    131 |  78.47 |
| nextOccurrence, 50 years                 |   12.52 |    9.76 |   5.57 |   3.95 |
| splitBy, 23 h DST day into 1 h parts     |   11.34 |   12.20 |   1.86 |   2.80 |
| startOfWeek, ZonedDateTime               |    1.29 |    2.83 |  0.729 |   1.53 |
| isDST, UTC                               |   0.220 |   0.064 |  0.122 |  0.019 |
| isDST, New York                          |    5.27 |    5.68 |   4.13 |   4.32 |
| formatRelative, auto unit                |   0.649 |   0.626 |  0.489 |  0.593 |

The two pathological lookups the plan named are fixed: the dense cron transition-day case and the 1900 sparse previous recurrence now cost about the same as their ordinary counterparts. All other cases are within run-to-run noise (about ±10%) or faster.

Explained regressions:

- `splitBy`/`eachInterval` first measured 55.5 µs on Node and 10.3 µs on Bun, because each part rebuilt three `ZonedDateTime`s from bigint coordinates. Partitions now reuse the start value and the cut produced by the step addition, and `test/perf.test.ts` guards the reuse and lazy early stop. What remains is the shared span/materialize path that makes the v2 anchoring and bounds rules work.
- Zoned `startOfWeek` (and the other zoned boundaries) inspects the offset segments around the wall boundary, so dates skipped or revisited by a transition resolve correctly (Goose Bay). That adds about 1.5 µs on Node; left as is.
- `isDST` checks the transition instant inclusively, which costs one extra `ZonedDateTime` construction. UTC and fixed-offset zones now return early, faster than v1; IANA zones cost about the same as before.
- `formatRelative` on Bun (+0.1 µs) comes from the calendar-aware unit selection. Node is unchanged.

## Phase 9 coverage

`env bun scripts/coverage.mjs` instruments `src` with Istanbul in a temporary directory. It merges the Bun suite with the Node and Bun subprocesses the tests launch (5 processes) and now also reports functions and lines. The full suite has 266 tests.

| Module                         |         Statements |           Branches |        Functions |              Lines |
| ------------------------------ | -----------------: | -----------------: | ---------------: | -----------------: |
| src/business.ts                |   381/389 (97.94%) |   267/278 (96.04%) |     46/46 (100%) |    369/375 (98.4%) |
| src/calendar.ts                |   191/193 (98.96%) |   127/130 (97.69%) |     35/35 (100%) |   182/184 (98.91%) |
| src/compare.ts                 |     144/144 (100%) |     126/126 (100%) |     19/19 (100%) |     143/143 (100%) |
| src/cron.ts                    |     244/244 (100%) |     210/210 (100%) |     23/23 (100%) |     235/235 (100%) |
| src/format.ts                  |   114/115 (99.13%) |   100/104 (96.15%) |     15/15 (100%) |   112/113 (99.11%) |
| src/index.ts (re-exports only) |                  — |                  — |                — |                  — |
| src/internal/cache.ts          |       13/13 (100%) |       6/7 (85.71%) |       1/1 (100%) |       13/13 (100%) |
| src/internal/validation.ts     |       49/49 (100%) |      66/67 (98.5%) |     23/23 (100%) |       49/49 (100%) |
| src/interop.ts                 |       40/40 (100%) |     29/30 (96.66%) |       7/7 (100%) |       40/40 (100%) |
| src/interval.ts                |   289/293 (98.63%) |   218/222 (98.19%) |   54/55 (98.18%) |   256/259 (98.84%) |
| src/parse.ts                   |   177/178 (99.43%) |   149/152 (98.02%) |     18/18 (100%) |   174/175 (99.42%) |
| src/probe.ts                   |         3/3 (100%) |         2/2 (100%) |       2/2 (100%) |         3/3 (100%) |
| src/recurrence.ts              |   423/425 (99.52%) |   417/420 (99.28%) |     41/41 (100%) |     397/397 (100%) |
| src/relative.ts                |     150/150 (100%) |   122/123 (99.18%) |     18/18 (100%) |     149/149 (100%) |
| src/timezone.ts                |       86/86 (100%) |     64/65 (98.46%) |     12/12 (100%) |       84/84 (100%) |
| Total                          | 2304/2322 (99.22%) | 1903/1936 (98.29%) | 314/315 (99.68%) | 2206/2219 (99.41%) |

Timezone branches went from 51/65 (78.46%) to 64/65 (98.46%). The new tests cover São Paulo after it abolished DST (no next transition) and Buenos Aires before it resumed DST in 2007 (no recent previous transition), the maximum instant, and the defaults for an omitted `at`/`options`. A differential test checks `eachDay` against 15-minute sampling for Berlin, Kiritimati and Sitka's 1867 rollback of a whole day. Native Temporal and the full polyfill agree on every new case.

Unreachable defensive branches, left in place:

- `timezone.ts` `formatTimeZoneName`: `?? zdt.offset` only runs if `Intl.DateTimeFormat` with `timeZoneName` leaves out that part.
- `internal/cache.ts`: the `oldestKey !== undefined` false arm. All 10 callers use the default `maxSize` of 64, so a full cache is never empty.
- `interval.ts` `zonedDays` final flush comparator: two dates can stay pending only after one transition jumps back more than 24 hours. No tzdb zone does (Sitka 1867 is exactly 24 h).
- `interval.ts` `scale` overflow: a step multiple that exceeds safe integers has already passed Temporal's range, which ends iteration first.
- `interval.ts` `nextCut`: rethrowing a non-`RangeError` from Temporal addition.

### Remaining branches, classified

`env bun scripts/coverage.mjs --uncovered` lists every unexecuted statement, function and branch arm. Most remaining arms in business, calendar, parse and the locale data check were reachable from public input and only lacked tests (`test/edge-inputs.test.ts` and the `localeWeekSettings` runtime-data test). Examples: holiday `name` and working-hour type errors, leap-day holidays at both year limits, `Duration` instances, navigation at both instant limits, results beyond the instant range, trailing pattern literals, `HH` with `AM`, omitted minutes. Two dead branches were removed: an empty-holiday early return that every caller already performs, and an unused default parameter name in `assertValidTimeZone`. Totals: statements 2312/2320 (99.65%), branches 1915/1933 (99.06%), functions 314/315, lines 2212/2217 (99.77%); 273 tests.

Unreachable defensive arms, left in place:

- `business.ts` `observance ?? "none"`: rules are normalized with a default observance at creation; the internal type keeps the field optional.
- `calendar.ts` zoned boundary "No representable instant": the input instant itself belongs to the civil period.
- `format.ts` / `relative.ts`: `Intl` part fallbacks (`?? zdt.offset`, `?? ":"`), as in `timezone.ts`; the token switch `default`, since the tokenizer only emits known tokens; and `yearOfWeek ?? -1` / `weekOfYear ?? 0`, since non-ISO calendars are rejected first.
- `interop.ts` rounding digit `?? "0"`: the index is always within the digit string.
- `recurrence.ts` projection: rethrowing a non-`RangeError`, and a `RangeError` without `"reject"`, which only the range limits produce. The maximum is handled just before; candidates never precede `dtstart`. `tokens[0] ?? ""` after `split`, which always yields one element.

The `splitBy`/`eachInterval` "step must advance" error was **reachable**: a zoned `{ days: 1 }` split across Pacific/Apia's skipped 2011-12-30 threw, because cut 1 resolves forward to the same instant as cut 2. Coincident calendar cuts are now dropped (Dec 29 → Dec 31, then daily). The error remains only for a cut that moves backwards, which needs a civil date to recur more than a day later; no tzdb zone does that (see `zonedDays` above).

## Phase 10 consumer bundles

Historical: measured for 2.0.0. Current figures are under [2.1.0](#210).

`bun scripts/verify-bundles.mjs` (also in `bun run check` and CI) packs a fresh tarball and installs it into a temporary consumer outside the checkout. It then bundles each case with Bun 1.4.5 (`target: "browser"`, minified). The script also checks that:

- Every source in the bundle's source map is package `dist/` code reachable from the imported subpaths, so no unused module or polyfill is included.
- Whole-module bundles keep every module they import.
- A single function imported from the root produces the same sources as the same import from its subpath, within 32 B gzip.

I confirmed both failure modes by introducing them on purpose: an unexpected module (reported as unused) and `temporal-polyfill/global` (reported as a foreign source). Budgets are measured gzip + ~10%, rounded up to 128 B. Namespace cases use the same consumer statement as the v1 table above.

| Case                                   | Minified |   Gzip | v1 gzip | Budget |
| -------------------------------------- | -------: | -----: | ------: | -----: |
| root `format` (same as `./format`)     |    4,797 |  1,842 |       — |  2,048 |
| root `compareTemporal`                 |    1,744 |    454 |       — |    512 |
| root `isLeapYear`                      |      805 |    409 |       — |    512 |
| app: parse, business, format, interval |   17,058 |  5,677 |       — |  6,272 |
| `./probe`                              |      750 |    502 |     464 |    640 |
| `./compare`                            |    5,435 |  1,492 |   1,449 |  1,664 |
| `./calendar`                           |    7,199 |  2,531 |   1,884 |  2,816 |
| `./timezone`                           |    4,520 |  1,724 |   1,634 |  1,920 |
| `./format`                             |    5,427 |  2,125 |   1,874 |  2,432 |
| `./parse`                              |    7,615 |  2,988 |   2,174 |  3,328 |
| `./relative`                           |    6,373 |  2,474 |   2,132 |  2,816 |
| `./interop`                            |    2,079 |    923 |     860 |  1,024 |
| `./interval`                           |    9,324 |  3,350 |   3,598 |  3,712 |
| `./business`                           |   15,202 |  4,817 |   3,842 |  5,376 |
| `./recurrence`                         |   14,941 |  5,179 |   4,692 |  5,760 |
| `./cron`                               |    7,872 |  3,451 |   3,114 |  3,840 |
| root namespace                         |   74,951 | 22,823 |  20,301 | 25,216 |

The root namespace grew 12% in gzip (minified +0.1%) with all v2 fixes and phase 8 APIs. Interval shrank. The largest growth (business +975 B, parse +814 B, calendar +647 B) matches the code growth explained in the emitted-size rebudget. `verify-package.mjs` passed (78 files; Node 22/24/26, Bun, TypeScript 6/7 with NodeNext and Bundler); `env bun audit` found no vulnerabilities; `npx --yes publint` reported "All good!".

## Phase 12 documentation site

Clean `env bun run docs:build` (193 pages), served by `astro preview` on the same host. `docs:build` now also fails on broken internal links or fragments (44,177 checked), missing or duplicate titles and descriptions, non-self canonical URLs, and pages missing from the sitemap. `astro check` reports 0 errors and is a CI job.

Lighthouse 13.8.0 CLI, default mobile emulation and throttling, Chromium 1255 headless, one run per page (performance/accessibility/best practices/SEO):

| Page                       |          Scores | LCP   | CLS | TBT  |
| -------------------------- | --------------: | ----- | --- | ---- |
| `/`                        | 100/100/100/100 | 1.1 s | 0   | 0 ms |
| `/guides/getting-started/` |  96/100/100/100 | 2.7 s | 0   | 0 ms |
| `/guides/migrating-to-v2/` |  96/100/100/100 | 2.7 s | 0   | 0 ms |
| `/guides/benchmarks/`      |  96/100/100/100 | 2.7 s | 0   | 0 ms |
| `/examples/business/`      |  96/100/100/100 | 2.7 s | 0   | 0 ms |
| `/api/functions/splitby/`  |  97/100/100/100 | 2.6 s | 0   | 0 ms |

The phase 0 contrast failures are gone. On content pages the LCP element is body text; its simulated time comes from three render-blocking stylesheets (Starlight base plus theme, 20.7 kB gzip for the largest), estimated at 400 ms. That is a local, uncached measurement; it stays above the 2.5 s "good" threshold under simulated slow 4G and is left as a known limitation rather than splitting Starlight's CSS.

A Playwright sweep (playwright-core 1.66 in a scratch directory, not a project dependency) loaded home, getting started, migration, business example, benchmarks and an API page at 360, 390, 768, 1,000, 1,440 and 1,920 px in dark and light schemes with reduced motion. It found one page-level horizontal overflow (the migration guide's API table at 1,000 px, replaced with a list) and, after the fix, no overflow, exactly one `h1` per page, a visible focus indicator on the first four tab stops at 390 and 1,440 px, and no console errors.

## Phase 14 audit and final verification

Two read-only reviews, every finding reproduced before fixing. Interval, calendar and timezone: no behavior bugs in about 257k randomized and reference comparisons; two stale doc statements fixed. Business, recurrence, cron, parse, format, relative, interop, compare and internals: cron matched a brute-force reference on 432 zone/expression/policy combinations, recurrence matched forward expansion on 3,975 randomized queries and RFC 5545 examples, and working time matched minute sampling on 48 transition cases. Three verified contract issues, all fixed with tests: a `null` duration silently switched `addBusinessHours`/`subtractBusinessHours` into navigation; wrong-typed recurrence selectors and holiday `nth` threw `RangeError` instead of `TypeError`; and a caller's Temporal subclass could leak into results (first occurrence, `addBusinessDays(d, 0)`, first `eachBusinessDay`). Duplicate nth-weekday resolution and bracket validation moved to `src/internal/` (the package now has 88 files).

Verified locally at the final commit:

- `env bun run check`: format, lint, typecheck, build, 277 tests, native and forced-polyfill smoke, emitted and consumer bundle budgets, 145 documentation snippets with 120 asserted results, complete README export tables, Markdown links.
- `node scripts/verify-package.mjs`: 88 packed files; Node 22/24/26, Bun, TypeScript 6/7 with NodeNext and Bundler.
- `env bun scripts/coverage.mjs --min=99`: statements 99.65%, branches 99.05%, functions 99.68%, lines 99.77%.
- `env bun run verify:business` (native and polyfill); `node scripts/bench.mjs`: all 40 cases pass their correctness checks.
- `env bun audit` (root): no vulnerabilities. `npx --yes publint`: all good. docs-site: 5 moderate advisories in build-time tooling (see `docs/todo.md`).
- docs-site `astro check` (0 errors), `env bun run docs:build` (193 pages; links, fragments, titles, descriptions, canonical URLs, sitemap), Lighthouse and the viewport sweep in phase 12.

CI-only until pushed: the `ci.yml` jobs mirror the local commands above. `extended.yml` (weekly bench and Lighthouse) and `post-release.yml` have not run on GitHub yet; `verify-package.mjs --published` was exercised locally against 1.0.1 for registry integrity, signatures and provenance. Post-release only: the published 2.0.0 tarball, its provenance, and the deployed site routes.

## 2.1.0

Same host, Node 26, 2.0.2 build against 2.1.0 build, mean per call. `addBusinessDays` is a single run.

| Case                                            | 2.0.2    | 2.1.0    |
| ----------------------------------------------- | -------- | -------- |
| `countBusinessDays`, 10 years, 10 holiday rules | 6.2 ms   | 0.14 ms  |
| `addBusinessDays`, 2,000,000 days, holidays     | 3.2 s    | 0.29 s   |
| `nextOccurrence`, daily, 1,000 exdates          | 0.078 ms | 0.011 ms |
| `cronRunsBetween`, 1,440 runs, New York         | 6.4 ms   | 2.9 ms   |
| `businessHoursBetween`, 1 year, New York        | 0.73 ms  | 0.45 ms  |

Consumer bundles that needed new budgets (Bun 1.4.5, minified gzip, bytes):

| Case                                   | 2.0.2 budget | 2.1.0 | 2.1.0 budget |
| -------------------------------------- | -----------: | ----: | -----------: |
| app: parse, business, format, interval |        6,272 | 6,978 |        7,552 |
| `./compare`                            |        1,664 | 1,827 |        2,048 |
| `./calendar`                           |        2,816 | 2,886 |        3,200 |
| `./parse`                              |        3,328 | 3,867 |        4,096 |

Current figures on the same setup (minified gzip): root `format` 2,034 B, root `compareTemporal` 503 B, root `isLeapYear` 391 B, subpaths 502 to 5,693 B, root namespace 24,509 B.

## 2.2.0

Consumer bundles (Bun 1.4.5, browser, minified, gzip). Budgets are the measured size plus about 10%, rounded up to 128 B.

| Bundle                                 | 2.1.0 budget | 2.2.0 measured | New budget | Why                                       |
| -------------------------------------- | -----------: | -------------: | ---------: | ----------------------------------------- |
| root: `format`                         |        2,048 |          2,420 |      2,688 | strict token check and suggestions        |
| app: parse, business, format, interval |        7,552 |          8,674 |      9,600 | the above and weekly schedules            |
| `format`                               |        2,432 |          2,698 |      3,072 | strict token check                        |
| `parse`                                |        4,096 |          4,722 |      5,248 | `parseDuration`                           |
| `relative`                             |        2,816 |          2,977 |      3,328 | duration balancing                        |
| `business`                             |        5,376 |          6,392 |      7,040 | schedule validation and overnight windows |
| `cron`                                 |        3,840 |          3,963 |      4,480 | `L`, `#`, `?`                             |
| `availability`                         |            — |          2,695 |      3,072 | new subpath                               |
| `cron-description`                     |            — |          1,630 |      1,920 | new subpath                               |
| root: namespace                        |       25,216 |         29,838 |     32,896 | all of the above                          |

The `temporal-polyfill` cost is separate and not part of any figure here.

## 2.3.0

Consumer bundles from `bun run check:bundles` (Bun 1.4.5, browser, minified, gzip):

| Bundle                  | 2.2.0 | 2.3.0 |
| ----------------------- | ----: | ----: |
| root: `format`          | 2,420 | 2,667 |
| root: `isLeapYear`      |       |   392 |
| named: recurrence rules |       | 6,638 |

## 3.0.0

Consumer bundles from `bun run check:bundles` (Bun 1.5.0, browser, minified, gzip). The 2.3.0 column is the released source rebuilt with the same Bun.

| Bundle                                 |  2.3.0 |  3.0.0 |
| -------------------------------------- | -----: | -----: |
| root: `format`                         |  2,669 |  2,757 |
| root: `isLeapYear`                     |    389 |    391 |
| module: `parse`                        |  4,765 |  5,135 |
| app: parse, business, format, interval |  9,085 |  9,479 |
| root: namespace                        | 36,403 | 36,848 |

`parse` grew for the cached month-name regex and `format` for the name cache. Every bundle is inside its budget.
