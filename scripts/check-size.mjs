import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

// Per-subpath gzipped byte budgets (unminified tsc ESM emit).
const BUDGETS = [
    { file: "dist/probe.js", maxGzipBytes: 1024 },
    { file: "dist/interop.js", maxGzipBytes: 2048 },
    { file: "dist/compare.js", maxGzipBytes: 3072 },
    { file: "dist/calendar.js", maxGzipBytes: 4608 },
    { file: "dist/timezone.js", maxGzipBytes: 3584 },
    { file: "dist/format.js", maxGzipBytes: 3072 },
    { file: "dist/parse.js", maxGzipBytes: 3584 },
    { file: "dist/relative.js", maxGzipBytes: 3584 },
    { file: "dist/interval.js", maxGzipBytes: 8192 },
    { file: "dist/business.js", maxGzipBytes: 7168 },
    { file: "dist/recurrence.js", maxGzipBytes: 8192 },
    { file: "dist/cron.js", maxGzipBytes: 6144 },
    { file: "dist/index.js", maxGzipBytes: 1024 },
];

let failed = false;

console.log("Subpath bundle sizes (unminified ESM):");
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
