// Run with Node after building dist. Never build or install in the checkout.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
// `--published=<version>` verifies the npm registry tarball instead of the checkout.
const published = process.argv
    .find((arg) => arg.startsWith("--published="))
    ?.slice("--published=".length);
const modules = [
    "probe",
    "compare",
    "calendar",
    "timezone",
    "format",
    "parse",
    "relative",
    "interop",
    "interval",
    "business",
    "holidays",
    "availability",
    "recurrence",
    "cron",
    "cron-description",
    "recurrence-description",
];
const nodes = ["22.24.0", "24.24.0", "26.15.0"];
const compilers = ["6.0.3", "7.0.2"];
const read = (path) => readFileSync(path, "utf8");

function run(cwd, command, args) {
    execFileSync(command, args, { cwd, stdio: "inherit", timeout: 180_000 });
}

/** Install a fresh tarball outside the workspace and clean up even on failure. */
export async function withConsumer(verify, tools = []) {
    const cwd = mkdtempSync(join(tmpdir(), "stellar-consumer-"));
    try {
        const [pack] = JSON.parse(
            execFileSync(
                "npm",
                [
                    "pack",
                    published ? `stellar-time@${published}` : root,
                    "--json",
                    "--ignore-scripts",
                    "--pack-destination",
                    cwd,
                ],
                { cwd, encoding: "utf8" }
            )
        );
        if (published) {
            const registry = execFileSync(
                "npm",
                ["view", `stellar-time@${published}`, "dist.integrity"],
                { cwd, encoding: "utf8" }
            ).trim();
            assert.equal(pack.version, published);
            assert.equal(
                pack.integrity,
                registry,
                "registry tarball integrity"
            );
            console.log(`Tarball integrity matches the registry: ${registry}`);
        }
        writeFileSync(
            join(cwd, "package.json"),
            '{"private":true,"type":"module"}'
        );
        run(cwd, "npm", [
            "install",
            "--ignore-scripts",
            "--no-audit",
            "--no-fund",
            ...(published ? [] : ["--no-save"]),
            "--prefer-offline",
            published ? `stellar-time@${published}` : `./${pack.filename}`,
            ...tools,
        ]);
        if (published) {
            // Registry signatures and the Sigstore SLSA provenance attestation.
            const audit = JSON.parse(
                execFileSync(
                    "npm",
                    ["audit", "signatures", "--json", "--include-attestations"],
                    { cwd, encoding: "utf8" }
                )
            );
            assert.deepEqual([audit.invalid, audit.missing], [[], []]);
            const self = audit.verified.find((p) => p.name === "stellar-time");
            assert.equal(
                self?.attestations?.provenance?.predicateType,
                "https://slsa.dev/provenance/v1",
                "stellar-time provenance attestation"
            );
            console.log("Registry signatures and SLSA provenance verified.");
        }
        const dir = join(cwd, "node_modules/stellar-time");
        const pkg = JSON.parse(read(join(dir, "package.json")));
        await verify({
            cwd,
            dir,
            pkg,
            files: new Set(pack.files.map((f) => f.path)),
        });
    } finally {
        rmSync(cwd, { recursive: true, force: true });
    }
}

function checkMetadata({ pkg, dir }) {
    const repo = "https://github.com/masomh-personal/stellar-time";
    assert.equal(pkg.name, "stellar-time");
    assert.equal(
        pkg.version,
        JSON.parse(read(join(root, "package.json"))).version
    );
    assert.equal(pkg.license, "MIT");
    assert.match(read(join(dir, "LICENSE")), /^MIT License/);
    assert.deepEqual(pkg.repository, { type: "git", url: `git+${repo}.git` });
    assert.equal(pkg.bugs.url, `${repo}/issues`);
    assert.equal(pkg.homepage, "https://stellar-time.hamadeh.dev");
    assert.equal(pkg.engines.node, ">=22");
    assert.equal(pkg.type, "module");
    assert.equal(pkg.sideEffects, false);
    for (const key of [
        "dependencies",
        "peerDependencies",
        "optionalDependencies",
    ]) {
        assert.deepEqual(pkg[key] ?? {}, {});
    }
    const expected = {};
    for (const name of ["index", ...modules]) {
        expected[name === "index" ? "." : `./${name}`] = {
            types: `./dist/${name}.d.ts`,
            import: `./dist/${name}.js`,
            default: `./dist/${name}.js`,
        };
    }
    assert.deepEqual(pkg.exports, expected);
}

function checkFiles({ files, dir }) {
    const expected = new Set(["package.json", "README.md", "LICENSE"]);
    const missing = new Set();
    for (const name of [
        "index",
        ...modules,
        "internal/cache",
        "internal/calendar-state",
        "internal/cron-state",
        "internal/dates",
        "internal/durations",
        "internal/limits",
        "internal/names",
        "internal/now",
        "internal/pattern",
        "internal/recurrence-state",
        "internal/validation",
    ]) {
        const source = `src/${name}.ts`;
        if (files.has(source)) expected.add(source);
        for (const ext of ["js", "d.ts"]) {
            const path = `dist/${name}.${ext}`;
            expected.add(path);
            expected.add(`${path}.map`);
            const code = read(join(dir, path));
            assert.ok(
                code
                    .trimEnd()
                    .endsWith(`//# sourceMappingURL=${basename(path)}.map`),
                path
            );
            const map = JSON.parse(read(join(dir, `${path}.map`)));
            assert.equal(map.version, 3);
            assert.equal(map.file, basename(path));
            assert.ok(map.mappings.length > 0, path);
            assert.deepEqual(
                map.sources.map((s) =>
                    posix.join(posix.dirname(path), map.sourceRoot ?? "", s)
                ),
                [source]
            );
            if (!files.has(source) && !map.sourcesContent?.[0])
                missing.add(source);
            if (map.sourcesContent)
                assert.equal(map.sourcesContent[0], read(join(root, source)));
        }
    }
    assert.deepEqual(files, expected);
    assert.equal(
        missing.size,
        0,
        `Pack sources or embed map content: ${[...missing].join(", ")}`
    );
}

function checkModules({ cwd, dir, files }) {
    // Use the isolated TS6 parser, not regexes that also match documentation examples.
    const ts = createRequire(join(cwd, "package.json"))("ts6");
    for (const path of files) {
        if (!path.endsWith(".js") && !path.endsWith(".d.ts")) continue;
        const file = ts.createSourceFile(
            path,
            read(join(dir, path)),
            ts.ScriptTarget.Latest
        );
        assert.ok(ts.isExternalModule(file), `Expected ESM: ${path}`);
        function visit(node, topLevel) {
            if (node.moduleSpecifier) {
                const id = node.moduleSpecifier.text;
                assert.match(id, /^\.\.?\/.+\.js$/, path);
                assert.ok(
                    files.has(posix.join(posix.dirname(path), id)),
                    `${path}: ${id}`
                );
            }
            if (ts.isCallExpression(node)) {
                assert.notEqual(
                    node.expression.kind,
                    ts.SyntaxKind.ImportKeyword,
                    path
                );
                assert.notEqual(node.expression.text, "require", path);
            }
            if (topLevel) {
                assert.ok(
                    !ts.isAwaitExpression(node) && !node.awaitModifier,
                    `Top-level await: ${path}`
                );
            }
            ts.forEachChild(node, (child) =>
                visit(child, topLevel && !ts.isFunctionLike(node))
            );
        }
        visit(file, true);
    }
}

const runtime = `
import assert from "node:assert/strict";
const [major, mode] = process.argv.slice(2);
assert.equal(globalThis.Bun ? "bun" : process.versions.node.split(".")[0], major);
if (mode === "forced") {
    const { Temporal: implementation } = await import("temporal-polyfill/implementation");
    assert.notEqual(implementation, globalThis.Temporal);
    Object.defineProperty(globalThis, "Temporal", { value: implementation, configurable: true });
    assert.equal(globalThis.Temporal, implementation);
} else if (mode === "shim") {
    await import("temporal-polyfill/global");
} else if (mode === "missing") {
    delete globalThis.Temporal;
    const probe = await import("stellar-time/probe");
    assert.equal(probe.hasTemporalSupport(), false);
    assert.throws(() => probe.assertTemporalSupport(), /temporal-polyfill\\/global/);
    assert.equal(globalThis.Temporal, undefined);
    process.exit(0);
}
const original = globalThis.Temporal;
assert.ok(original);
const api = await import("stellar-time");
const names = new Set();
for (const name of ${JSON.stringify(modules)}) {
    const part = await import("stellar-time/" + name);
    assert.ok(Object.keys(part).length > 0, name);
    for (const [key, value] of Object.entries(part)) {
        assert.equal(api[key], value, key);
        names.add(key);
    }
}
assert.deepEqual(new Set(Object.keys(api)), names);
assert.equal(globalThis.Temporal, original);
api.assertTemporalSupport();
const friday = api.parsePlainDate("2026-06-19", "YYYY-MM-DD");
const monday = api.addBusinessDays(friday, 1);
assert.equal(api.format(monday, "YYYY-MM-DD"), "2026-06-22");
assert.equal(api.contains(api.dateRange(friday, monday), monday), true);
const instant = api.fromDate(new Date("2026-06-15T16:00:00Z"));
assert.equal(api.inTimeZone(instant, "America/New_York").hour, 12);
assert.throws(() => api.compareTemporal(friday, instant), TypeError);
assert.throws(() => api.addBusinessDays(friday, Infinity), RangeError);
if (major !== "bun") {
    await assert.rejects(import("stellar-time/dist/internal/validation.js"), { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" });
}
`;

// The package is ESM only, but Node 22.12+ can `require` it.
const commonjs = `
const assert = require("node:assert/strict");
assert.ok(globalThis.Temporal);
const api = require("stellar-time");
const calendar = require("stellar-time/calendar");
assert.equal(api.isLeapYear, calendar.isLeapYear);
assert.equal(calendar.isLeapYear(2028), true);
`;

function checkRuntimes(cwd) {
    writeFileSync(join(cwd, "consumer.mjs"), runtime);
    writeFileSync(join(cwd, "consumer.cjs"), commonjs);
    for (const version of nodes) {
        const major = version.split(".")[0];
        const node = join(cwd, `node_modules/node${major}/bin/node`);
        for (const mode of major === "26"
            ? ["native", "forced", "missing"]
            : ["shim"]) {
            console.log(`Node ${version}: ${mode}`);
            run(cwd, node, ["consumer.mjs", major, mode]);
        }
        console.log(`Node ${version}: require()`);
        run(cwd, node, [
            ...(major === "26" ? [] : ["--import", "temporal-polyfill/global"]),
            "consumer.cjs",
        ]);
    }
    console.log("Bun: native");
    run(cwd, "bun", ["consumer.mjs", "bun", "native"]);
}

function checkTypes(cwd) {
    writeFileSync(
        join(cwd, "consumer.ts"),
        `
import * as api from "stellar-time";
${modules.map((name) => `import * as ${name.replace("-", "_")} from "stellar-time/${name}";`).join("\n")}
const date: Temporal.PlainDate = parse.parsePlainDate("2026-06-19", "YYYY-MM-DD");
const next: Temporal.PlainDate = business.addBusinessDays(date, 1);
const range: api.DateRange = interval.dateRange(date, next);
const result: api.CompareResult = compare.compareTemporal(range.start, next);
const instant = interop.fromUnixSeconds(0);
const zoned: Temporal.ZonedDateTime = timezone.inTimeZone(instant, "UTC");
const label: string = format.format(calendar.startOfWeek(zoned), "YYYY-MM-DD");
const schedule: api.CronExpression = cron.parseCron("0 9 * * *");
const rule: api.RecurrenceRule = recurrence.createRecurrenceRule({ dtstart: zoned, frequency: "daily" });
probe.assertTemporalSupport();
relative.formatRelative(instant, { now: instant });
const hours = business.createBusinessCalendar({
    workingSchedule: {
        timeZone: "UTC",
        weekly: { 1: [{ start: "09:00", end: Temporal.PlainTime.from("17:00") }] },
        overrides: [{ date: "2026-06-16", windows: [] }],
    },
});
const half = { minutes: 30 };
availability.eachAvailableSlot(instant, instant, { calendar: hours, duration: half });
availability.eachAvailableSlot(instant, instant, { open: [], duration: half, step: half });
const span: Temporal.Duration = parse.parseDuration("1h30m");
relative.formatDuration(span, { largestUnit: "hour", maxUnits: 2, relativeTo: date });
format.format(date, "YYYY", { strict: true });
const words: string = cron_description.describeCron(schedule);
const last: boolean | undefined = schedule.lastDayOfMonth;
const nth: number | undefined = schedule.nthDaysOfWeek?.[0]?.nth;
// @ts-expect-error calendar and open are exclusive
availability.eachAvailableSlot(instant, instant, { calendar: hours, open: [], duration: half });
// @ts-expect-error one of calendar or open is required
availability.eachAvailableSlot(instant, instant, { duration: half });
// @ts-expect-error relativeTo takes Temporal values
relative.formatDuration(span, { relativeTo: "2026-01-01" });
// @ts-expect-error mixed Temporal classes
api.compareTemporal(date, instant);
// @ts-expect-error date endpoints must be homogeneous
interval.dateRange(date, instant);
// @ts-expect-error range endpoints are immutable
range.end = date;
// @ts-expect-error missing factory state
business.addBusinessDays(date, 1, {});
// @ts-expect-error null is not an options object
calendar.startOfWeek(date, null);
// @ts-expect-error internal helpers are private
import "stellar-time/dist/internal/validation.js";
`
    );
    for (const resolution of ["NodeNext", "Bundler"]) {
        const compilerOptions = {
            module: resolution === "Bundler" ? "ESNext" : "NodeNext",
            moduleResolution: resolution,
            target: "ES2022",
            lib: ["ES2022", "ESNext.Temporal"],
            types: [],
            strict: true,
            noEmit: true,
            skipLibCheck: false,
            exactOptionalPropertyTypes: true,
            noUncheckedIndexedAccess: true,
            noUncheckedSideEffectImports: true,
            verbatimModuleSyntax: true,
        };
        writeFileSync(
            join(cwd, "tsconfig.json"),
            JSON.stringify({ compilerOptions, files: ["consumer.ts"] })
        );
        for (const version of compilers) {
            console.log(`TypeScript ${version}: ${resolution}`);
            run(cwd, process.execPath, [
                `node_modules/ts${version[0]}/bin/tsc`,
                "-p",
                ".",
            ]);
        }
    }
}

if (
    process.argv[1] &&
    resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    const tools = [
        ...nodes.map(
            (v) =>
                `node${v.split(".")[0]}@npm:node-${process.platform}-${process.arch}@${v}`
        ),
        ...compilers.map((v) => `ts${v[0]}@npm:typescript@${v}`),
        "temporal-polyfill@1.0.9",
    ];
    await withConsumer((consumer) => {
        checkMetadata(consumer);
        checkModules(consumer);
        checkRuntimes(consumer.cwd);
        checkTypes(consumer.cwd);
        checkFiles(consumer);
        console.log(`Verified ${consumer.files.size} packed files.`);
    }, tools);
}
