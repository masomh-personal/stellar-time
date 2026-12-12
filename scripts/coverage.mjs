import { cpSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const args = process.argv.slice(2);
// `--uncovered` also lists every unexecuted statement, function and branch arm.
const listUncovered = args.includes("--uncovered");
// `--min=<percent>` fails when any total metric falls below the threshold.
const minArg = args.find((arg) => arg.startsWith("--min="));
const minimum = minArg === undefined ? undefined : Number(minArg.slice(6));
if (minimum !== undefined && !(minimum >= 0 && minimum <= 100))
    throw new Error(`Invalid ${minArg}; expected --min=<0..100>.`);
const input = resolve(args.find((arg) => !arg.startsWith("--")) ?? root);
const work = mkdtempSync(join(tmpdir(), "stellar-coverage-"));

function bun(...args) {
    const result = Bun.spawnSync([process.execPath, ...args], {
        cwd: work,
        stdout: "inherit",
        stderr: "inherit",
    });
    if (!result.success) throw new Error(`bun ${args[0]} failed`);
    return result.pid;
}

function metric({ covered, total, pct }) {
    return total ? `${covered}/${total} (${pct}%)` : "—";
}

function report(name, summary) {
    console.log(
        `| ${name} | ${metric(summary.statements)} | ${metric(summary.branches)} | ${metric(summary.functions)} | ${metric(summary.lines)} |`
    );
}

try {
    // Reconstruct the private tooling manifest only in the temporary directory.
    const lock = await Bun.file(join(import.meta.dir, "coverage.lock")).text();
    const manifest = join(work, "package.json");
    await Bun.write(
        manifest,
        JSON.stringify({
            ...Bun.JSONC.parse(lock).workspaces[""],
            type: "module",
        })
    );
    await Bun.write(join(work, "bun.lock"), lock);
    bun("install", "--frozen-lockfile", "--ignore-scripts", "--silent");
    const require = createRequire(manifest);
    const { createInstrumenter } = require("istanbul-lib-instrument");
    const { createCoverageMap } = require("istanbul-lib-coverage");
    const map = createCoverageMap({});
    const instrumenter = createInstrumenter({
        esModules: true,
        parserPlugins: ["typescript"],
    });

    cpSync(join(input, "test"), join(work, "test"), { recursive: true });
    symlinkSync(
        join(root, "node_modules/temporal-polyfill"),
        join(work, "node_modules/temporal-polyfill"),
        "dir"
    );

    // Import once per process, including Bun and Node subprocesses launched by
    // tests. Node lacks import.meta.dir, so embed the absolute directory.
    const collector = join(work, "collect.mjs");
    await Bun.write(
        collector,
        `
        import { writeFileSync } from "node:fs";
        process.once("exit", () => {
            writeFileSync(${JSON.stringify(work)} + "/" + process.pid + ".coverage.json",
                JSON.stringify(globalThis.__coverage__));
        });
    `
    );
    for (const file of new Bun.Glob("src/**/*.ts").scanSync(input)) {
        const source = await Bun.file(join(input, file)).text();
        const code = instrumenter.instrumentSync(source, file);
        // Include even modules never loaded by the suite.
        map.addFileCoverage(instrumenter.lastFileCoverage());
        await Bun.write(
            join(work, file),
            `import ${JSON.stringify(collector)};\n${code}`
        );
    }
    // bun test skips process "exit" listeners; a preloaded global hook runs last.
    const preload = join(work, "flush.mjs");
    await Bun.write(
        preload,
        `
        import { afterAll } from "bun:test";
        import { writeFileSync } from "node:fs";
        afterAll(() => {
            writeFileSync(${JSON.stringify(work)} + "/" + process.pid + ".coverage.json",
                JSON.stringify(globalThis.__coverage__ ?? {}));
        });
    `
    );
    const pid = bun("test", "--preload", preload, "--only-failures", "./test");
    const reports = readdirSync(work).filter((file) =>
        file.endsWith(".coverage.json")
    );
    if (!reports.includes(`${pid}.coverage.json`))
        throw new Error(
            `Missing Bun suite coverage for ${pid}: ${reports.join(", ")}`
        );
    for (const file of reports)
        map.merge(await Bun.file(join(work, file)).json());
    console.log(`Coverage from ${reports.length} process(es)`);
    console.log(
        "| Module | Statements | Branches | Functions | Lines |\n| --- | ---: | ---: | ---: | ---: |"
    );
    for (const file of map.files().sort())
        report(file, map.fileCoverageFor(file).toSummary());
    const total = map.getCoverageSummary();
    report("Total", total);
    if (minimum !== undefined) {
        const low = ["statements", "branches", "functions", "lines"].filter(
            (kind) => total[kind].pct < minimum
        );
        if (low.length)
            throw new Error(
                `Coverage below ${minimum}%: ${low.map((k) => `${k} ${total[k].pct}%`).join(", ")}`
            );
        console.log(`All coverage totals are at least ${minimum}%.`);
    }
    if (listUncovered) {
        for (const file of map.files().sort()) {
            const { s, statementMap, f, fnMap, b, branchMap } =
                map.fileCoverageFor(file).data;
            for (const [id, hits] of Object.entries(s))
                if (!hits)
                    console.log(
                        `${file}:${statementMap[id].start.line} statement`
                    );
            for (const [id, hits] of Object.entries(f))
                if (!hits)
                    console.log(
                        `${file}:${fnMap[id].loc.start.line} function ${fnMap[id].name}`
                    );
            for (const [id, arms] of Object.entries(b)) {
                const { type, locations, loc } = branchMap[id];
                arms.forEach((hits, arm) => {
                    if (hits) return;
                    const line = (locations[arm] ?? loc).start.line;
                    console.log(`${file}:${line} ${type} arm ${arm}`);
                });
            }
        }
    }
} finally {
    rmSync(work, { recursive: true, force: true });
}
