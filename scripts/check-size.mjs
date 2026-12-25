import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

// Per-subpath gzipped byte budgets (unminified tsc ESM emit, TSDoc included).
// v2 raised calendar, parse, relative, business, recurrence and cron to the
// measured size + ~10%: growth is complete TSDoc plus correctness fixes and new
// APIs (minified code grew 293–926 B each); format followed for ISO week dates.
// 2.1.0 raised compare, calendar, parse and business the same way for the new
// helpers, month names and holiday arithmetic.
// 2.2.0 raised format, parse, relative, business and cron for strict tokens,
// parseDuration, duration balancing, weekly schedules and new cron syntax, and
// added availability and cron-description (measured + ~10%).
// 2.3.0 added holidays and recurrence-description, and raised timezone, format,
// recurrence and others for listTimeZones, formatRange and recurrence sets
// (measured + ~10%).
// See docs/v2-baseline.md.
const BUDGETS = [
    { file: "dist/probe.js", maxGzipBytes: 1024 },
    { file: "dist/interop.js", maxGzipBytes: 2048 },
    { file: "dist/compare.js", maxGzipBytes: 3712 },
    { file: "dist/calendar.js", maxGzipBytes: 6784 },
    { file: "dist/timezone.js", maxGzipBytes: 4288 },
    { file: "dist/format.js", maxGzipBytes: 6720 },
    { file: "dist/parse.js", maxGzipBytes: 8768 },
    { file: "dist/relative.js", maxGzipBytes: 5440 },
    { file: "dist/interval.js", maxGzipBytes: 8192 },
    { file: "dist/business.js", maxGzipBytes: 11904 },
    { file: "dist/holidays.js", maxGzipBytes: 2240 },
    { file: "dist/recurrence-description.js", maxGzipBytes: 2688 },
    { file: "dist/availability.js", maxGzipBytes: 4352 },
    { file: "dist/recurrence.js", maxGzipBytes: 16128 },
    { file: "dist/cron.js", maxGzipBytes: 7936 },
    { file: "dist/cron-description.js", maxGzipBytes: 2880 },
    { file: "dist/index.js", maxGzipBytes: 1152 },
];

// Every package export needs a budget, so new subpaths cannot skip the check.
const pkg = JSON.parse(readFileSync(resolve("package.json"), "utf8"));
assert.deepEqual(
    BUDGETS.map(({ file }) => file).sort(),
    Object.values(pkg.exports)
        .map((entry) => entry.import.slice(2))
        .sort(),
    "check-size.mjs budgets must match package.json exports."
);

let failed = false;

console.log(
    "Emitted subpath sizes (unminified tsc ESM; consumer bundles: verify-bundles.mjs):"
);
for (const { file, maxGzipBytes } of BUDGETS) {
    const content = readFileSync(resolve(file));
    const rawBytes = content.byteLength;
    const gzipBytes = gzipSync(content, { level: 9 }).byteLength;
    const ok = gzipBytes <= maxGzipBytes;
    const status = ok ? "OK" : "OVER";

    console.log(
        `  [${status}] ${file.padEnd(20)} raw: ${String(rawBytes).padStart(5)} B | gzip: ${String(gzipBytes).padStart(4)} B / ${maxGzipBytes} B`
    );

    if (!ok) {
        failed = true;
    }
}

if (failed) {
    console.error("One or more subpaths exceeded their gzipped size budget.");
    process.exit(1);
}
