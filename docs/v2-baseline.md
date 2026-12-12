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
