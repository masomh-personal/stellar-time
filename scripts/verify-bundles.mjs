// Run with Bun after building dist: bundles a freshly packed tarball the way an
// application would, outside the checkout, and enforces consumer-size budgets.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { gzipSync } from "node:zlib";
import { withConsumer } from "./verify-package.mjs";

// Measured gzip + ~10%, rounded up to 128 B (docs/v2-baseline.md).
const budgets = {
    "root: format": 2944,
    "named: recurrence rules": 7424,
    "root: compareTemporal": 512,
    "root: isLeapYear": 512,
    "app: parse, business, format, interval": 9600,
    "module: probe": 640,
    "module: compare": 2048,
    "module: calendar": 3200,
    "module: timezone": 2432,
    "module: format": 4352,
    "module: parse": 5248,
    "module: relative": 3328,
    "module: interop": 1024,
    "module: interval": 3712,
    "module: business": 7040,
    "module: holidays": 1344,
    "module: recurrence-description": 1920,
    "module: availability": 3072,
    "module: recurrence": 9984,
    "module: cron": 4480,
    "module: cron-description": 1920,
    "root: namespace": 39936,
};

const app = `
import { addBusinessDays, contains, createBusinessCalendar, dateRange, format, parsePlainDate } from "stellar-time";
const calendar = createBusinessCalendar({ weekendDays: [6, 7] });
const day = parsePlainDate("2026-06-19", "YYYY-MM-DD");
const due = addBusinessDays(day, 3, calendar);
console.log(format(due, "YYYY-MM-DD"), contains(dateRange(day, due), due));`;

function consume(specifier, names) {
    const list = names ? `{ ${names.join(", ")} }` : "* as api";
    return `import ${list} from "${specifier}"; console.log(${names ? names.join(", ") : "api"});`;
}

/** Package modules a bundle may contain: the closure of the imported subpaths. */
function closure(dir, entries) {
    const seen = new Set();
    const scanner = new Bun.Transpiler({ loader: "js" });
    const visit = (path) => {
        if (seen.has(path)) return;
        seen.add(path);
        const code = readFileSync(join(dir, path), "utf8");
        for (const { path: id } of scanner.scanImports(code))
            visit(posix.join(posix.dirname(path), id));
    };
    entries.forEach(visit);
    return seen;
}

async function bundle(cwd, dir, code) {
    const entry = join(cwd, "entry.js");
    const result = await Bun.build({
        entrypoints: [entry],
        target: "browser",
        minify: true,
        sourcemap: "external",
        files: { [entry]: code },
    });
    assert.ok(result.success, result.logs.join("\n"));
    const js = result.outputs.find((o) => o.kind === "entry-point");
    const map = result.outputs.find((o) => o.kind === "sourcemap");
    const text = await js.text();
    // Sources that contributed emitted code, relative to the package root.
    const sources = JSON.parse(await map.text())
        .sources.map((s) =>
            posix.normalize(posix.join(posix.dirname(entry), s))
        )
        .filter((s) => !s.endsWith("/entry.js"))
        .map((s) => {
            assert.ok(s.startsWith(`${dir}/dist/`), `Foreign source: ${s}`);
            return s.slice(dir.length + 1);
        });
    // Every contributing source is package code, so no polyfill was bundled;
    // the probe's setup message legitimately names `temporal-polyfill/global`.
    assert.doesNotMatch(text, /\bimport\s*\(|\bfrom\s*["']|\brequire\(/);
    return {
        minified: js.size,
        gzip: gzipSync(text).length,
        sources: new Set(sources),
    };
}

await withConsumer(async ({ cwd, dir, pkg }) => {
    const subpaths = Object.keys(pkg.exports).filter((k) => k !== ".");
    const fileOf = (key) => pkg.exports[key].import.slice(2);
    const subpathOf = (name) =>
        subpaths.find((key) => {
            const file = fileOf(key);
            return readFileSync(join(dir, file), "utf8").includes(
                `export function ${name}(`
            );
        });
    const cases = [];
    for (const name of ["format", "compareTemporal", "isLeapYear"]) {
        const key = subpathOf(name);
        assert.ok(key, name);
        cases.push({
            name: `root: ${name}`,
            code: consume("stellar-time", [name]),
            allowed: [fileOf(key)],
            equivalent: consume(`stellar-time/${key.slice(2)}`, [name]),
        });
    }
    cases.push({
        name: "app: parse, business, format, interval",
        code: app,
        allowed: ["./parse", "./business", "./format", "./interval"].map(
            fileOf
        ),
    });
    // What callers of the 2.2.0 functions pay, without the set APIs.
    cases.push({
        name: "named: recurrence rules",
        code: consume("stellar-time/recurrence", [
            "createRecurrenceRule",
            "occurrences",
            "occurrencesBetween",
            "nextOccurrence",
            "previousOccurrence",
            "parseRRule",
            "toRRule",
        ]),
        allowed: [fileOf("./recurrence")],
    });
    for (const key of subpaths)
        cases.push({
            name: `module: ${key.slice(2)}`,
            code: consume(`stellar-time/${key.slice(2)}`),
            allowed: [fileOf(key)],
            whole: true,
        });
    cases.push({
        name: "root: namespace",
        code: consume("stellar-time"),
        allowed: subpaths.map(fileOf),
        whole: true,
    });
    assert.deepEqual(
        cases.map((c) => c.name).sort(),
        Object.keys(budgets).sort()
    );

    const rows = [];
    let failed = false;
    for (const c of cases) {
        const result = await bundle(cwd, dir, c.code);
        const allowed = closure(dir, c.allowed);
        for (const source of result.sources)
            assert.ok(allowed.has(source), `${c.name}: unused ${source}`);
        // Whole-module bundles must retain every module they import.
        if (c.whole)
            for (const file of c.allowed)
                assert.ok(result.sources.has(file), `${c.name}: lost ${file}`);
        if (c.equivalent) {
            const sub = await bundle(cwd, dir, c.equivalent);
            assert.deepEqual(result.sources, sub.sources, c.name);
            assert.ok(
                result.gzip <= sub.gzip + 32,
                `${c.name}: root ${result.gzip} B vs subpath ${sub.gzip} B`
            );
        }
        const budget = budgets[c.name];
        const ok = result.gzip <= budget;
        failed ||= !ok;
        rows.push(
            `  [${ok ? "OK" : "FAIL"}] ${c.name.padEnd(40)} min: ${String(result.minified).padStart(6)} B | gzip: ${String(result.gzip).padStart(5)} B / ${budget} B`
        );
    }
    console.log(
        `Consumer bundles (Bun ${Bun.version}, browser, minified):\n${rows.join("\n")}`
    );
    if (failed) process.exit(1);
});
