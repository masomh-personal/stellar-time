# Browser & SSR Verification Baseline

This document records the verified browser and Node SSR baseline produced by the isolated [`browser-verify/`](../browser-verify/verify.mjs) harness against a freshly packed `stellar-time` tarball.

## Environment & Versions

| Component           | Version / Build            |
| ------------------- | -------------------------- |
| `stellar-time`      | `2.0.0` (packed tarball)   |
| `temporal-polyfill` | `1.0.9`                    |
| `playwright`        | `1.66.0`                   |
| Node.js (SSR)       | `v26.15.0`                 |
| Bun (bundler)       | `1.4.5`                    |
| OS / Platform       | Ubuntu 24.04 (`linux-x64`) |
| Verified at         | `2026-12-13T05:19:55Z`     |

## Production Conditional-Fallback Bundle Sizes

Built with `Bun.build({ target: "browser", minify: true, splitting: true })` from `browser-verify/src/bootstrap.ts` against the packed tarball:

| Chunk Role                                                   | Minified   | Gzip       | Fetched on Native `Temporal`? |
| ------------------------------------------------------------ | ---------- | ---------- | ----------------------------- |
| Initial entry (`bootstrap.js` + probe)                       | `1,124 B`  | `732 B`    | Yes                           |
| Lazy app fixture (`timezone`, `business`, `format`, `probe`) | `15,992 B` | `5,802 B`  | Yes                           |
| Lazy polyfill (`temporal-polyfill/global`)                   | `58,457 B` | `20,379 B` | **No (0 requests)**           |

## Verification Matrix (4 Execution Paths)

Every engine runs the same consumer fixture covering:

- `classifyWallTime` (`stellar-time/timezone`): `America/New_York` spring-forward gap (`2026-03-08T02:30:00`), `Europe/Berlin` fall-back overlap (`2026-10-25T02:30:00`), `Australia/Lord_Howe` 30-minute gap & overlap, and `Pacific/Apia` skipped calendar date (`2011-12-30`).
- `createBusinessCalendar`, `addBusinessHours`, `businessHoursBetween` (`stellar-time/business`): 4-hour SLA across observed Friday holiday (`2026-03-06`) and US spring-forward (`2026-03-08`) in `America/New_York`.
- `format` (`stellar-time/format`) & SSR parity: fixed instant `2026-03-08T07:30:00Z` in `America/New_York` (`en-US`), asserted against Node SSR (`Sunday, March 8, 2026 03:30 EDT`, `2026-03-08T03:30:00-04:00[America/New_York]`).
- `hasTemporalSupport` / `assertTemporalSupport` (`stellar-time/probe`): native detection and missing-`Temporal` failure contract without mutating `globalThis`.

| Engine            | Version         | 1. Native `Temporal` (0 fallback fetches) | 2. Forced Polyfill | 3. Missing `Temporal` | 4. Node SSR ↔ Browser Parity |
| ----------------- | --------------- | ----------------------------------------- | ------------------ | --------------------- | ---------------------------- |
| Chromium          | `160.0.8195.19` | `pass` (0 fetches, `7.8 ms`)              | `pass` (`13.2 ms`) | `pass`                | `pass` (native & polyfill)   |
| Firefox           | `162.0`         | `pass` (0 fetches, `9.0 ms`)              | `pass` (`13.0 ms`) | `pass`                | `pass` (native & polyfill)   |
| Playwright WebKit | `27.2`          | `pass` (0 fetches, `8.0 ms`)              | `pass` (`13.0 ms`) | `pass`                | `pass` (native & polyfill)   |

> **Note on timings:** Cold init latencies (`initMs`) include dynamic chunk evaluation and fixture execution on a single headless page load and are informational, not strict CI gates.

## Playwright WebKit vs. Shipping Safari

**Playwright WebKit is not shipping Safari.** Playwright's Linux WebKit build (`27.2`) enables upcoming JavaScriptCore features (including native `Temporal`) ahead of Apple's stable Safari releases on macOS and iOS.

As a result:

- **Verified by this harness:** Chromium (`160.x`), Firefox (`162.x`), and Playwright WebKit (`27.2`) across native, forced-polyfill, missing-`Temporal`, and Node SSR parity paths.
- **Not yet verified by this harness:** Shipping **Safari on macOS** (`<= 27.2` with `temporal-polyfill/global`, and `27.3` native `Temporal`, released 2026-12-14) and **iOS Safari / WKWebView** (`<= 27.2` with `temporal-polyfill/global`, and `27.3` native). Until tested on real Apple OS builds, treat shipping Safari `<= 27.2` as requiring `temporal-polyfill/global` per [Compatibility & Polyfill Setup](https://stellar-time.hamadeh.dev/guides/compatibility-and-setup/).

## Reproducing Locally

```bash
# Install isolated harness dependencies and Playwright browsers once
bun install --cwd browser-verify
node browser-verify/node_modules/.bin/playwright install chromium firefox webkit

# Verify packed local checkout (all 3 engines)
bun run verify:browser

# Verify a published npm release tarball and save JSON evidence
bun run verify:browser -- --published=2.0.0 --json=browser-report.json
```

On non-Ubuntu Linux hosts where Playwright WebKit's Ubuntu 24.04 shared libraries (`libicu74`, `libjpeg-turbo8`) are absent, run Chromium and Firefox directly with `--engines=chromium,firefox` or run all three engines inside an `ubuntu:24.04` container.
